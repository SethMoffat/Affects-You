import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Screen } from '@/components/ui/screen';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export default function WelcomeScreen() {
  const theme = useTheme();

  return (
    <Screen scroll={false}>
      <View style={styles.hero}>
        <View style={[styles.mark, { backgroundColor: theme.accentSoft }]}>
          <Ionicons name="shield-checkmark" size={40} color={theme.accent} />
        </View>
        <ThemedText type="display" style={styles.center}>
          Affects You
        </ThemedText>
        <ThemedText type="default" themeColor="textSecondary" style={styles.center}>
          When a company changes your price, your plan, or your terms — you’ll know. Calmly, and
          only when it actually affects you.
        </ThemedText>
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
  mark: {
    width: 88,
    height: 88,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.two,
  },
  center: { textAlign: 'center' },
  actions: {
    gap: Spacing.two,
    paddingBottom: Spacing.four,
  },
});
