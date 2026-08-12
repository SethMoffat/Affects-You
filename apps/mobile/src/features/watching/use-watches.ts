import { MAX_WATCHED_SERVICES, type Watch } from '@affects-you/shared';
import { collection, onSnapshot } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { useCallback, useEffect, useState } from 'react';

import { useAuth } from '@/features/auth/auth-context';
import { db, functions } from '@/lib/firebase';

interface WatchesState {
  uid?: string;
  watches: Watch[];
  settled: boolean;
}

/**
 * Live subscription to `users/{uid}/watches` (read-only for clients — all
 * writes go through the `setWatchedServices` callable via `useSaveWatches`).
 */
export function useWatches(): {
  /** Watched services, oldest first. */
  watches: Watch[];
  /** Convenience projection of `watches` — ids in the same order. */
  watchedServiceIds: string[];
  loading: boolean;
} {
  const { user } = useAuth();
  const [state, setState] = useState<WatchesState>({ watches: [], settled: false });

  useEffect(() => {
    if (!user) return;
    const uid = user.uid;
    return onSnapshot(
      collection(db, 'users', uid, 'watches'),
      (snap) => {
        const watches = snap.docs
          .map((d) => ({ ...(d.data() as Watch), serviceId: d.id }))
          .sort((a, b) => a.addedAt - b.addedAt);
        setState({ uid, watches, settled: true });
      },
      (err) => {
        console.warn('[watches] subscription error', err);
        setState({ uid, watches: [], settled: true });
      },
    );
  }, [user]);

  const current = user && state.uid === user.uid ? state : undefined;
  const watches = current?.watches ?? [];
  return {
    watches,
    watchedServiceIds: watches.map((w) => w.serviceId),
    loading: Boolean(user) && !current?.settled,
  };
}

/** Translate a setWatchedServices callable failure into friendly copy. */
export function friendlyWatchError(err: unknown): string {
  const code =
    typeof (err as { code?: unknown })?.code === 'string' ? (err as { code: string }).code : '';
  // The backend throws failed-precondition for the free-tier limit.
  if (
    code.endsWith('failed-precondition') ||
    code.endsWith('resource-exhausted') ||
    code.endsWith('out-of-range')
  ) {
    return `You can watch up to ${MAX_WATCHED_SERVICES} services on the free plan.`;
  }
  if (code.endsWith('unauthenticated')) {
    return 'Please sign in again to update what you watch.';
  }
  if (code.endsWith('invalid-argument') || code.endsWith('not-found')) {
    return "One of those services isn't available right now. Pull to refresh and try again.";
  }
  if (code.endsWith('unavailable') || code.endsWith('deadline-exceeded')) {
    return 'Network trouble — check your connection and try again.';
  }
  return "Couldn't save your changes. Please try again.";
}

/**
 * Save the full watched set through the `setWatchedServices` callable.
 * The backend replaces the watch list transactionally and enforces the
 * free-tier limit; the live `useWatches` subscription picks up the result.
 */
export function useSaveWatches(): {
  /** Resolves true on success; false sets `error` to a friendly message. */
  saveWatches: (serviceIds: string[]) => Promise<boolean>;
  saving: boolean;
  error: string | undefined;
} {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | undefined>();

  const saveWatches = useCallback(async (serviceIds: string[]): Promise<boolean> => {
    setSaving(true);
    setError(undefined);
    try {
      const call = httpsCallable<{ serviceIds: string[] }, { watchedServiceIds: string[] }>(
        functions,
        'setWatchedServices',
      );
      await call({ serviceIds });
      return true;
    } catch (err) {
      console.warn('[watches] saveWatches failed', err);
      setError(friendlyWatchError(err));
      return false;
    } finally {
      setSaving(false);
    }
  }, []);

  return { saveWatches, saving, error };
}
