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
        name: 'Alerts',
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

/** Route pushes: tapping a notification deep-links to its alert. */
export function useNotificationDeepLinks() {
  const responseListener = useRef<Notifications.EventSubscription | null>(null);

  useEffect(() => {
    if (Platform.OS === 'web') return;

    // Cold start: app opened from a notification.
    Notifications.getLastNotificationResponseAsync().then((response) => {
      const url = response?.notification.request.content.data?.url;
      if (typeof url === 'string') {
        setTimeout(() => router.push(url as never), 400);
      }
    });

    responseListener.current = Notifications.addNotificationResponseReceivedListener((response) => {
      const url = response.notification.request.content.data?.url;
      if (typeof url === 'string') router.push(url as never);
    });

    return () => {
      responseListener.current?.remove();
    };
  }, []);
}
