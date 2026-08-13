import { MAX_WATCHED_SERVICES, type Delivery, type PolicyChange } from '@affects-you/shared';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
  where,
} from 'firebase/firestore';
import { useEffect, useState } from 'react';

import { useAuth } from '@/features/auth/auth-context';
import { auth, db } from '@/lib/firebase';

/** Separator for the effect key — never appears in Firestore doc ids we mint. */
const ID_SEPARATOR = String.fromCharCode(1); // control char - never in our doc ids

interface ChangesState {
  key: string;
  changes: PolicyChange[];
  settled: boolean;
}

/**
 * Live list of published policy changes for the user's watched services,
 * newest first (limit 50). With zero watches this returns an empty list
 * without ever querying — Firestore rejects empty `in` filters and there is
 * nothing to show anyway.
 */
export function useChanges(watchedServiceIds: string[]): {
  changes: PolicyChange[];
  loading: boolean;
} {
  // Dedupe + cap at the free-tier limit; the string key keeps the effect
  // stable across re-renders that pass a new-but-equal array.
  const ids = Array.from(new Set(watchedServiceIds)).slice(0, MAX_WATCHED_SERVICES);
  const key = ids.join(ID_SEPARATOR);
  const [state, setState] = useState<ChangesState>({ key, changes: [], settled: false });

  useEffect(() => {
    // Nothing watched → nothing to subscribe to. The empty case is derived
    // below rather than written from here, which would be a synchronous
    // setState in an effect (cascading render).
    if (!key) return;
    const q = query(
      collection(db, 'policyChanges'),
      where('serviceId', 'in', key.split(ID_SEPARATOR)),
      where('status', '==', 'published'),
      orderBy('detectedAt', 'desc'),
      limit(50),
    );
    return onSnapshot(
      q,
      (snap) => {
        const changes = snap.docs.map((d) => ({ ...(d.data() as PolicyChange), id: d.id }));
        setState({ key, changes, settled: true });
      },
      (err) => {
        console.warn('[changes] list subscription error', err);
        setState({ key, changes: [], settled: true });
      },
    );
  }, [key]);

  if (!key) return { changes: [], loading: false };
  const current = state.key === key ? state : undefined;
  return { changes: current?.changes ?? [], loading: !current?.settled };
}

interface ChangeState {
  id: string;
  change?: PolicyChange;
  settled: boolean;
}

/** Live read of one `policyChanges/{id}` doc (push deep links, detail screen). */
export function useChange(changeId: string): {
  /** Undefined while loading and when the doc does not exist. */
  change: PolicyChange | undefined;
  loading: boolean;
} {
  const [state, setState] = useState<ChangeState>({ id: changeId, settled: false });

  useEffect(() => {
    // Same reasoning as useChanges: the empty case is derived, not written.
    if (!changeId) return;
    return onSnapshot(
      doc(db, 'policyChanges', changeId),
      (snap) => {
        setState({
          id: changeId,
          change: snap.exists() ? { ...(snap.data() as PolicyChange), id: snap.id } : undefined,
          settled: true,
        });
      },
      (err) => {
        console.warn('[changes] detail subscription error', err);
        setState({ id: changeId, settled: true });
      },
    );
  }, [changeId]);

  if (!changeId) return { change: undefined, loading: false };
  const current = state.id === changeId ? state : undefined;
  return { change: current?.change, loading: !current?.settled };
}

interface DeliveriesState {
  uid?: string;
  deliveries: Map<string, Delivery>;
  settled: boolean;
}

const EMPTY_DELIVERIES: ReadonlyMap<string, Delivery> = new Map();

/**
 * Live map of `users/{uid}/deliveries` keyed by changeId — powers unread
 * dots (`!deliveries.get(change.id)?.read`).
 */
export function useDeliveries(): {
  deliveries: ReadonlyMap<string, Delivery>;
  loading: boolean;
} {
  const { user } = useAuth();
  const [state, setState] = useState<DeliveriesState>({ deliveries: new Map(), settled: false });

  useEffect(() => {
    if (!user) return;
    const uid = user.uid;
    return onSnapshot(
      collection(db, 'users', uid, 'deliveries'),
      (snap) => {
        const deliveries = new Map<string, Delivery>(
          snap.docs.map((d) => [d.id, { ...(d.data() as Delivery), changeId: d.id }]),
        );
        setState({ uid, deliveries, settled: true });
      },
      (err) => {
        console.warn('[deliveries] subscription error', err);
        setState({ uid, deliveries: new Map(), settled: true });
      },
    );
  }, [user]);

  const current = user && state.uid === user.uid ? state : undefined;
  return {
    deliveries: current?.deliveries ?? EMPTY_DELIVERIES,
    loading: Boolean(user) && !current?.settled,
  };
}

/**
 * Mark a change's delivery as read (best-effort). Rules allow the client to
 * update only {read, updatedAt}. A missing delivery doc — e.g. the user
 * watched the service after the change was fanned out — is silently fine.
 */
/**
 * A change is unread only when a delivery doc EXISTS and is not yet read.
 * Changes that predate the watch have no delivery doc — the client cannot
 * create one (rules), so treating "no doc" as unread would leave a dot
 * nothing could ever clear.
 */
export function isChangeUnread(
  deliveries: ReadonlyMap<string, Delivery>,
  changeId: string,
): boolean {
  const delivery = deliveries.get(changeId);
  return delivery !== undefined && !delivery.read;
}

export async function markChangeRead(changeId: string): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid || !changeId) return;
  try {
    await updateDoc(doc(db, 'users', uid, 'deliveries', changeId), {
      read: true,
      updatedAt: Date.now(),
    });
  } catch (err) {
    if ((err as { code?: string })?.code === 'not-found') return;
    console.warn('[deliveries] markChangeRead failed', err);
  }
}
