import { doc, onSnapshot } from 'firebase/firestore';
import { useEffect, useState } from 'react';

import { useAuth } from '@/features/auth/auth-context';
import { db } from '@/lib/firebase';

export interface UserDoc {
  uid: string;
  email: string;
  displayName?: string;
  country?: string;
  onboardingComplete: boolean;
  notifications?: { push: boolean; email: boolean; minSeverity: string };
  gmail?: {
    connected: boolean;
    scanStatus: 'never' | 'scanning' | 'done' | 'error';
    lastScanAt?: number;
    scanError?: string;
    emailAddress?: string;
  };
  pushTokens?: string[];
}

interface UserDocState {
  uid?: string;
  userDoc?: UserDoc;
  settled: boolean;
}

/** Live subscription to the signed-in user's Firestore document. */
export function useUserDoc(): { userDoc: UserDoc | undefined; loading: boolean } {
  const { user } = useAuth();
  // State is keyed by uid so a sign-out/sign-in never shows stale data and the
  // effect never needs a synchronous reset.
  const [state, setState] = useState<UserDocState>({ settled: false });

  useEffect(() => {
    if (!user) return;
    const uid = user.uid;
    return onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        setState({
          uid,
          userDoc: snap.exists() ? (snap.data() as UserDoc) : undefined,
          settled: true,
        });
      },
      (err) => {
        console.warn('[user-doc] subscription error', err);
        setState({ uid, settled: true });
      },
    );
  }, [user]);

  const current = user && state.uid === user.uid ? state : undefined;
  return {
    userDoc: current?.userDoc,
    loading: Boolean(user) && !current?.settled,
  };
}
