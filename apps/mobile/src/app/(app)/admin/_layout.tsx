import { Redirect, Stack } from 'expo-router';

import { useAdminClaim } from '@/features/admin/use-admin';

/**
 * Admin area — requires the `admin` custom claim. Server-side enforcement
 * lives in Firestore rules; this gate is purely navigational.
 */
export default function AdminLayout() {
  const { isAdmin, loading } = useAdminClaim();

  if (loading) return null;
  if (!isAdmin) return <Redirect href="/" />;

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="org/[id]" />
      <Stack.Screen name="events" />
      <Stack.Screen name="sources" />
      <Stack.Screen name="feedback" />
    </Stack>
  );
}
