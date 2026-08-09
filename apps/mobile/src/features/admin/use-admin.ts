import { useEffect, useState } from 'react';

import { useAuth } from '@/features/auth/auth-context';

interface AdminState {
  uid?: string;
  isAdmin: boolean;
  settled: boolean;
}

/** Reads the `admin` custom claim from the current ID token. */
export function useAdminClaim(): { isAdmin: boolean; loading: boolean } {
  const { user } = useAuth();
  const [state, setState] = useState<AdminState>({ isAdmin: false, settled: false });

  useEffect(() => {
    if (!user) return;
    const uid = user.uid;
    let cancelled = false;
    user
      .getIdTokenResult()
      .then((result) => {
        if (!cancelled) {
          setState({ uid, isAdmin: result.claims.admin === true, settled: true });
        }
      })
      .catch(() => {
        if (!cancelled) setState({ uid, isAdmin: false, settled: true });
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  const current = user && state.uid === user.uid ? state : undefined;
  return {
    isAdmin: current?.isAdmin ?? false,
    loading: Boolean(user) && !current?.settled,
  };
}
