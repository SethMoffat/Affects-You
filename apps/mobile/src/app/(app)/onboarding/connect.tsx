import { Ionicons } from '@expo/vector-icons';
import { doc, updateDoc } from 'firebase/firestore';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Screen } from '@/components/ui/screen';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-context';
import { useGmailConnect } from '@/features/gmail/use-gmail';
import { useTheme } from '@/hooks/use-theme';
import { db } from '@/lib/firebase';

const PROMISES = [
  {
    icon: 'eye-outline' as const,
    text: 'Read-only. We can never send, delete, or change anything.',
  },
  {
    icon: 'receipt-outline' as const,
    text: 'We look for receipts and billing emails — targeted searches, not your whole inbox.',
  },
  {
    icon: 'document-lock-outline' as const,
    text: 'We keep structured facts like “Spotify Premium, $11.99/month” — not your emails.',
  },
  {
    icon: 'exit-outline' as const,
    text: 'Disconnect anytime in Settings. Your data goes with it.',
  },
];

export default function OnboardingConnect() {
  const theme = useTheme();
  const { connect, connecting, error } = useGmailConnect();
  const { user } = useAuth();

  async function skip() {
    if (user) {
      await updateDoc(doc(db, 'users', user.uid), {
        onboardingComplete: true,
        updatedAt: Date.now(),
      });
    }
    router.replace('/');
  }

  return (
    <Screen>
      <View style={styles.header}>
        <ThemedText type="caption" themeColor="accent">
          STEP 1 OF 2
        </ThemedText>
        <ThemedText type="title">Connect Gmail</ThemedText>
        <ThemedText themeColor="textSecondary">
          Your inbox already knows what you pay for. Connecting Gmail lets us find your
          subscriptions in minutes — no typing, no guessing.
        </ThemedText>
      </View>

      <Card style={styles.promises}>
        {PROMISES.map((promise) => (
          <View key={promise.text} style={styles.promiseRow}>
            <Ionicons name={promise.icon} size={20} color={theme.accent} />
            <ThemedText type="small" style={styles.promiseText}>
              {promise.text}
            </ThemedText>
          </View>
        ))}
      </Card>

      {error ? (
        <ThemedText type="small" themeColor="danger">
          {error}
        </ThemedText>
      ) : null}

      <View style={styles.actions}>
        <Button title="Connect Gmail" onPress={connect} loading={connecting} />
        <Button title="Skip for now" variant="ghost" onPress={skip} />
        <ThemedText type="caption" themeColor="textTertiary" style={styles.footnote}>
          You can add services manually instead — Gmail just makes it effortless.
        </ThemedText>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: Spacing.two, marginTop: Spacing.four },
  promises: { gap: Spacing.three, paddingVertical: Spacing.four, flexGrow: 0 },
  promiseRow: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.two },
  promiseText: { flex: 1 },
  actions: { gap: Spacing.two, marginTop: 'auto' },
  footnote: { textAlign: 'center' },
});
