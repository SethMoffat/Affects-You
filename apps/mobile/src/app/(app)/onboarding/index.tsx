import { MAX_WATCHED_SERVICES } from '@affects-you/shared';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EyeIllustration } from '@/components/ui/eye-illustration';
import { Screen } from '@/components/ui/screen';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

const PANES = [
  {
    icon: 'apps-outline' as const,
    title: 'Pick the services you use',
    body: 'Netflix, Spotify, Instagram — the accounts you actually rely on.',
  },
  {
    icon: 'eye-outline' as const,
    title: 'We watch their rules',
    body: 'Terms of Service and Privacy Policies, checked continuously — so you never have to read them.',
  },
  {
    icon: 'notifications-outline' as const,
    title: 'We tell you when it matters',
    body: 'A plain-English heads-up when something important changes. No noise.',
  },
];

export default function OnboardingWelcome() {
  const theme = useTheme();

  return (
    <Screen>
      <View style={styles.hero}>
        <EyeIllustration size={120} />
        <ThemedText type="caption" themeColor="accent">
          HOW IT WORKS
        </ThemedText>
        <ThemedText type="title" style={styles.center}>
          The fine print, watched for you
        </ThemedText>
      </View>

      <View style={styles.panes}>
        {PANES.map((pane) => (
          <Card key={pane.title} style={styles.paneCard}>
            <View style={[styles.paneIcon, { backgroundColor: theme.accentSoft }]}>
              <Ionicons name={pane.icon} size={22} color={theme.accent} />
            </View>
            <View style={styles.paneText}>
              <ThemedText type="subtitle">{pane.title}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {pane.body}
              </ThemedText>
            </View>
          </Card>
        ))}
      </View>

      <View style={styles.footer}>
        <View style={[styles.freePill, { backgroundColor: theme.accentSoft }]}>
          <ThemedText type="smallBold" style={{ color: theme.accent }}>
            Free — watch up to {MAX_WATCHED_SERVICES} services
          </ThemedText>
        </View>
        <Button title="Get started" onPress={() => router.push('/onboarding/method')} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: {
    alignItems: 'center',
    gap: Spacing.two,
    marginTop: Spacing.four,
  },
  center: { textAlign: 'center' },
  panes: { gap: Spacing.two, flex: 1 },
  paneCard: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  paneIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  paneText: { flex: 1, gap: 2 },
  footer: { gap: Spacing.three, alignItems: 'stretch' },
  freePill: {
    alignSelf: 'center',
    borderRadius: Radius.full,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
});
