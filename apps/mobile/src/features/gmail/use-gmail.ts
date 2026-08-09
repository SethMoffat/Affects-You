import * as Linking from 'expo-linking';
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
        await WebBrowser.openAuthSessionAsync(data.url, returnUrl);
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

  const startScan = useCallback(async () => {
    setBusy(true);
    try {
      await httpsCallable(functions, 'startGmailScan')({});
    } finally {
      setBusy(false);
    }
  }, []);

  const syncNow = useCallback(async () => {
    setBusy(true);
    try {
      await httpsCallable(functions, 'gmailSyncNow')({});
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

  return { startScan, syncNow, disconnect, busy };
}
