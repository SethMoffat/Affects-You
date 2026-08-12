import { POLICY_KIND_LABELS, type Service } from '@affects-you/shared';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Monogram } from '@/components/ui/monogram';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/**
 * Card row for one catalog service: monogram, name, and what we watch for it.
 * `subtitle` overrides the default policy summary ("Terms of Service · Privacy
 * Policy"); `right` renders a trailing accessory (badge, chevron, switch).
 */
export function ServiceCard({
  service,
  subtitle,
  right,
  onPress,
}: {
  service: Service;
  subtitle?: string;
  right?: ReactNode;
  onPress?: () => void;
}) {
  const theme = useTheme();
  const detail = subtitle ?? service.policies.map((kind) => POLICY_KIND_LABELS[kind]).join(' · ');

  const body = (
    <>
      <Monogram name={service.name} color={service.brandColor} size={44} />
      <View style={styles.text}>
        <ThemedText type="subtitle" numberOfLines={1}>
          {service.name}
        </ThemedText>
        {detail ? (
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
            {detail}
          </ThemedText>
        ) : null}
      </View>
      {right}
    </>
  );

  const cardColors = { backgroundColor: theme.card, borderColor: theme.border };

  if (!onPress) {
    return <View style={[styles.card, cardColors]}>{body}</View>;
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={service.name}
      onPress={onPress}
      style={({ pressed }) => [styles.card, cardColors, { opacity: pressed ? 0.85 : 1 }]}
    >
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Spacing.three,
  },
  text: { flex: 1, gap: 1 },
});
