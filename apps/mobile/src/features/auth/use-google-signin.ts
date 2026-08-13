import {
  GoogleSignin,
  isErrorWithCode,
  statusCodes,
} from '@react-native-google-signin/google-signin';
import { useState } from 'react';

import { env } from '@/lib/env';
import { useAuth } from './auth-context';
import { friendlyAuthError } from './auth-errors';

/**
 * Native Google sign-in (iOS/Android) via @react-native-google-signin.
 * The web build resolves `use-google-signin.web.ts` instead — this module's
 * native dependency never reaches the web bundle.
 *
 * Firebase needs an id token whose audience is the WEB client id, so that is
 * what we configure even on native; the iOS client itself comes from
 * GoogleService-Info.plist via the config plugin.
 */

let configured = false;

function configureOnce(): boolean {
  const webClientId = env.google.webClientId;
  if (!webClientId) return false;
  if (!configured) {
    GoogleSignin.configure({
      webClientId,
      ...(env.google.iosClientId ? { iosClientId: env.google.iosClientId } : {}),
      // Firebase only needs the id token; no server auth code.
      offlineAccess: false,
    });
    configured = true;
  }
  return true;
}

export function useGoogleSignIn() {
  const { signInGoogleToken } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  // Availability is a build-time fact — Babel inlines EXPO_PUBLIC_* values, so
  // this can never change at runtime and needs no effect. configureOnce() is
  // still called lazily inside signIn().
  const available = Boolean(env.google.webClientId);

  async function signIn() {
    setError(undefined);
    if (!configureOnce()) {
      setError('Google sign-in isn’t configured on this build.');
      return;
    }
    setBusy(true);
    try {
      // No-op on iOS; on Android it surfaces the Play Services update prompt.
      await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
      const response = await GoogleSignin.signIn();

      if (response.type === 'cancelled') return; // user backed out — not an error
      const idToken = response.data.idToken;
      if (!idToken) {
        setError('Google didn’t return a sign-in token. Please try again.');
        return;
      }
      await signInGoogleToken(idToken);
    } catch (err) {
      if (isErrorWithCode(err) && err.code === statusCodes.IN_PROGRESS) return;
      if (isErrorWithCode(err) && err.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
        setError('Google Play Services is unavailable or needs an update.');
        return;
      }
      console.warn('[auth] google sign-in failed', err);
      setError(friendlyAuthError(err));
    } finally {
      setBusy(false);
    }
  }

  return { signIn, busy, error, available };
}
