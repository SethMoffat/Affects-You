import { StyleSheet, Text, View } from 'react-native';

/**
 * Initials for a service monogram: first letters of the first two words,
 * uppercased. Splits by code point so emoji and other astral characters are
 * never torn in half; empty/whitespace-only names fall back to '?'.
 */
export function monogramInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean).slice(0, 2);
  const initials = words.map((word) => Array.from(word)[0] ?? '').join('');
  return initials.toUpperCase() || '?';
}

/**
 * Brand logo stand-in: rounded chip in the service's brand color with white
 * initials. Purely decorative — hidden from screen readers; pair it with the
 * service name in the row it sits in.
 */
export function Monogram({
  name,
  color,
  size = 44,
}: {
  name: string;
  /** Brand hex color, e.g. Service.brandColor. */
  color: string;
  size?: number;
}) {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.chip,
        { width: size, height: size, borderRadius: size * 0.32, backgroundColor: color },
      ]}
    >
      <Text
        allowFontScaling={false}
        style={[styles.initials, { fontSize: size * 0.38, lineHeight: size * 0.5 }]}
      >
        {monogramInitials(name)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  initials: {
    color: '#FFFFFF',
    fontWeight: '700',
    letterSpacing: 0.5,
  },
});
