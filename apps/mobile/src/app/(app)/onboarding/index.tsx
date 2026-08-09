import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Screen } from '@/components/ui/screen';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

const POINTS = [
  {
    icon: 'card-outline' as const,
    title: 'We find what you pay for',
    body: 'Subscriptions, memberships, and services — discovered from your own receipts.',
  },
  {
    icon: 'radio-outline' as const,
    title: 'We watch the fine print',
    body: 'Official pricing, billing, and policy pages — so you never have to read them.',
  },
  {
    icon: 'notifications-outline' as const,
    title: 'We only speak up when it matters',
    body: 'A price rise on your plan. A changed cancellation policy. Not noise.',
  },
];

export default function OnboardingWelcome() {
  const theme = useTheme();

  return (
    <Screen>
      <View style={styles.header}>
        <ThemedText type="caption" themeColor="accent">
          WELCOME
        </ThemedText>
        <ThemedText type="display">Affects You</ThemedText>
        <ThemedText themeColor="textSecondary">
          Companies change prices, plans, and terms all the time. Most of it doesn’t matter to you.
          We tell you about the part that does.
        </ThemedText>
      </View>

      <View style={styles.points}>
        {POINTS.map((point) => (
          <Card key={point.title} style={styles.pointCard}>
            <View style={[styles.pointIcon, { backgroundColor: theme.accentSoft }]}>
              <Ionicons name={point.icon} size={22} color={theme.accent} />
            </View>
            <View style={styles.pointText}>
              <ThemedText type="subtitle">{point.title}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {point.body}
              </ThemedText>
            </View>
          </Card>
        ))}
      </View>

      <Button title="Get started" onPress={() => router.push('/onboarding/connect')} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: Spacing.two, marginTop: Spacing.four },
  points: { gap: Spacing.two, flex: 1 },
  pointCard: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  pointIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pointText: { flex: 1, gap: 2 },
});
