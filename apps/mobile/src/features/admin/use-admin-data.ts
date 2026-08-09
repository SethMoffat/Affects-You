import { collection, doc, onSnapshot, orderBy, query, updateDoc, where } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { useCallback, useEffect, useState } from 'react';

import { useAuth } from '@/features/auth/auth-context';
import { db, functions } from '@/lib/firebase';

export interface AdminStats {
  sources: { active: number; failing: number };
  changeEvents: { pendingReview: number; confirmed: number };
  jobs: { dead: number; failed: number };
  users: number;
}

export function useAdminStats() {
  const [stats, setStats] = useState<AdminStats | undefined>();
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const call = httpsCallable<Record<string, never>, AdminStats>(functions, 'adminStats');
      const { data } = await call({});
      setStats(data);
    } catch (err) {
      console.warn('[admin] stats failed', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Microtask defers the synchronous setLoading out of the effect body.
    queueMicrotask(() => void refresh());
  }, [refresh]);

  return { stats, loading, refresh };
}

export interface AdminChangeEvent {
  id: string;
  sourceId: string;
  orgId: string;
  eventTypes: string[];
  summary: string;
  confidence: number;
  status: string;
  detectedAt: number;
  diffExcerpt: string;
  details: {
    oldState: string;
    newState: string;
    affectedPlans: string[];
    effectiveDate?: string;
  };
}

export function usePendingChangeEvents() {
  const { user } = useAuth();
  const [state, setState] = useState<{ docs: AdminChangeEvent[]; settled: boolean }>({
    docs: [],
    settled: false,
  });

  useEffect(() => {
    if (!user) return;
    const q = query(
      collection(db, 'changeEvents'),
      where('status', '==', 'pending_review'),
      orderBy('detectedAt', 'desc'),
    );
    return onSnapshot(
      q,
      (snap) => {
        setState({
          docs: snap.docs.map(
            (d) =>
              ({ ...(d.data() as Omit<AdminChangeEvent, 'id'>), id: d.id }) as AdminChangeEvent,
          ),
          settled: true,
        });
      },
      (err) => {
        console.warn('[admin] pending events error', err);
        setState({ docs: [], settled: true });
      },
    );
  }, [user]);

  const review = useCallback(async (changeEventId: string, decision: 'approve' | 'reject') => {
    const call = httpsCallable(functions, 'reviewChangeEvent');
    await call({ changeEventId, decision });
  }, []);

  return { events: state.docs, loading: !state.settled, review };
}

export interface FeedbackItem {
  impactId: string;
  userId: string;
  orgName: string;
  productName: string;
  planName: string;
  feedback: string;
  feedbackAt: number;
  matchMethod: string;
  confidence: number;
}

export function useRecentFeedback() {
  const [items, setItems] = useState<FeedbackItem[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const call = httpsCallable<Record<string, never>, { items: FeedbackItem[] }>(
        functions,
        'adminRecentFeedback',
      );
      const { data } = await call({});
      setItems(data.items);
    } catch (err) {
      console.warn('[admin] feedback failed', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    queueMicrotask(() => void refresh());
  }, [refresh]);

  return { items, loading, refresh };
}

export function useAdminSources() {
  const { user } = useAuth();
  const [state, setState] = useState<{
    docs: {
      id: string;
      orgId: string;
      label: string;
      url: string;
      kind: string;
      status: 'active' | 'paused' | 'failing';
      lastFetchAt?: number;
      lastChangeAt?: number;
      failureCount: number;
      lastError?: string;
    }[];
    settled: boolean;
  }>({ docs: [], settled: false });

  useEffect(() => {
    if (!user) return;
    const q = query(collection(db, 'sources'), orderBy('label'));
    return onSnapshot(
      q,
      (snap) => {
        setState({
          docs: snap.docs.map((d) => ({
            ...(d.data() as never as (typeof state.docs)[number]),
            id: d.id,
          })),
          settled: true,
        });
      },
      () => setState({ docs: [], settled: true }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const scanNow = useCallback(async (sourceId: string) => {
    await httpsCallable(functions, 'scanSourceNow')({ sourceId });
  }, []);

  const setStatus = useCallback(async (sourceId: string, status: 'active' | 'paused') => {
    await updateDoc(doc(db, 'sources', sourceId), { status, updatedAt: Date.now() });
  }, []);

  return { sources: state.docs, loading: !state.settled, scanNow, setStatus };
}
