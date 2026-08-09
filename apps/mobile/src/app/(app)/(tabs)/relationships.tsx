import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Card } from '@/components/ui/card';
import { Screen } from '@/components/ui/screen';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export default function RelationshipsScreen() {
  const theme = useTheme();

  return (
    <Screen withTabBar>
      <View style={styles.header}>
        <ThemedText type="display">Services</ThemedText>
        <ThemedText themeColor="textSecondary">
          The subscriptions and services we watch for you.
        </ThemedText>
      </View>

      <Card style={styles.empty}>
        <Ionicons name="card-outline" size={32} color={theme.textTertiary} />
        <ThemedText type="heading">No services yet</ThemedText>
        <ThemedText themeColor="textSecondary" style={styles.centerText}>
          Connect Gmail to discover your subscriptions automatically, or add one manually.
        </ThemedText>
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: Spacing.one, marginTop: Spacing.two },
  empty: {
    alignItems: 'center',
    paddingVertical: Spacing.five,
    gap: Spacing.two,
  },
  centerText: { textAlign: 'center' },
});
