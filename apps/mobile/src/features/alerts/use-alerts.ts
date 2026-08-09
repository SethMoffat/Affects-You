import { collection, doc, onSnapshot, orderBy, query, updateDoc } from 'firebase/firestore';
import { useCallback, useEffect, useState } from 'react';

import { useAuth } from '@/features/auth/auth-context';
import { db } from '@/lib/firebase';

export interface AlertDoc {
  id: string;
  impactId: string;
  changeEventId: string;
  relationshipId: string;
  title: string;
  body: string;
  severity: 'info' | 'material' | 'critical';
  status: 'active' | 'snoozed' | 'dismissed' | 'resolved';
  read: boolean;
  snoozeUntil?: number;
  createdAt: number;
  updatedAt: number;
}

export interface ImpactDoc {
  id: string;
  changeEventId: string;
  relationshipId: string;
  orgName: string;
  productName: string;
  planName: string;
  reason: string;
  consequence: string;
  deltaAmount?: number;
  deltaPeriod?: string;
  deltaAnnual?: number;
  currency?: string;
  effectiveDate?: string;
  confidence: number;
  matchMethod: 'deterministic' | 'ai';
  status: 'active' | 'dismissed' | 'resolved';
  feedback?: string;
  createdAt: number;
}

export interface ChangeEventDoc {
  id: string;
  sourceId: string;
  orgId: string;
  eventTypes: string[];
  summary: string;
  details: {
    affectedPlans: string[];
    oldState: string;
    newState: string;
    effectiveDate?: string;
    geography: string[];
    conditions: string;
  };
  confidence: number;
  detectedAt: number;
}

function useUserCollection<T extends { id: string }>(sub: string, orderField: string) {
  const { user } = useAuth();
  const [state, setState] = useState<{ uid?: string; docs: T[]; settled: boolean }>({
    docs: [],
    settled: false,
  });

  useEffect(() => {
    if (!user) return;
    const uid = user.uid;
    const q = query(collection(db, 'users', uid, sub), orderBy(orderField, 'desc'));
    return onSnapshot(
      q,
      (snap) => {
        setState({
          uid,
          docs: snap.docs.map((d) => ({ ...(d.data() as Omit<T, 'id'>), id: d.id }) as T),
          settled: true,
        });
      },
      (err) => {
        console.warn(`[${sub}] subscription error`, err);
        setState({ uid, docs: [], settled: true });
      },
    );
  }, [user, sub, orderField]);

  const valid = user && state.uid === user.uid;
  return { docs: valid ? state.docs : [], loading: Boolean(user) && !valid };
}

export function useAlerts() {
  const { user } = useAuth();
  const { docs: alerts, loading } = useUserCollection<AlertDoc>('alerts', 'createdAt');

  const patchAlert = useCallback(
    async (id: string, patch: Record<string, unknown>) => {
      if (!user) return;
      await updateDoc(doc(db, 'users', user.uid, 'alerts', id), {
        ...patch,
        updatedAt: Date.now(),
      });
    },
    [user],
  );

  const markRead = useCallback((id: string) => patchAlert(id, { read: true }), [patchAlert]);
  const dismiss = useCallback(
    (id: string) => patchAlert(id, { status: 'dismissed', read: true }),
    [patchAlert],
  );
  const snooze = useCallback(
    (id: string, days = 3) =>
      patchAlert(id, {
        status: 'snoozed',
        snoozeUntil: Date.now() + days * 24 * 3_600_000,
        read: true,
      }),
    [patchAlert],
  );
  const resolve = useCallback(
    (id: string) => patchAlert(id, { status: 'resolved', read: true }),
    [patchAlert],
  );

  // Session-stable clock (snooze granularity is days; purity rules forbid
  // reading Date.now() during render).
  const [nowMs] = useState(() => Date.now());
  const active = alerts.filter(
    (a) =>
      a.status === 'active' ||
      (a.status === 'snoozed' && (a.snoozeUntil === undefined || a.snoozeUntil <= nowMs)),
  );
  const history = alerts.filter((a) => a.status === 'dismissed' || a.status === 'resolved');

  return { alerts, active, history, loading, markRead, dismiss, snooze, resolve };
}

export function useImpacts() {
  const { user } = useAuth();
  const { docs: impacts, loading } = useUserCollection<ImpactDoc>('impacts', 'createdAt');

  const submitFeedback = useCallback(
    async (
      id: string,
      feedback: 'correct' | 'not_relevant' | 'wrong_plan' | 'wrong_company' | 'info_incorrect',
    ) => {
      if (!user) return;
      const dismissive = feedback !== 'correct';
      await updateDoc(doc(db, 'users', user.uid, 'impacts', id), {
        feedback,
        feedbackAt: Date.now(),
        ...(dismissive ? { status: 'dismissed' } : {}),
        updatedAt: Date.now(),
      });
    },
    [user],
  );

  return { impacts, loading, submitFeedback };
}

/** Live single change event (public read for signed-in users). */
export function useChangeEvent(id: string | undefined) {
  const { user } = useAuth();
  const [state, setState] = useState<{ key?: string; event?: ChangeEventDoc; settled: boolean }>({
    settled: false,
  });

  useEffect(() => {
    if (!user || !id) return;
    const key = `${user.uid}:${id}`;
    return onSnapshot(
      doc(db, 'changeEvents', id),
      (snap) => {
        setState({
          key,
          ...(snap.exists()
            ? { event: { ...(snap.data() as Omit<ChangeEventDoc, 'id'>), id } }
            : {}),
          settled: true,
        });
      },
      () => setState({ key, settled: true }),
    );
  }, [user, id]);

  const valid = user && id && state.key === `${user.uid}:${id}`;
  return { event: valid ? state.event : undefined, loading: Boolean(user && id) && !valid };
}

/** Live single source doc (for the official URL). */
export function useSource(id: string | undefined) {
  const { user } = useAuth();
  const [state, setState] = useState<{
    key?: string;
    source?: { url: string; label: string; lastFetchAt?: number };
    settled: boolean;
  }>({ settled: false });

  useEffect(() => {
    if (!user || !id) return;
    const key = `${user.uid}:${id}`;
    return onSnapshot(
      doc(db, 'sources', id),
      (snap) => {
        setState({
          key,
          ...(snap.exists()
            ? { source: snap.data() as { url: string; label: string; lastFetchAt?: number } }
            : {}),
          settled: true,
        });
      },
      () => setState({ key, settled: true }),
    );
  }, [user, id]);

  const valid = user && id && state.key === `${user.uid}:${id}`;
  return { source: valid ? state.source : undefined };
}
