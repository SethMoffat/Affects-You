import { Redirect, Stack, useSegments } from 'expo-router';

import { useAuth } from '@/features/auth/auth-context';
import { useNotificationDeepLinks } from '@/features/notifications/use-push';
import { useUserDoc } from '@/features/user/use-user-doc';

/** Everything inside (app) requires an authenticated session. */
export default function AppLayout() {
  const { user, initializing } = useAuth();
  const { userDoc } = useUserDoc();
  const segments = useSegments() as string[];

  // Tapping a push notification deep-links to its policy change.
  useNotificationDeepLinks();

  if (initializing) return null;
  if (!user) {
    return <Redirect href="/welcome" />;
  }

  // First-run: route new users through onboarding until they finish or skip.
  const inOnboarding = segments.includes('onboarding');
  if (userDoc && !userDoc.onboardingComplete && !inOnboarding) {
    return <Redirect href="/onboarding" />;
  }

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="onboarding" />
      <Stack.Screen name="change/[id]" />
    </Stack>
  );
}
