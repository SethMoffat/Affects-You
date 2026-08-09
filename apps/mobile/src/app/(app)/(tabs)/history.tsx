import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Card } from '@/components/ui/card';
import { Screen } from '@/components/ui/screen';
import { Spacing } from '@/constants/theme';
import { useAlerts } from '@/features/alerts/use-alerts';
import { useTheme } from '@/hooks/use-theme';

export default function HistoryScreen() {
  const theme = useTheme();
  const { history, loading } = useAlerts();

  return (
    <Screen withTabBar>
      <View style={styles.header}>
        <ThemedText type="display">History</ThemedText>
        <ThemedText themeColor="textSecondary">Changes we’ve told you about before.</ThemedText>
      </View>

      {history.length === 0 && !loading ? (
        <Card style={styles.empty}>
          <Ionicons name="time-outline" size={32} color={theme.textTertiary} />
          <ThemedText type="heading">Nothing here yet</ThemedText>
          <ThemedText themeColor="textSecondary" style={styles.centerText}>
            When a change stops being relevant, it moves here so you can always look back.
          </ThemedText>
        </Card>
      ) : (
        <View style={styles.list}>
          {history.map((alert) => (
            <Pressable
              key={alert.id}
              accessibilityRole="button"
              onPress={() => router.push(`/alert/${alert.id}`)}
              style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
            >
              <Card style={styles.row}>
                <View
                  style={[
                    styles.statusIcon,
                    {
                      backgroundColor:
                        alert.status === 'resolved' ? theme.positiveSoft : theme.backgroundElement,
                    },
                  ]}
                >
                  <Ionicons
                    name={alert.status === 'resolved' ? 'checkmark' : 'close'}
                    size={16}
                    color={alert.status === 'resolved' ? theme.positive : theme.textTertiary}
                  />
                </View>
                <View style={styles.rowText}>
                  <ThemedText type="smallBold" numberOfLines={1}>
                    {alert.title}
                  </ThemedText>
                  <ThemedText type="caption" themeColor="textTertiary">
                    {new Date(alert.createdAt).toLocaleDateString(undefined, {
                      year: 'numeric',
                      month: 'short',
                      day: 'numeric',
                    })}{' '}
                    · {alert.status === 'resolved' ? 'Resolved' : 'Dismissed'}
                  </ThemedText>
                </View>
                <Ionicons name="chevron-forward" size={16} color={theme.textTertiary} />
              </Card>
            </Pressable>
          ))}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: Spacing.one, marginTop: Spacing.two },
  list: { gap: Spacing.two },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  rowText: { flex: 1, gap: 1 },
  statusIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  empty: {
    alignItems: 'center',
    paddingVertical: Spacing.five,
    gap: Spacing.two,
  },
  centerText: { textAlign: 'center' },
});
