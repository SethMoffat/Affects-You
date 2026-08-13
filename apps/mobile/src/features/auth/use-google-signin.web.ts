import { useState } from 'react';

import { env } from '@/lib/env';
import { useAuth } from './auth-context';
import { friendlyAuthError } from './auth-errors';

/**
 * Web Google sign-in — Firebase's own popup flow.
 *
 * Metro resolves this file for `platform: web`, which keeps the native-only
 * @react-native-google-signin dependency out of the web bundle entirely.
 * The public shape must stay identical to the native module's.
 */
export function useGoogleSignIn() {
  const { signInGoogleWeb } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  // Firebase's popup uses the web OAuth client configured on the project.
  const available = Boolean(env.google.webClientId);

  async function signIn() {
    setError(undefined);
    setBusy(true);
    try {
      await signInGoogleWeb();
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setBusy(false);
    }
  }

  return { signIn, busy, error, available };
}
