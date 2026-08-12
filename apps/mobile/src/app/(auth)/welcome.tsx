import { MAX_WATCHED_SERVICES } from '@affects-you/shared';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { EyeIllustration } from '@/components/ui/eye-illustration';
import { Screen } from '@/components/ui/screen';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export default function WelcomeScreen() {
  const theme = useTheme();

  return (
    <Screen scroll={false}>
      <View style={styles.hero}>
        <EyeIllustration size={150} />
        <ThemedText type="display" style={styles.center}>
          Affects You
        </ThemedText>
        <ThemedText type="default" themeColor="textSecondary" style={styles.center}>
          Pick the services you use. We watch their rules. If something important changes, we tell
          you.
        </ThemedText>
        <View style={[styles.freePill, { backgroundColor: theme.accentSoft }]}>
          <ThemedText type="smallBold" style={{ color: theme.accent }}>
            Free — watch up to {MAX_WATCHED_SERVICES} services
          </ThemedText>
        </View>
      </View>

      <View style={styles.actions}>
        <Button title="Create account" onPress={() => router.push('/sign-up')} />
        <Button title="Sign in" variant="secondary" onPress={() => router.push('/sign-in')} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.three,
    paddingHorizontal: Spacing.three,
  },
  center: { textAlign: 'center' },
  freePill: {
    borderRadius: Radius.full,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    marginTop: Spacing.one,
  },
  actions: {
    gap: Spacing.two,
    paddingBottom: Spacing.four,
  },
});
