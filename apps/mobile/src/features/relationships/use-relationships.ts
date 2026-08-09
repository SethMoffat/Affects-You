import {
  assessLifecycle,
  lifecycleReasonLabel,
  type LifecycleAssessment,
  type RelationshipEvidence,
} from '@affects-you/shared';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { useCallback, useEffect, useRef, useState } from 'react';

import { useAuth } from '@/features/auth/auth-context';
import { db } from '@/lib/firebase';

export type RelationshipStatus =
  'confirmed' | 'likely' | 'needs_review' | 'paused' | 'rejected' | 'ended';

export interface RelationshipDoc {
  id: string;
  orgName: string;
  productName: string;
  planName: string;
  orgKey: string;
  productKey: string;
  planKey: string;
  price?: number;
  currency: string;
  billingPeriod: 'weekly' | 'monthly' | 'quarterly' | 'yearly' | 'one_time' | 'unknown';
  renewalDate?: string;
  status: RelationshipStatus;
  confidence: number;
  source: 'gmail' | 'manual';
  evidence?: RelationshipEvidence[];
  createdAt: number;
  updatedAt: number;
}

interface RelationshipsState {
  uid?: string;
  docs: RelationshipDoc[];
  settled: boolean;
}

export function useRelationships() {
  const { user } = useAuth();
  // Keyed by uid — no synchronous resets in the effect, no cross-user flashes.
  const [state, setState] = useState<RelationshipsState>({ docs: [], settled: false });

  useEffect(() => {
    if (!user) return;
    const uid = user.uid;
    const q = query(collection(db, 'users', uid, 'relationships'), orderBy('orgName'));
    return onSnapshot(
      q,
      (snap) => {
        setState({
          uid,
          docs: snap.docs.map((d) => ({ ...(d.data() as Omit<RelationshipDoc, 'id'>), id: d.id })),
          settled: true,
        });
      },
      (err) => {
        console.warn('[relationships] subscription error', err);
        setState({ uid, docs: [], settled: true });
      },
    );
  }, [user]);

  const current = user && state.uid === user.uid ? state : undefined;
  const relationships = current?.docs ?? [];
  const loading = Boolean(user) && !current?.settled;

  const updateRelationship = useCallback(
    async (id: string, patch: Partial<RelationshipDoc>) => {
      if (!user) return;
      await updateDoc(doc(db, 'users', user.uid, 'relationships', id), {
        ...patch,
        updatedAt: Date.now(),
      });
    },
    [user],
  );

  const approve = useCallback(
    (id: string) => updateRelationship(id, { status: 'confirmed', confidence: 1 }),
    [updateRelationship],
  );
  // Rejection keeps a tombstone so future scans don't resurrect the entry.
  const reject = useCallback(
    (id: string) => updateRelationship(id, { status: 'rejected' }),
    [updateRelationship],
  );
  const pause = useCallback(
    (id: string) => updateRelationship(id, { status: 'paused' }),
    [updateRelationship],
  );
  const resume = useCallback(
    (id: string) => updateRelationship(id, { status: 'confirmed' }),
    [updateRelationship],
  );
  const markEnded = useCallback(
    (id: string) => updateRelationship(id, { status: 'ended' }),
    [updateRelationship],
  );

  const remove = useCallback(
    async (id: string) => {
      if (!user) return;
      await deleteDoc(doc(db, 'users', user.uid, 'relationships', id));
    },
    [user],
  );

  return {
    relationships,
    loading,
    approve,
    reject,
    pause,
    resume,
    markEnded,
    remove,
    updateRelationship,
  };
}

/**
 * Relationships that are actively monitored. Lifecycle-aware: a 'likely' doc
 * whose own evidence says the subscription is over is NOT counted — the
 * backend's impact gate applies the same rule, so what we display as watched
 * is exactly what can alert.
 */
export function watchedCount(relationships: RelationshipDoc[], nowMs: number): number {
  return relationships.filter((r) => {
    if (r.status === 'confirmed') return true;
    if (r.status !== 'likely') return false;
    return (
      assessLifecycle({
        evidence: r.evidence ?? [],
        billingPeriod: r.billingPeriod,
        ...(r.renewalDate ? { renewalDate: r.renewalDate } : {}),
        now: nowMs,
      }).state === 'active'
    );
  }).length;
}

/**
 * Converge display and data: any machine-classified (likely/needs_review)
 * relationship whose evidence assesses as ended gets its status persisted as
 * 'ended'. This closes the gap for users who finished onboarding before
 * lifecycle handling existed — no rescan or user action needed. Each doc is
 * written at most once per session; the server's scan transactions apply the
 * same rule, so the two writers agree.
 */
export function useLifecycleConvergence(relationships: RelationshipDoc[], nowMs: number): void {
  const { user } = useAuth();
  const attempted = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!user) return;
    const uid = user.uid;
    const toDemote = relationships.filter(
      (r) =>
        (r.status === 'likely' || r.status === 'needs_review') &&
        !attempted.current.has(r.id) &&
        assessLifecycle({
          evidence: r.evidence ?? [],
          billingPeriod: r.billingPeriod,
          ...(r.renewalDate ? { renewalDate: r.renewalDate } : {}),
          now: nowMs,
        }).state === 'ended',
    );
    if (toDemote.length === 0) return;
    toDemote.forEach((r) => attempted.current.add(r.id));

    queueMicrotask(async () => {
      try {
        const batch = writeBatch(db);
        for (const rel of toDemote) {
          batch.update(doc(db, 'users', uid, 'relationships', rel.id), {
            status: 'ended',
            updatedAt: Date.now(),
          });
        }
        await batch.commit();
      } catch (err) {
        console.warn('[relationships] lifecycle convergence failed', err);
      }
    });
  }, [user, relationships, nowMs]);
}

/** Candidates awaiting a decision during onboarding review. */
export function pendingReview(relationships: RelationshipDoc[]): RelationshipDoc[] {
  return relationships.filter((r) => r.status === 'likely' || r.status === 'needs_review');
}

export interface ClassifiedCandidate {
  relationship: RelationshipDoc;
  assessment: LifecycleAssessment;
  /** Human copy for the "why this looks over" caption. */
  endedReason?: string;
}

export interface CandidateSplit {
  /** Candidates that look genuinely current — ask the user about these. */
  active: RelationshipDoc[];
  /** Ended/lapsed-looking — shown quietly, zero action required. */
  ended: ClassifiedCandidate[];
}

/**
 * Split review candidates by lifecycle. Covers both the persisted 'ended'
 * status (new scans) and a client-side assessment of older docs whose
 * evidence already tells the story — so existing data benefits immediately
 * without a rescan.
 */
export function splitCandidatesByLifecycle(
  relationships: RelationshipDoc[],
  nowMs: number,
): CandidateSplit {
  const active: RelationshipDoc[] = [];
  const ended: ClassifiedCandidate[] = [];

  for (const rel of relationships) {
    if (rel.status === 'ended') {
      const assessment = assessLifecycle({
        evidence: rel.evidence ?? [],
        billingPeriod: rel.billingPeriod,
        ...(rel.renewalDate ? { renewalDate: rel.renewalDate } : {}),
        now: nowMs,
      });
      const normalized: LifecycleAssessment =
        assessment.state === 'ended' ? assessment : { state: 'ended', reason: 'stale_evidence' };
      ended.push({
        relationship: rel,
        assessment: normalized,
        ...(lifecycleReasonLabel(normalized)
          ? { endedReason: lifecycleReasonLabel(normalized) }
          : {}),
      });
      continue;
    }
    if (rel.status !== 'likely' && rel.status !== 'needs_review') continue;

    const assessment = assessLifecycle({
      evidence: rel.evidence ?? [],
      billingPeriod: rel.billingPeriod,
      ...(rel.renewalDate ? { renewalDate: rel.renewalDate } : {}),
      now: nowMs,
    });
    if (assessment.state === 'ended') {
      ended.push({
        relationship: rel,
        assessment,
        ...(lifecycleReasonLabel(assessment)
          ? { endedReason: lifecycleReasonLabel(assessment) }
          : {}),
      });
    } else {
      active.push(rel);
    }
  }

  return { active, ended };
}
