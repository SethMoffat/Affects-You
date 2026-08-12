import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Screen } from '@/components/ui/screen';
import { Spacing } from '@/constants/theme';
import { useGmailConnect } from '@/features/gmail/use-gmail';
import { useTheme } from '@/hooks/use-theme';

const PROMISES = [
  {
    icon: 'eye-outline' as const,
    text: 'Read-only. We can never send, delete, or change anything.',
  },
  {
    icon: 'mail-open-outline' as const,
    text: 'We only look at sender and subject details to spot services — never the contents of your messages.',
  },
  {
    icon: 'document-lock-outline' as const,
    text: 'Nothing from your inbox is stored — just the list of services we matched.',
  },
  {
    icon: 'exit-outline' as const,
    text: 'Disconnect anytime in Settings.',
  },
];

export default function OnboardingConnect() {
  const theme = useTheme();
  const { connect, connecting, error } = useGmailConnect();

  return (
    <Screen>
      <View style={styles.header}>
        <ThemedText type="caption" themeColor="accent">
          GMAIL SCAN
        </ThemedText>
        <ThemedText type="title">Find your services automatically</ThemedText>
        <ThemedText themeColor="textSecondary">
          The services you use already email you. Connect Gmail and we’ll spot them in about a
          minute — no typing, no guessing.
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
        <Button
          title="Skip — pick manually"
          variant="ghost"
          onPress={() => router.push('/onboarding/pick')}
        />
        <ThemedText type="caption" themeColor="textTertiary" style={styles.footnote}>
          Picking your services yourself takes under a minute too.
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
