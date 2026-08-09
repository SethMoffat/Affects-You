import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Card } from '@/components/ui/card';
import { Screen } from '@/components/ui/screen';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export default function HistoryScreen() {
  const theme = useTheme();

  return (
    <Screen withTabBar>
      <View style={styles.header}>
        <ThemedText type="display">History</ThemedText>
        <ThemedText themeColor="textSecondary">Changes we’ve told you about before.</ThemedText>
      </View>

      <Card style={styles.empty}>
        <Ionicons name="time-outline" size={32} color={theme.textTertiary} />
        <ThemedText type="heading">Nothing here yet</ThemedText>
        <ThemedText themeColor="textSecondary" style={styles.centerText}>
          When a change stops being relevant, it moves here so you can always look back.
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
