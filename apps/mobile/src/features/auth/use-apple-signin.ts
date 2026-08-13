import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import { useEffect, useState } from 'react';

import { useAuth } from './auth-context';
import { friendlyAuthError } from './auth-errors';

/**
 * Sign in with Apple (iOS). The web build resolves `.web.ts`, which reports
 * unavailable — Apple's web flow needs a Services ID and private key that
 * this project hasn't configured.
 *
 * Nonce handling is the subtle part: Apple is given the SHA-256 HASH of a
 * random nonce, while Firebase must receive the RAW value so it can verify
 * the hash inside the identity token. Sending the same string to both, or
 * swapping them, fails with an opaque credential error.
 */
export function useAppleSignIn() {
  const { signInAppleCredential } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    let active = true;
    AppleAuthentication.isAvailableAsync()
      .then((ok) => {
        if (active) setAvailable(ok);
      })
      .catch(() => {
        if (active) setAvailable(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function signIn() {
    setError(undefined);
    setBusy(true);
    try {
      const rawNonce = Crypto.randomUUID();
      const hashedNonce = await Crypto.digestStringAsync(
        Crypto.CryptoDigestAlgorithm.SHA256,
        rawNonce,
      );

      const credential = await AppleAuthentication.signInAsync({
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
        ],
        nonce: hashedNonce,
      });

      if (!credential.identityToken) {
        setError('Apple didn’t return a sign-in token. Please try again.');
        return;
      }

      const displayName = [credential.fullName?.givenName, credential.fullName?.familyName]
        .filter(Boolean)
        .join(' ')
        .trim();

      await signInAppleCredential({
        identityToken: credential.identityToken,
        rawNonce,
        ...(displayName ? { displayName } : {}),
      });
    } catch (err) {
      // Backing out of the sheet is a normal choice, not a failure.
      if ((err as { code?: string })?.code === 'ERR_REQUEST_CANCELED') return;
      console.warn('[auth] apple sign-in failed', err);
      setError(friendlyAuthError(err));
    } finally {
      setBusy(false);
    }
  }

  return { signIn, busy, error, available };
}
