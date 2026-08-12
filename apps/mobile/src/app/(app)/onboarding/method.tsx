import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Screen } from '@/components/ui/screen';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

function OptionCard({
  icon,
  title,
  body,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  body: string;
  onPress: () => void;
}) {
  const theme = useTheme();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={body}
      onPress={onPress}
      style={({ pressed }) => [
        styles.option,
        {
          backgroundColor: theme.card,
          borderColor: theme.border,
          opacity: pressed ? 0.85 : 1,
        },
      ]}
    >
      <View style={[styles.optionIcon, { backgroundColor: theme.accentSoft }]}>
        <Ionicons name={icon} size={26} color={theme.accent} />
      </View>
      <View style={styles.optionText}>
        <ThemedText type="heading">{title}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {body}
        </ThemedText>
      </View>
      <Ionicons name="chevron-forward" size={20} color={theme.textTertiary} />
    </Pressable>
  );
}

export default function OnboardingMethod() {
  const theme = useTheme();

  return (
    <Screen>
      <View style={styles.header}>
        <ThemedText type="caption" themeColor="accent">
          SET UP
        </ThemedText>
        <ThemedText type="title">How do you want to add services?</ThemedText>
        <ThemedText themeColor="textSecondary">
          Either way takes about a minute — and you can change your picks anytime.
        </ThemedText>
      </View>

      <View style={styles.options}>
        <OptionCard
          icon="list-outline"
          title="Pick services myself"
          body="Browse the catalog and choose the ones you use."
          onPress={() => router.push('/onboarding/pick')}
        />

        <View style={styles.gmailGroup}>
          <OptionCard
            icon="mail-outline"
            title="Scan my Gmail"
            body="We spot the services that email you and suggest the best ones to watch."
            onPress={() => router.push('/onboarding/connect')}
          />
          <View style={styles.privacyNote}>
            <Ionicons name="lock-closed-outline" size={14} color={theme.textTertiary} />
            <ThemedText type="caption" themeColor="textTertiary" style={styles.privacyText}>
              Read-only access. We only use sender and subject details to spot services — we never
              store the contents of your email. Disconnect anytime.
            </ThemedText>
          </View>
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: Spacing.two, marginTop: Spacing.four },
  options: { gap: Spacing.three, marginTop: Spacing.two },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Spacing.four,
  },
  optionIcon: {
    width: 52,
    height: 52,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionText: { flex: 1, gap: Spacing.one },
  gmailGroup: { gap: Spacing.two },
  privacyNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.two,
    paddingHorizontal: Spacing.two,
  },
  privacyText: { flex: 1 },
});
