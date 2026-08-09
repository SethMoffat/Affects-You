import { formatMoney } from '@affects-you/shared';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Card } from '@/components/ui/card';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { AlertDoc, ImpactDoc } from './use-alerts';

function periodShort(period?: string): string {
  switch (period) {
    case 'weekly':
      return '/week';
    case 'monthly':
      return '/month';
    case 'quarterly':
      return '/quarter';
    case 'yearly':
      return '/year';
    default:
      return '';
  }
}

export function formatEffective(isoDate?: string): string | undefined {
  if (!isoDate) return undefined;
  const date = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(date.getTime())) return undefined;
  return date.toLocaleDateString(undefined, { month: 'long', day: 'numeric' });
}

export function AlertCard({
  alert,
  impact,
  onDismiss,
  onSnooze,
}: {
  alert: AlertDoc;
  impact?: ImpactDoc;
  onDismiss: () => void;
  onSnooze: () => void;
}) {
  const theme = useTheme();

  const accent =
    alert.severity === 'critical'
      ? theme.danger
      : alert.severity === 'material'
        ? theme.warning
        : theme.accent;

  const productLine = impact
    ? [impact.productName || impact.orgName, impact.planName].filter(Boolean).join(' ')
    : undefined;
  const effective = formatEffective(impact?.effectiveDate);
  const currency = impact?.currency ?? 'USD';

  return (
    <Card style={styles.card}>
      <View style={[styles.accentBar, { backgroundColor: accent }]} />
      <View style={styles.content}>
        <ThemedText type="heading">{alert.title}</ThemedText>
        {productLine ? (
          <ThemedText type="small" themeColor="textSecondary">
            {productLine}
          </ThemedText>
        ) : null}
        {effective ? (
          <ThemedText type="small" themeColor="textSecondary">
            Effective {effective}
          </ThemedText>
        ) : null}

        {impact?.deltaAmount !== undefined ? (
          <View style={styles.deltaRow}>
            <ThemedText type="title" style={{ color: accent }}>
              {formatMoney(impact.deltaAmount, currency, { signed: true })}
              {periodShort(impact.deltaPeriod)}
            </ThemedText>
            {impact.deltaAnnual !== undefined && impact.deltaPeriod !== 'yearly' ? (
              <ThemedText type="small" themeColor="textSecondary">
                {formatMoney(impact.deltaAnnual, currency, { signed: true })}/year
              </ThemedText>
            ) : null}
          </View>
        ) : null}

        {impact ? (
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={2}>
            {impact.reason}
          </ThemedText>
        ) : null}

        <View style={[styles.actions, { borderTopColor: theme.border }]}>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push(`/alert/${alert.id}`)}
            style={({ pressed }) => [
              styles.primaryAction,
              { backgroundColor: theme.accentSoft, opacity: pressed ? 0.7 : 1 },
            ]}
          >
            <ThemedText type="smallBold" style={{ color: theme.accent }}>
              Why this affects me
            </ThemedText>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Remind me later"
            onPress={onSnooze}
            style={({ pressed }) => [styles.iconAction, { opacity: pressed ? 0.6 : 1 }]}
          >
            <Ionicons name="time-outline" size={18} color={theme.textSecondary} />
            <ThemedText type="smallBold" themeColor="textSecondary">
              Later
            </ThemedText>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Not relevant"
            onPress={onDismiss}
            style={({ pressed }) => [styles.iconAction, { opacity: pressed ? 0.6 : 1 }]}
          >
            <Ionicons name="close" size={18} color={theme.textSecondary} />
            <ThemedText type="smallBold" themeColor="textSecondary">
              Not relevant
            </ThemedText>
          </Pressable>
        </View>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', padding: 0, overflow: 'hidden' },
  accentBar: { width: 4 },
  content: { flex: 1, padding: Spacing.three, gap: Spacing.one },
  deltaRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: Spacing.two,
    marginVertical: Spacing.one,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Spacing.two,
    marginTop: Spacing.two,
  },
  primaryAction: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: 999,
    marginRight: 'auto',
  },
  iconAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: Spacing.one,
    paddingVertical: Spacing.two,
  },
});
