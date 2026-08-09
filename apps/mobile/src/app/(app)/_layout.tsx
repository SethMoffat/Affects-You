import { Redirect, Stack } from 'expo-router';

import { useAuth } from '@/features/auth/auth-context';

/** Everything inside (app) requires an authenticated session. */
export default function AppLayout() {
  const { user, initializing } = useAuth();

  if (initializing) return null;
  if (!user) {
    return <Redirect href="/welcome" />;
  }

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(tabs)" />
    </Stack>
  );
}
