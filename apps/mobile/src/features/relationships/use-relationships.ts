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
} from 'firebase/firestore';
import { useCallback, useEffect, useState } from 'react';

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

/** Relationships that are actively monitored. */
export function watchedCount(relationships: RelationshipDoc[]): number {
  return relationships.filter((r) => r.status === 'confirmed' || r.status === 'likely').length;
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
