import { formatPrice } from '@affects-you/shared';
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Card } from '@/components/ui/card';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { RelationshipDoc } from './use-relationships';

export function statusLabel(status: RelationshipDoc['status']): string {
  switch (status) {
    case 'confirmed':
      return 'Confirmed';
    case 'likely':
      return 'Likely';
    case 'needs_review':
      return 'Needs review';
    case 'paused':
      return 'Paused';
    case 'rejected':
      return 'Removed';
    case 'ended':
      return 'Ended';
  }
}

export function StatusPill({ status }: { status: RelationshipDoc['status'] }) {
  const theme = useTheme();
  const palette =
    status === 'confirmed'
      ? { bg: theme.positiveSoft, fg: theme.positive }
      : status === 'likely'
        ? { bg: theme.accentSoft, fg: theme.accent }
        : status === 'needs_review'
          ? { bg: theme.warningSoft, fg: theme.warning }
          : { bg: theme.backgroundElement, fg: theme.textSecondary };

  return (
    <View style={[styles.pill, { backgroundColor: palette.bg }]}>
      <ThemedText type="caption" style={{ color: palette.fg }}>
        {statusLabel(status)}
      </ThemedText>
    </View>
  );
}

export function formatRenewal(isoDate?: string): string | undefined {
  if (!isoDate) return undefined;
  const date = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(date.getTime())) return undefined;
  return `Renews ${date.toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}`;
}

/** Monogram avatar — restrained, no logos to fetch, always legible. */
export function OrgMark({ name }: { name: string }) {
  const theme = useTheme();
  const initial = name.trim().charAt(0).toUpperCase() || '?';
  return (
    <View style={[styles.mark, { backgroundColor: theme.accentSoft }]}>
      <ThemedText type="heading" style={{ color: theme.accent }}>
        {initial}
      </ThemedText>
    </View>
  );
}

export function RelationshipCard({
  relationship,
  children,
}: {
  relationship: RelationshipDoc;
  children?: React.ReactNode;
}) {
  const theme = useTheme();
  const rel = relationship;
  const priceLabel =
    rel.price !== undefined && rel.billingPeriod !== 'unknown'
      ? formatPrice(rel.price, rel.currency, rel.billingPeriod)
      : rel.price !== undefined
        ? formatPrice(rel.price, rel.currency, 'unknown')
        : undefined;
  const renewal = formatRenewal(rel.renewalDate);

  return (
    <Card>
      <View style={styles.row}>
        <OrgMark name={rel.orgName} />
        <View style={styles.body}>
          <View style={styles.titleRow}>
            <ThemedText type="subtitle" numberOfLines={1} style={styles.title}>
              {rel.orgName}
            </ThemedText>
            <StatusPill status={rel.status} />
          </View>
          {rel.productName || rel.planName ? (
            <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
              {[rel.productName, rel.planName].filter(Boolean).join(' · ')}
            </ThemedText>
          ) : null}
          <View style={styles.metaRow}>
            {priceLabel ? <ThemedText type="smallBold">{priceLabel}</ThemedText> : null}
            {renewal ? (
              <View style={styles.renewal}>
                <Ionicons name="refresh-outline" size={13} color={theme.textTertiary} />
                <ThemedText type="caption" themeColor="textTertiary">
                  {renewal}
                </ThemedText>
              </View>
            ) : null}
          </View>
        </View>
      </View>
      {children}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: Spacing.three },
  body: { flex: 1, gap: 2 },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  title: { flexShrink: 1 },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    marginTop: 2,
  },
  renewal: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  pill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  mark: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
