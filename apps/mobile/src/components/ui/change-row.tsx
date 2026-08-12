import { POLICY_KIND_LABELS, type PolicyChange } from '@affects-you/shared';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Monogram } from '@/components/ui/monogram';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/** Friendly relative timestamp for change lists ("just now", "3h ago"). */
export function formatRelativeTime(millis: number, now: number = Date.now()): string {
  const elapsed = Math.max(0, now - millis);
  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(millis).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/**
 * List row for one policy change: service monogram, "Spotify · Privacy
 * Policy", the one-line summary, relative time, and an unread dot.
 * `brandColor` comes from the service catalog (falls back to the accent —
 * PolicyChange itself only carries the service name).
 */
export function ChangeRow({
  change,
  unread,
  brandColor,
  onPress,
}: {
  change: PolicyChange;
  unread?: boolean;
  brandColor?: string;
  onPress?: () => void;
}) {
  const theme = useTheme();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${change.serviceName} ${POLICY_KIND_LABELS[change.policyKind]} change${unread ? ', unread' : ''}`}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        {
          backgroundColor: theme.card,
          borderColor: theme.border,
          opacity: pressed ? 0.85 : 1,
        },
      ]}
    >
      <Monogram name={change.serviceName} color={brandColor ?? theme.accent} size={40} />
      <View style={styles.text}>
        <View style={styles.titleRow}>
          <ThemedText type="smallBold" numberOfLines={1} style={styles.titleText}>
            {change.serviceName} · {POLICY_KIND_LABELS[change.policyKind]}
          </ThemedText>
          <ThemedText type="caption" themeColor="textTertiary">
            {formatRelativeTime(change.detectedAt)}
          </ThemedText>
        </View>
        <ThemedText type="small" numberOfLines={2} themeColor={unread ? 'text' : 'textSecondary'}>
          {change.whatChanged}
        </ThemedText>
      </View>
      {unread ? <View style={[styles.dot, { backgroundColor: theme.accent }]} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Spacing.three,
  },
  text: { flex: 1, gap: Spacing.half },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  titleText: { flexShrink: 1 },
  dot: {
    width: 9,
    height: 9,
    borderRadius: Radius.full,
  },
});
