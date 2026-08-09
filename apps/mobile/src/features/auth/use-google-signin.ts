import * as Google from 'expo-auth-session/providers/google';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

import { env } from '@/lib/env';
import { useAuth } from './auth-context';

/**
 * Cross-platform Google sign-in.
 * Web: Firebase popup. Native: expo-auth-session id-token flow, exchanged for
 * a Firebase credential. Requires the platform client ids in .env.
 */
export function useGoogleSignIn() {
  const { signInGoogleWeb, signInGoogleToken } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  const [request, response, promptAsync] = Google.useIdTokenAuthRequest({
    clientId: env.google.webClientId,
    iosClientId: env.google.iosClientId,
    androidClientId: env.google.androidClientId,
  });

  useEffect(() => {
    if (!response) return;
    // The auth-session response arrives as state from an external system; the
    // token exchange happens on a microtask so no setState runs synchronously
    // inside the effect body.
    queueMicrotask(() => {
      if (response.type === 'success') {
        const idToken = response.params.id_token;
        if (idToken) {
          setBusy(true);
          signInGoogleToken(idToken)
            .catch((err) => setError(friendlyAuthError(err)))
            .finally(() => setBusy(false));
        }
      } else if (response.type === 'error') {
        setError('Google sign-in was interrupted. Please try again.');
      }
    });
  }, [response, signInGoogleToken]);

  const available = Platform.OS === 'web' || Boolean(request);

  async function signIn() {
    setError(undefined);
    if (Platform.OS === 'web') {
      setBusy(true);
      try {
        await signInGoogleWeb();
      } catch (err) {
        setError(friendlyAuthError(err));
      } finally {
        setBusy(false);
      }
    } else {
      await promptAsync();
    }
  }

  return { signIn, busy, error, available };
}

export function friendlyAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code ?? '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Email or password is incorrect.';
    case 'auth/email-already-in-use':
      return 'An account already exists with this email. Try signing in.';
    case 'auth/weak-password':
      return 'Please choose a password with at least 6 characters.';
    case 'auth/invalid-email':
      return 'That email address doesn’t look right.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    case 'auth/network-request-failed':
      return 'Network problem. Check your connection and try again.';
    case 'auth/popup-closed-by-user':
      return 'Sign-in was cancelled.';
    default:
      return 'Something went wrong. Please try again.';
  }
}
