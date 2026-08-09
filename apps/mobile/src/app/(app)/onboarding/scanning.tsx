import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Screen } from '@/components/ui/screen';
import { Spacing } from '@/constants/theme';
import { useGmailActions } from '@/features/gmail/use-gmail';
import { useUserDoc } from '@/features/user/use-user-doc';
import { useTheme } from '@/hooks/use-theme';

export default function OnboardingScanning() {
  const theme = useTheme();
  const { userDoc } = useUserDoc();
  const { gmail: gmailParam } = useLocalSearchParams<{ gmail?: string }>();
  const { startScan, busy } = useGmailActions();

  const status = userDoc?.gmail?.scanStatus ?? 'never';
  const declined = gmailParam === 'declined';
  const oauthError = gmailParam === 'error';

  useEffect(() => {
    if (status === 'done') {
      const t = setTimeout(() => router.replace('/onboarding/results'), 600);
      return () => clearTimeout(t);
    }
  }, [status]);

  if (declined || oauthError) {
    return (
      <Screen scroll={false}>
        <View style={styles.center}>
          <Ionicons name="cloud-offline-outline" size={40} color={theme.textTertiary} />
          <ThemedText type="title" style={styles.centerText}>
            {declined ? 'Connection cancelled' : 'Something went wrong'}
          </ThemedText>
          <ThemedText themeColor="textSecondary" style={styles.centerText}>
            {declined
              ? 'No problem — nothing was connected. You can try again whenever you like.'
              : 'The Gmail connection didn’t complete. It happens; please try again.'}
          </ThemedText>
          <Button title="Back" onPress={() => router.replace('/onboarding/connect')} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen scroll={false}>
      <View style={styles.center}>
        {status === 'error' ? (
          <>
            <Ionicons name="alert-circle-outline" size={40} color={theme.warning} />
            <ThemedText type="title" style={styles.centerText}>
              The scan hit a snag
            </ThemedText>
            <ThemedText themeColor="textSecondary" style={styles.centerText}>
              {userDoc?.gmail?.scanError ?? 'Something interrupted the scan.'}
            </ThemedText>
            <Button title="Try again" onPress={() => startScan()} loading={busy} />
          </>
        ) : (
          <>
            <View style={[styles.spinnerWrap, { backgroundColor: theme.accentSoft }]}>
              <ActivityIndicator size="large" color={theme.accent} />
            </View>
            <ThemedText type="title" style={styles.centerText}>
              Finding your services
            </ThemedText>
            <ThemedText themeColor="textSecondary" style={styles.centerText}>
              We’re looking through receipts and billing emails. This usually takes a minute or two
              — you can leave this screen and we’ll keep working.
            </ThemedText>
            <ThemedText type="caption" themeColor="textTertiary" style={styles.centerText}>
              Only billing-related emails are examined. Nothing is stored except the facts you
              approve.
            </ThemedText>
          </>
        )}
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
  spinnerWrap: {
    width: 88,
    height: 88,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.two,
  },
});
