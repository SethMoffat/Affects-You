import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { httpsCallable } from 'firebase/functions';
import { useCallback, useState } from 'react';
import { Platform } from 'react-native';

import { functions } from '@/lib/firebase';

WebBrowser.maybeCompleteAuthSession();

/**
 * Gmail connection flow.
 * The backend builds the consent URL (state signed server-side); we open it,
 * Google redirects to the backend callback, which stores tokens and bounces
 * back into the app. Tokens never touch the client.
 */
export function useGmailConnect() {
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | undefined>();

  const connect = useCallback(async () => {
    setConnecting(true);
    setError(undefined);
    try {
      const returnUrl =
        Platform.OS === 'web'
          ? `${window.location.origin}/onboarding/scanning`
          : Linking.createURL('/onboarding/scanning');

      const getUrl = httpsCallable<{ returnUrl: string }, { url: string }>(
        functions,
        'gmailAuthUrl',
      );
      const { data } = await getUrl({ returnUrl });

      if (Platform.OS === 'web') {
        window.location.assign(data.url);
      } else {
        // On native the redirect back to the app arrives as the session
        // RESULT — nothing re-opens the app for us, so we must navigate.
        const result = await WebBrowser.openAuthSessionAsync(data.url, returnUrl);
        if (result.type === 'success') {
          // Carry the backend's gmail=connected|declined|error param through.
          const params = new URL(result.url).searchParams;
          const gmail = params.get('gmail') ?? 'connected';
          router.push({ pathname: '/onboarding/scanning', params: { gmail } });
        } else if (result.type === 'cancel' || result.type === 'dismiss') {
          setError('Connection was cancelled. You can try again or pick services manually.');
        }
      }
    } catch (err) {
      console.warn('[gmail] connect failed', err);
      setError('Could not start the Gmail connection. Please try again.');
    } finally {
      setConnecting(false);
    }
  }, []);

  return { connect, connecting, error };
}

export function useGmailActions() {
  const [busy, setBusy] = useState(false);

  const startScan = useCallback(async (): Promise<{ started: boolean; reason?: string }> => {
    setBusy(true);
    try {
      const call = httpsCallable<Record<string, never>, { started: boolean; reason?: string }>(
        functions,
        'startGmailScan',
      );
      const { data } = await call({});
      return data;
    } finally {
      setBusy(false);
    }
  }, []);

  const disconnect = useCallback(async () => {
    setBusy(true);
    try {
      await httpsCallable(functions, 'disconnectGmail')({});
    } finally {
      setBusy(false);
    }
  }, []);

  return { startScan, disconnect, busy };
}
