import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { arrayUnion, doc, updateDoc } from 'firebase/firestore';
import { useCallback, useEffect, useRef } from 'react';
import { Platform } from 'react-native';

import { useAuth } from '@/features/auth/auth-context';
import { db } from '@/lib/firebase';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: false,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

/**
 * Push notifications: permission → Expo token → user doc.
 * Registration is invoked from Settings (explicit user intent), not on boot.
 */
export function usePushRegistration() {
  const { user } = useAuth();

  const register = useCallback(async (): Promise<'granted' | 'denied' | 'unavailable'> => {
    if (!user || Platform.OS === 'web') return 'unavailable';

    const settings = await Notifications.getPermissionsAsync();
    let status = settings.status;
    if (status !== 'granted') {
      status = (await Notifications.requestPermissionsAsync()).status;
    }
    if (status !== 'granted') return 'denied';

    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'Policy changes',
        importance: Notifications.AndroidImportance.DEFAULT,
      });
    }

    try {
      const token = (await Notifications.getExpoPushTokenAsync()).data;
      await updateDoc(doc(db, 'users', user.uid), {
        pushTokens: arrayUnion(token),
        updatedAt: Date.now(),
      });
      return 'granted';
    } catch (err) {
      console.warn('[push] token registration failed', err);
      return 'unavailable';
    }
  }, [user]);

  return { register };
}

/**
 * One-time catch-up registration: push is ON by default in prefs, but a
 * device token only exists after an explicit permission grant. When the user
 * finishes onboarding with push still enabled and no token registered, ask
 * once. If they decline the OS prompt, we never nag again this session, and
 * Settings remains the explicit re-entry point.
 */
export function usePushCatchUpRegistration(args: {
  onboardingComplete: boolean;
  pushEnabled: boolean;
  hasToken: boolean;
}): void {
  const { register } = usePushRegistration();
  const attempted = useRef(false);

  const shouldAttempt =
    args.onboardingComplete && args.pushEnabled && !args.hasToken && Platform.OS !== 'web';

  useEffect(() => {
    if (!shouldAttempt || attempted.current) return;
    attempted.current = true;
    register().catch(() => undefined);
  }, [shouldAttempt, register]);
}

/**
 * Extract the in-app route from a push payload. The backend sends
 * `data.url = '/change/{changeId}'`; only rooted paths are routed, and any
 * legacy '/alert/{id}' links from old payloads map onto '/change/{id}'.
 */
function notificationRoute(data: Record<string, unknown> | null | undefined): string | undefined {
  const url = data?.url;
  if (typeof url !== 'string' || !url.startsWith('/')) return undefined;
  return url.startsWith('/alert/') ? url.replace('/alert/', '/change/') : url;
}

/** Route pushes: tapping a notification deep-links to its policy change. */
export function useNotificationDeepLinks() {
  const responseListener = useRef<Notifications.EventSubscription | null>(null);

  useEffect(() => {
    if (Platform.OS === 'web') return;

    // Cold start: app opened from a notification.
    Notifications.getLastNotificationResponseAsync().then((response) => {
      const url = notificationRoute(response?.notification.request.content.data);
      if (url) {
        setTimeout(() => router.push(url as never), 400);
      }
    });

    responseListener.current = Notifications.addNotificationResponseReceivedListener((response) => {
      const url = notificationRoute(response.notification.request.content.data);
      if (url) router.push(url as never);
    });

    return () => {
      responseListener.current?.remove();
    };
  }, []);
}
