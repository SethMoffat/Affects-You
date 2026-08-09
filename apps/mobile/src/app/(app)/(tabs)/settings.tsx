import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { doc, updateDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { useState } from 'react';
import { Alert, Platform, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Screen } from '@/components/ui/screen';
import { ToggleRow } from '@/components/ui/toggle-row';
import { Spacing } from '@/constants/theme';
import { useAdminClaim } from '@/features/admin/use-admin';
import { useAuth } from '@/features/auth/auth-context';
import { useGmailActions, useGmailConnect } from '@/features/gmail/use-gmail';
import { usePushRegistration } from '@/features/notifications/use-push';
import { useUserDoc } from '@/features/user/use-user-doc';
import { useTheme } from '@/hooks/use-theme';
import { db, functions } from '@/lib/firebase';

function confirmAction(title: string, message: string, onConfirm: () => void) {
  if (Platform.OS === 'web') {
    // RN Alert has no buttons on web.
    if (window.confirm(`${title}\n\n${message}`)) onConfirm();
  } else {
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Disconnect', style: 'destructive', onPress: onConfirm },
    ]);
  }
}

export default function SettingsScreen() {
  const { user, signOutUser } = useAuth();
  const { userDoc } = useUserDoc();
  const theme = useTheme();
  const gmailConnect = useGmailConnect();
  const gmailActions = useGmailActions();
  const { isAdmin } = useAdminClaim();
  const { register } = usePushRegistration();
  const [disconnecting, setDisconnecting] = useState(false);
  const [pushDenied, setPushDenied] = useState(false);
  const [purging, setPurging] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const gmail = userDoc?.gmail;
  const connected = gmail?.connected === true;
  const notifications = userDoc?.notifications ?? {
    push: true,
    email: true,
    minSeverity: 'material',
  };

  async function setNotificationPref(key: 'push' | 'email', value: boolean) {
    if (!user) return;
    if (key === 'push' && value && Platform.OS !== 'web') {
      const result = await register();
      if (result === 'denied') {
        setPushDenied(true);
        return;
      }
    }
    await updateDoc(doc(db, 'users', user.uid), {
      [`notifications.${key}`]: value,
      updatedAt: Date.now(),
    });
  }

  function onDisconnect() {
    confirmAction(
      'Disconnect Gmail?',
      'We’ll stop scanning for new subscriptions and delete our access to your inbox. Your existing services stay until you remove them.',
      async () => {
        setDisconnecting(true);
        try {
          await gmailActions.disconnect();
        } finally {
          setDisconnecting(false);
        }
      },
    );
  }

  function onPurgeData() {
    confirmAction(
      'Delete discovered services?',
      'Removes every service found through Gmail, along with related alerts and history. Manually added services stay. This cannot be undone.',
      async () => {
        setPurging(true);
        try {
          await httpsCallable(functions, 'purgeExtractedData')({});
        } finally {
          setPurging(false);
        }
      },
    );
  }

  function onDeleteAccount() {
    confirmAction(
      'Delete your account?',
      'This permanently deletes your account, your services, alerts, and Gmail access. There is no way back.',
      () =>
        confirmAction(
          'Are you completely sure?',
          'Last check — everything will be gone.',
          async () => {
            setDeleting(true);
            try {
              await httpsCallable(functions, 'deleteAccount')({});
              await signOutUser();
            } catch (err) {
              console.warn('[settings] account deletion failed', err);
              setDeleting(false);
            }
          },
        ),
    );
  }

  return (
    <Screen withTabBar>
      <View style={styles.header}>
        <ThemedText type="display">Settings</ThemedText>
      </View>

      <Card>
        <View style={styles.row}>
          <View style={[styles.avatar, { backgroundColor: theme.accentSoft }]}>
            <Ionicons name="person" size={22} color={theme.accent} />
          </View>
          <View style={styles.rowText}>
            <ThemedText type="subtitle">{user?.displayName ?? 'Your account'}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {user?.email}
            </ThemedText>
          </View>
        </View>
      </Card>

      <Card>
        <View style={styles.cardTitleRow}>
          <ThemedText type="subtitle">Gmail</ThemedText>
          {connected ? (
            <View style={[styles.badge, { backgroundColor: theme.positiveSoft }]}>
              <ThemedText type="caption" style={{ color: theme.positive }}>
                Connected
              </ThemedText>
            </View>
          ) : null}
        </View>

        {connected ? (
          <>
            <ThemedText type="small" themeColor="textSecondary">
              {gmail?.emailAddress ?? user?.email} · read-only access. We check for new billing
              emails once a day.
            </ThemedText>
            <Button
              title="Scan for new services"
              variant="secondary"
              onPress={() => gmailActions.syncNow()}
              loading={gmailActions.busy}
            />
            <Button
              title="Disconnect Gmail"
              variant="danger"
              onPress={onDisconnect}
              loading={disconnecting}
            />
          </>
        ) : (
          <>
            <ThemedText type="small" themeColor="textSecondary">
              Connect Gmail to discover the services you pay for. We only look at receipts and
              billing emails — never your personal mail.
            </ThemedText>
            <Button
              title="Connect Gmail"
              variant="secondary"
              onPress={gmailConnect.connect}
              loading={gmailConnect.connecting}
            />
          </>
        )}
      </Card>

      <Card>
        <ThemedText type="subtitle">Notifications</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          We only notify you when something materially affects what you pay or your rights — never
          for every website edit.
        </ThemedText>
        <ToggleRow
          label="Push notifications"
          description={Platform.OS === 'web' ? 'Available in the mobile app' : undefined}
          value={notifications.push}
          disabled={Platform.OS === 'web'}
          onChange={(v) => setNotificationPref('push', v)}
        />
        {pushDenied ? (
          <ThemedText type="caption" themeColor="danger">
            Notifications are blocked for Affects You in your device settings.
          </ThemedText>
        ) : null}
        <ToggleRow
          label="Email alerts"
          value={notifications.email}
          onChange={(v) => setNotificationPref('email', v)}
        />
      </Card>

      <Card>
        <ThemedText type="subtitle">Setup</ThemedText>
        <Button
          title="Revisit onboarding"
          variant="ghost"
          onPress={() => router.push('/onboarding')}
        />
      </Card>

      {isAdmin ? (
        <Card>
          <ThemedText type="subtitle">Admin</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Manage the organizations, products, and official pages Affects You monitors.
          </ThemedText>
          <Button
            title="Open registry admin"
            variant="secondary"
            onPress={() => router.push('/admin')}
          />
        </Card>
      ) : null}

      <Card>
        <ThemedText type="subtitle">Your data</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          Everything Affects You knows about you can be removed — the services we discovered, or
          your entire account.
        </ThemedText>
        <Button
          title="Delete discovered services"
          variant="secondary"
          onPress={onPurgeData}
          loading={purging}
        />
        <Button
          title="Delete my account"
          variant="danger"
          onPress={onDeleteAccount}
          loading={deleting}
        />
      </Card>

      <Button title="Sign out" variant="ghost" onPress={() => signOutUser()} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: Spacing.one, marginTop: Spacing.two },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  rowText: { flex: 1, gap: 2 },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
});
