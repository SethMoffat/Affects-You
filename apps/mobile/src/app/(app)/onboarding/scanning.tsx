import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { EyeIllustration } from '@/components/ui/eye-illustration';
import { Screen } from '@/components/ui/screen';
import { Spacing } from '@/constants/theme';
import { useGmailActions } from '@/features/gmail/use-gmail';
import { useUserDoc } from '@/features/user/use-user-doc';
import { useTheme } from '@/hooks/use-theme';

const SCAN_MESSAGES = [
  'Looking at who emails you…',
  'Matching senders to services we support…',
  'Skipping everything personal…',
  'Ranking your most-used services…',
  'Nearly there…',
];

export default function OnboardingScanning() {
  const theme = useTheme();
  const { userDoc, loading: userLoading } = useUserDoc();
  const { gmail: gmailParam } = useLocalSearchParams<{ gmail?: string }>();
  const { startScan, busy } = useGmailActions();

  const [messageIndex, setMessageIndex] = useState(0);
  const [startError, setStartError] = useState<string | undefined>();
  const startRequested = useRef(false);

  const connected = userDoc?.gmail?.connected === true;
  const scanStatus = userDoc?.gmail?.scanStatus ?? 'never';
  const declined = gmailParam === 'declined';
  const oauthError = gmailParam === 'error';

  // The backend usually kicks the scan off right after the OAuth callback;
  // if we arrive connected but idle, nudge it ourselves — once.
  useEffect(() => {
    if (startRequested.current) return;
    if (gmailParam !== 'connected') return;
    if (!connected || scanStatus !== 'never') return;
    startRequested.current = true;
    startScan()
      .then((res) => {
        if (!res.started && res.reason) {
          console.warn('[scanning] scan not started:', res.reason);
        }
      })
      .catch((err) => {
        console.warn('[scanning] startScan failed', err);
        setStartError('We couldn’t start the scan. Please try again.');
      });
  }, [gmailParam, connected, scanStatus, startScan]);

  // Friendly rotating status copy while the scan runs.
  const showProgress =
    !declined && !oauthError && connected && scanStatus !== 'error' && !startError;
  useEffect(() => {
    if (!showProgress) return;
    const interval = setInterval(() => {
      setMessageIndex((i) => (i + 1) % SCAN_MESSAGES.length);
    }, 2600);
    return () => clearInterval(interval);
  }, [showProgress]);

  useEffect(() => {
    if (scanStatus === 'done' && !declined && !oauthError) {
      const t = setTimeout(() => router.replace('/onboarding/results'), 700);
      return () => clearTimeout(t);
    }
  }, [scanStatus, declined, oauthError]);

  async function retryScan() {
    setStartError(undefined);
    try {
      const res = await startScan();
      if (!res.started) {
        setStartError('We couldn’t restart the scan. You can pick services manually instead.');
      }
    } catch (err) {
      console.warn('[scanning] retry failed', err);
      setStartError('We couldn’t restart the scan. You can pick services manually instead.');
    }
  }

  // --- Declined / OAuth error: the connection never happened. ---
  if (declined || oauthError) {
    return (
      <Screen scroll={false}>
        <View style={styles.center}>
          <EyeIllustration size={110} mood="sleepy" />
          <ThemedText type="title" style={styles.centerText}>
            {declined ? 'No worries' : 'Something went wrong'}
          </ThemedText>
          <ThemedText themeColor="textSecondary" style={styles.centerText}>
            {declined
              ? 'Nothing was connected. You can try again, or pick your services yourself — it takes under a minute.'
              : 'The Gmail connection didn’t complete. It happens — you can try again, or just pick your services yourself.'}
          </ThemedText>
          <View style={styles.actionCol}>
            <Button title="Try Gmail again" onPress={() => router.replace('/onboarding/connect')} />
            <Button
              title="Pick services myself"
              variant="ghost"
              onPress={() => router.replace('/onboarding/pick')}
            />
          </View>
        </View>
      </Screen>
    );
  }

  // --- Still waiting on the user doc. ---
  if (userLoading) {
    return (
      <Screen scroll={false}>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={theme.accent} />
        </View>
      </Screen>
    );
  }

  // --- Landed here without a connection (deep link edge case). ---
  if (!connected) {
    return (
      <Screen scroll={false}>
        <View style={styles.center}>
          <Ionicons name="cloud-offline-outline" size={40} color={theme.textTertiary} />
          <ThemedText type="title" style={styles.centerText}>
            Gmail isn’t connected yet
          </ThemedText>
          <ThemedText themeColor="textSecondary" style={styles.centerText}>
            Connect Gmail to scan for your services, or pick them yourself.
          </ThemedText>
          <View style={styles.actionCol}>
            <Button title="Connect Gmail" onPress={() => router.replace('/onboarding/connect')} />
            <Button
              title="Pick services myself"
              variant="ghost"
              onPress={() => router.replace('/onboarding/pick')}
            />
          </View>
        </View>
      </Screen>
    );
  }

  // --- Scan failed (or wouldn't start). ---
  if (scanStatus === 'error' || startError) {
    return (
      <Screen scroll={false}>
        <View style={styles.center}>
          <Ionicons name="alert-circle-outline" size={40} color={theme.warning} />
          <ThemedText type="title" style={styles.centerText}>
            The scan hit a snag
          </ThemedText>
          <ThemedText themeColor="textSecondary" style={styles.centerText}>
            {startError ?? userDoc?.gmail?.scanError ?? 'Something interrupted the scan.'}
          </ThemedText>
          <View style={styles.actionCol}>
            <Button title="Try again" onPress={retryScan} loading={busy} />
            <Button
              title="Pick services myself"
              variant="ghost"
              onPress={() => router.replace('/onboarding/pick')}
            />
          </View>
        </View>
      </Screen>
    );
  }

  // --- Done: brief confirmation, then on to results. ---
  if (scanStatus === 'done') {
    return (
      <Screen scroll={false}>
        <View style={styles.center}>
          <EyeIllustration size={110} mood="happy" />
          <ThemedText type="title" style={styles.centerText}>
            Found them
          </ThemedText>
          <ThemedText themeColor="textSecondary" style={styles.centerText}>
            Putting together your recommendations…
          </ThemedText>
        </View>
      </Screen>
    );
  }

  // --- Scanning (or about to start). ---
  return (
    <Screen scroll={false}>
      <View style={styles.center}>
        <EyeIllustration size={110} />
        <View style={[styles.spinnerWrap, { backgroundColor: theme.accentSoft }]}>
          <ActivityIndicator size="small" color={theme.accent} />
        </View>
        <ThemedText type="title" style={styles.centerText}>
          Scanning your inbox
        </ThemedText>
        <ThemedText themeColor="textSecondary" style={styles.centerText}>
          {SCAN_MESSAGES[messageIndex]}
        </ThemedText>
        <ThemedText type="caption" themeColor="textTertiary" style={styles.centerText}>
          This usually takes a minute or two. Only sender and subject details are used — never the
          contents of your email.
        </ThemedText>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.three,
    paddingHorizontal: Spacing.three,
  },
  centerText: { textAlign: 'center' },
  actionCol: { alignSelf: 'stretch', gap: Spacing.two, marginTop: Spacing.two },
  spinnerWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
