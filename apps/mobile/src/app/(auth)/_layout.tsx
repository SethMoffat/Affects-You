import { Redirect, Stack } from 'expo-router';

import { useAuth } from '@/features/auth/auth-context';

export default function AuthLayout() {
  const { user } = useAuth();

  // Already signed in — go straight to the app.
  if (user) {
    return <Redirect href="/" />;
  }

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="welcome" />
      <Stack.Screen name="sign-in" />
      <Stack.Screen name="sign-up" />
      <Stack.Screen name="reset-password" />
    </Stack>
  );
}
