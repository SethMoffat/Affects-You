import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Card } from '@/components/ui/card';
import { Screen } from '@/components/ui/screen';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-context';
import { useTheme } from '@/hooks/use-theme';

export default function TodayScreen() {
  const theme = useTheme();
  const { user } = useAuth();

  const firstName = user?.displayName?.split(' ')[0];

  return (
    <Screen withTabBar>
      <View style={styles.header}>
        <ThemedText type="display">Today</ThemedText>
        {firstName ? (
          <ThemedText themeColor="textSecondary">Welcome back, {firstName}.</ThemedText>
        ) : null}
      </View>

      <Card style={styles.calmCard}>
        <View style={[styles.calmIcon, { backgroundColor: theme.positiveSoft }]}>
          <Ionicons name="checkmark-circle" size={28} color={theme.positive} />
        </View>
        <ThemedText type="heading">Everything looks good</ThemedText>
        <ThemedText themeColor="textSecondary" style={styles.centerText}>
          Nothing needs your attention. Connect Gmail in Settings to start watching the services you
          pay for.
        </ThemedText>
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: Spacing.one, marginTop: Spacing.two },
  calmCard: {
    alignItems: 'center',
    paddingVertical: Spacing.five,
    gap: Spacing.two,
  },
  calmIcon: {
    width: 56,
    height: 56,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.one,
  },
  centerText: { textAlign: 'center' },
});
