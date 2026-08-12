import type { Service } from '@affects-you/shared';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Monogram } from '@/components/ui/monogram';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/**
 * One row in the "pick what to watch" list. `disabled` is the greyed-out
 * at-the-limit treatment (free tier full, row not selected): still visible,
 * clearly not tappable.
 */
export function SelectableServiceRow({
  service,
  selected,
  disabled,
  onPress,
}: {
  service: Service;
  selected: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();

  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={service.name}
      accessibilityState={{ checked: selected, disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        {
          backgroundColor: selected ? theme.accentSoft : theme.card,
          borderColor: selected ? theme.accent : theme.border,
          opacity: disabled ? 0.45 : pressed ? 0.85 : 1,
        },
      ]}
    >
      <Monogram name={service.name} color={service.brandColor} size={40} />
      <View style={styles.text}>
        <ThemedText type="subtitle" numberOfLines={1}>
          {service.name}
        </ThemedText>
      </View>
      <View
        style={[
          styles.check,
          selected
            ? { backgroundColor: theme.accent, borderColor: theme.accent }
            : { backgroundColor: 'transparent', borderColor: theme.border },
        ]}
      >
        {selected ? (
          <Text allowFontScaling={false} style={[styles.checkMark, { color: theme.onAccent }]}>
            ✓
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    borderRadius: Radius.lg,
    borderWidth: 1,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + Spacing.one,
  },
  text: { flex: 1 },
  check: {
    width: 26,
    height: 26,
    borderRadius: Radius.full,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkMark: {
    fontSize: 15,
    fontWeight: '700',
    lineHeight: 18,
  },
});
