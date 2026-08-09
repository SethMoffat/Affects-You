import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Screen } from '@/components/ui/screen';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-context';
import { useRelationships, watchedCount } from '@/features/relationships/use-relationships';
import { useUserDoc } from '@/features/user/use-user-doc';
import { useTheme } from '@/hooks/use-theme';

export default function TodayScreen() {
  const theme = useTheme();
  const { user } = useAuth();
  const { userDoc } = useUserDoc();
  const { relationships } = useRelationships();

  const firstName = user?.displayName?.split(' ')[0];
  const watching = watchedCount(relationships);
  const gmailConnected = userDoc?.gmail?.connected === true;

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
          {watching > 0
            ? `Watching ${watching} service${watching === 1 ? '' : 's'}.\nNothing needs your attention.`
            : 'Nothing needs your attention.'}
        </ThemedText>
      </Card>

      {!gmailConnected && watching === 0 ? (
        <Card>
          <ThemedText type="subtitle">Start watching your services</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Connect Gmail to find your subscriptions automatically, or add them by hand.
          </ThemedText>
          <Button
            title="Set up"
            variant="secondary"
            onPress={() => router.push('/onboarding/connect')}
          />
        </Card>
      ) : null}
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
