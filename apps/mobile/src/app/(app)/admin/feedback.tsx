import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Card } from '@/components/ui/card';
import { Screen } from '@/components/ui/screen';
import { Spacing } from '@/constants/theme';
import { useRecentFeedback } from '@/features/admin/use-admin-data';
import { useTheme } from '@/hooks/use-theme';

const FEEDBACK_LABELS: Record<string, string> = {
  correct: 'Confirmed correct',
  not_relevant: 'Doesn’t apply',
  wrong_plan: 'Wrong plan',
  wrong_company: 'Wrong company',
  info_incorrect: 'Info incorrect',
};

export default function AdminFeedback() {
  const theme = useTheme();
  const { items, loading, refresh } = useRecentFeedback();

  return (
    <Screen>
      <View style={styles.headerRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() => router.back()}
          style={styles.backBtn}
        >
          <Ionicons name="chevron-back" size={24} color={theme.text} />
        </Pressable>
        <ThemedText type="title" style={styles.headerTitle}>
          User feedback
        </ThemedText>
        <Pressable accessibilityRole="button" accessibilityLabel="Refresh" onPress={refresh}>
          <Ionicons name="refresh" size={20} color={theme.accent} />
        </Pressable>
      </View>
      <ThemedText type="small" themeColor="textSecondary">
        Accuracy signal: what users said about the impacts we produced. Repeated “wrong plan” or
        “wrong company” for an organization means its registry aliases need work.
      </ThemedText>

      {items.length === 0 && !loading ? (
        <Card style={styles.empty}>
          <Ionicons name="chatbubble-ellipses-outline" size={28} color={theme.textTertiary} />
          <ThemedText type="heading">No feedback yet</ThemedText>
        </Card>
      ) : (
        <View style={styles.list}>
          {items.map((item) => {
            const positive = item.feedback === 'correct';
            return (
              <Card key={item.impactId} style={styles.row}>
                <Ionicons
                  name={positive ? 'thumbs-up-outline' : 'thumbs-down-outline'}
                  size={18}
                  color={positive ? theme.positive : theme.warning}
                />
                <View style={styles.rowText}>
                  <ThemedText type="smallBold">
                    {[item.orgName, item.productName, item.planName].filter(Boolean).join(' · ')}
                  </ThemedText>
                  <ThemedText type="caption" themeColor="textTertiary">
                    {FEEDBACK_LABELS[item.feedback] ?? item.feedback} · {item.matchMethod} match ·{' '}
                    {Math.round(item.confidence * 100)}% ·{' '}
                    {new Date(item.feedbackAt).toLocaleDateString()}
                  </ThemedText>
                </View>
              </Card>
            );
          })}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    marginTop: Spacing.two,
  },
  backBtn: { marginLeft: -Spacing.one },
  headerTitle: { flex: 1 },
  list: { gap: Spacing.two },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  rowText: { flex: 1, gap: 2 },
  empty: { alignItems: 'center', paddingVertical: Spacing.five, gap: Spacing.two },
});
