import { MAX_WATCHED_SERVICES } from '@affects-you/shared';
import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import * as Linking from 'expo-linking';
import { doc, updateDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { formatRelativeTime } from '@/components/ui/change-row';
import { ChipSelect } from '@/components/ui/chip-select';
import { Screen } from '@/components/ui/screen';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-context';
import { useGmailActions, useGmailConnect } from '@/features/gmail/use-gmail';
import { usePushRegistration } from '@/features/notifications/use-push';
import {
  NOTIF_CHOICES,
  notifChoiceToPrefs,
  prefsToNotifChoice,
  type NotifChoice,
} from '@/features/user/notification-prefs';
import { useUserDoc } from '@/features/user/use-user-doc';
import { useWatches } from '@/features/watching/use-watches';
import { useTheme } from '@/hooks/use-theme';
import { db, functions } from '@/lib/firebase';

import { ManageWatchesModal } from './index';

/**
 * Where the public legal pages live. App Review requires the privacy policy to
 * be reachable from inside the app, not only from the store listing.
 */
const LEGAL_BASE_URL = 'https://this-affects-you.web.app';

const NOTIF_LABELS: Record<NotifChoice, string> = {
  both: 'Push & Email',
  push: 'Push only',
  email: 'Email only',
  none: 'Neither',
};

function confirmAction(opts: {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
}) {
  if (Platform.OS === 'web') {
    // RN Alert has no buttons on web.
    if (window.confirm(`${opts.title}\n\n${opts.message}`)) opts.onConfirm();
  } else {
    Alert.alert(opts.title, opts.message, [
      { text: 'Cancel', style: 'cancel' },
      { text: opts.confirmLabel, style: 'destructive', onPress: opts.onConfirm },
    ]);
  }
}

export default function SettingsScreen() {
  const theme = useTheme();
  const { user, signOutUser } = useAuth();
  const { userDoc } = useUserDoc();
  const { watchedServiceIds } = useWatches();
  const gmailConnect = useGmailConnect();
  const gmailActions = useGmailActions();
  const { register } = usePushRegistration();
  const [nowMs] = useState(() => Date.now());

  const [manageOpen, setManageOpen] = useState(false);
  const [pushDenied, setPushDenied] = useState(false);
  const [scanNote, setScanNote] = useState<string | undefined>();
  const [disconnecting, setDisconnecting] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const gmail = userDoc?.gmail;
  const connected = gmail?.connected === true;
  const scanning = gmail?.scanStatus === 'scanning';
  const notifChoice = prefsToNotifChoice(userDoc?.notifications);

  async function onNotifChoice(choice: NotifChoice) {
    if (!user) return;
    setPushDenied(false);
    const prefs = notifChoiceToPrefs(choice);
    if (prefs.push && Platform.OS !== 'web') {
      const result = await register();
      if (result === 'denied') {
        setPushDenied(true);
        return;
      }
    }
    await updateDoc(doc(db, 'users', user.uid), {
      notifications: prefs,
      updatedAt: Date.now(),
    });
  }

  async function onScan() {
    setScanNote(undefined);
    try {
      const result = await gmailActions.startScan();
      setScanNote(
        result.started
          ? 'Scanning your inbox — this usually takes a minute or two.'
          : 'A scan can’t start right now — please try again in a few minutes.',
      );
    } catch {
      setScanNote('Couldn’t start the scan. Check your connection and try again.');
    }
  }

  function onDisconnect() {
    confirmAction({
      title: 'Disconnect Gmail?',
      message:
        'We’ll delete our access to your inbox. The services you watch stay exactly as they are.',
      confirmLabel: 'Disconnect',
      onConfirm: () => {
        setDisconnecting(true);
        void (async () => {
          try {
            await gmailActions.disconnect();
          } finally {
            setDisconnecting(false);
          }
        })();
      },
    });
  }

  function onDeleteAccount() {
    confirmAction({
      title: 'Delete your account?',
      message:
        'This permanently deletes your account, the services you watch, and any Gmail access. There is no way back.',
      confirmLabel: 'Delete',
      onConfirm: () =>
        confirmAction({
          title: 'Are you completely sure?',
          message: 'Last check — everything will be gone.',
          confirmLabel: 'Delete everything',
          onConfirm: () => {
            setDeleting(true);
            void (async () => {
              try {
                await httpsCallable(functions, 'deleteAccount')({});
                await signOutUser();
              } catch (err) {
                console.warn('[settings] account deletion failed', err);
                setDeleting(false);
              }
            })();
          },
        }),
    });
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
        <Button title="Sign out" variant="ghost" onPress={() => void signOutUser()} />
      </Card>

      <Card>
        <ThemedText type="subtitle">Your services</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          Watching {watchedServiceIds.length} of {MAX_WATCHED_SERVICES} services — that’s the free
          plan.
        </ThemedText>
        <Button
          title="Change my services"
          variant="secondary"
          onPress={() => setManageOpen(true)}
        />
      </Card>

      <Card>
        <ThemedText type="subtitle">Notifications</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          We only reach out when a policy actually changes — never for noise.
        </ThemedText>
        <ChipSelect
          label="Notify me by"
          options={NOTIF_CHOICES.map((choice) => ({ value: choice, label: NOTIF_LABELS[choice] }))}
          value={notifChoice}
          onChange={(choice) => void onNotifChoice(choice)}
        />
        {pushDenied ? (
          <ThemedText type="caption" themeColor="danger">
            Notifications are blocked for Affects You in your device settings — enable them there,
            then try again.
          </ThemedText>
        ) : null}
        {Platform.OS === 'web' ? (
          <ThemedText type="caption" themeColor="textTertiary">
            Push notifications arrive on your phone once you enable them in the mobile app.
          </ThemedText>
        ) : null}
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
              {gmail?.emailAddress ?? user?.email} · read-only. We scan for the services you use —
              never the contents of your personal mail.
            </ThemedText>
            {gmail?.lastScanAt ? (
              <ThemedText type="caption" themeColor="textTertiary">
                Last scanned {formatRelativeTime(gmail.lastScanAt, nowMs)}
              </ThemedText>
            ) : null}
            <Button
              title={scanning ? 'Scanning…' : 'Scan again'}
              variant="secondary"
              onPress={() => void onScan()}
              loading={gmailActions.busy}
              disabled={scanning}
            />
            {scanNote ? (
              <ThemedText type="caption" themeColor="textTertiary">
                {scanNote}
              </ThemedText>
            ) : null}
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
              Connect Gmail and we’ll suggest the services you already use. Read-only, and only to
              spot which services email you.
            </ThemedText>
            <Button
              title="Connect Gmail"
              variant="secondary"
              onPress={() => void gmailConnect.connect()}
              loading={gmailConnect.connecting}
            />
            {gmailConnect.error ? (
              <ThemedText type="caption" themeColor="danger">
                {gmailConnect.error}
              </ThemedText>
            ) : null}
          </>
        )}
      </Card>

      <Card>
        <ThemedText type="subtitle">About</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          Affects You {Constants.expoConfig?.version ?? '0.1.0'}
        </ThemedText>

        <View style={styles.legalRow}>
          <Pressable
            accessibilityRole="link"
            accessibilityLabel="Privacy Policy"
            onPress={() => void Linking.openURL(`${LEGAL_BASE_URL}/privacy`)}
            style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
          >
            <ThemedText type="small" themeColor="accent">
              Privacy Policy
            </ThemedText>
          </Pressable>
          <ThemedText type="small" themeColor="textTertiary">
            ·
          </ThemedText>
          <Pressable
            accessibilityRole="link"
            accessibilityLabel="Terms of Service"
            onPress={() => void Linking.openURL(`${LEGAL_BASE_URL}/terms`)}
            style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
          >
            <ThemedText type="small" themeColor="accent">
              Terms of Service
            </ThemedText>
          </Pressable>
        </View>

        <Pressable
          accessibilityRole="link"
          onPress={() => void Linking.openURL('https://opentermsarchive.org')}
          style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
        >
          <ThemedText type="caption" themeColor="textTertiary">
            Policy change data from{' '}
            <ThemedText type="caption" themeColor="accent">
              Open Terms Archive
            </ThemedText>
            , used under the ODC-By licence.
          </ThemedText>
        </Pressable>
      </Card>

      <Card>
        <ThemedText type="subtitle">Delete account</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          Permanently removes your account and everything Affects You knows about you.
        </ThemedText>
        <Button
          title="Delete my account"
          variant="danger"
          onPress={onDeleteAccount}
          loading={deleting}
        />
      </Card>

      {manageOpen ? <ManageWatchesModal onClose={() => setManageOpen(false)} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: Spacing.one, marginTop: Spacing.two },
  legalRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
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
