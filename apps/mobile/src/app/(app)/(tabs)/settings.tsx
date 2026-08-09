import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Screen } from '@/components/ui/screen';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-context';
import { useTheme } from '@/hooks/use-theme';

export default function SettingsScreen() {
  const { user, signOutUser } = useAuth();
  const theme = useTheme();

  return (
    <Screen withTabBar>
      <View style={styles.header}>
        <ThemedText type="display">Settings</ThemedText>
      </View>

      <Card>
        <View style={styles.row}>
          <View style={[styles.avatar, { backgroundColor: theme.accentSoft }]}>
            <Ionicons name="person" size={22} color={theme.accent} />
          </View>
          <View style={styles.rowText}>
            <ThemedText type="subtitle">{user?.displayName ?? 'Your account'}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {user?.email}
            </ThemedText>
          </View>
        </View>
      </Card>

      <Card>
        <ThemedText type="subtitle">Gmail</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          Connect Gmail to discover the services you pay for. We only look at receipts and billing
          emails — never your personal mail.
        </ThemedText>
        <Button title="Connect Gmail" variant="secondary" disabled />
        <ThemedText type="caption" themeColor="textTertiary">
          Available after onboarding setup is complete.
        </ThemedText>
      </Card>

      <Button title="Sign out" variant="ghost" onPress={() => signOutUser()} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: Spacing.one, marginTop: Spacing.two },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  rowText: { flex: 1, gap: 2 },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
