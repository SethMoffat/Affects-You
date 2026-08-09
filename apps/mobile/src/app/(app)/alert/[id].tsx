import { formatMoney } from '@affects-you/shared';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Screen } from '@/components/ui/screen';
import { Spacing } from '@/constants/theme';
import { formatEffective } from '@/features/alerts/alert-card';
import { useAlerts, useChangeEvent, useImpacts, useSource } from '@/features/alerts/use-alerts';
import { useTheme } from '@/hooks/use-theme';

const FEEDBACK_OPTIONS = [
  { value: 'correct', label: 'This is correct', icon: 'checkmark-circle-outline' },
  { value: 'not_relevant', label: 'Doesn’t apply to me', icon: 'remove-circle-outline' },
  { value: 'wrong_plan', label: 'Wrong plan', icon: 'swap-horizontal-outline' },
  { value: 'wrong_company', label: 'Wrong company', icon: 'business-outline' },
  { value: 'info_incorrect', label: 'Information is incorrect', icon: 'alert-circle-outline' },
] as const;

function SectionLabel({ children }: { children: string }) {
  return (
    <ThemedText type="caption" themeColor="textTertiary" style={styles.sectionLabel}>
      {children.toUpperCase()}
    </ThemedText>
  );
}

export default function AlertDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const { alerts, markRead, dismiss, snooze, resolve } = useAlerts();
  const { impacts, submitFeedback } = useImpacts();
  const [feedbackGiven, setFeedbackGiven] = useState<string | undefined>();

  const alert = alerts.find((a) => a.id === id);
  const impact = impacts.find((i) => i.id === alert?.impactId);
  const { event } = useChangeEvent(alert?.changeEventId);
  const { source } = useSource(event?.sourceId);

  useEffect(() => {
    if (alert && !alert.read) markRead(alert.id);
  }, [alert, markRead]);

  if (!alert) {
    return (
      <Screen scroll={false}>
        <View style={styles.center}>
          <ThemedText type="heading">Alert not found</ThemedText>
          <Button title="Back" variant="secondary" onPress={() => router.back()} />
        </View>
      </Screen>
    );
  }

  const currency = impact?.currency ?? 'USD';
  const detected = event
    ? new Date(event.detectedAt).toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })
    : undefined;
  const confidencePct = impact ? Math.round(impact.confidence * 100) : undefined;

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
          {alert.title}
        </ThemedText>
      </View>

      {impact ? (
        <ThemedText themeColor="textSecondary">
          {[impact.productName || impact.orgName, impact.planName].filter(Boolean).join(' · ')}
        </ThemedText>
      ) : null}

      {/* What changed — facts from the official source. */}
      <Card>
        <View style={styles.confirmedRow}>
          <Ionicons name="document-text-outline" size={16} color={theme.accent} />
          <ThemedText type="caption" style={{ color: theme.accent }}>
            CONFIRMED FROM OFFICIAL SOURCE
          </ThemedText>
        </View>

        {event ? (
          <>
            <ThemedText type="subtitle">{event.summary}</ThemedText>

            {event.details.oldState || event.details.newState ? (
              <View style={styles.statesRow}>
                {event.details.oldState ? (
                  <View style={[styles.stateBox, { backgroundColor: theme.backgroundElement }]}>
                    <ThemedText type="caption" themeColor="textTertiary">
                      BEFORE
                    </ThemedText>
                    <ThemedText type="small">{event.details.oldState}</ThemedText>
                  </View>
                ) : null}
                {event.details.newState ? (
                  <View style={[styles.stateBox, { backgroundColor: theme.warningSoft }]}>
                    <ThemedText type="caption" style={{ color: theme.warning }}>
                      AFTER
                    </ThemedText>
                    <ThemedText type="small">{event.details.newState}</ThemedText>
                  </View>
                ) : null}
              </View>
            ) : null}

            {event.details.effectiveDate ? (
              <ThemedText type="small">
                <ThemedText type="smallBold">Effective: </ThemedText>
                {formatEffective(event.details.effectiveDate)}
              </ThemedText>
            ) : null}
            {event.details.conditions ? (
              <ThemedText type="small" themeColor="textSecondary">
                {event.details.conditions}
              </ThemedText>
            ) : null}
            {detected ? (
              <ThemedText type="caption" themeColor="textTertiary">
                Detected {detected}
              </ThemedText>
            ) : null}
          </>
        ) : (
          <ThemedText type="small" themeColor="textSecondary">
            Loading the change details…
          </ThemedText>
        )}

        {source ? (
          <Button
            title="View official source"
            variant="secondary"
            onPress={() => WebBrowser.openBrowserAsync(source.url)}
          />
        ) : null}
      </Card>

      {/* Why it applies — our interpretation, clearly labeled. */}
      <Card>
        <View style={styles.confirmedRow}>
          <Ionicons name="sparkles-outline" size={16} color={theme.textSecondary} />
          <ThemedText type="caption" themeColor="textSecondary">
            AFFECTS YOU’S INTERPRETATION
          </ThemedText>
        </View>

        {impact ? (
          <>
            <SectionLabel>Why this applies to you</SectionLabel>
            <ThemedText type="small">{impact.reason}</ThemedText>

            <SectionLabel>What it means</SectionLabel>
            <ThemedText type="small">{impact.consequence}</ThemedText>

            {impact.deltaAmount !== undefined ? (
              <View style={styles.deltaRow}>
                <ThemedText type="title" style={{ color: theme.warning }}>
                  {formatMoney(impact.deltaAmount, currency, { signed: true })}
                  {impact.deltaPeriod === 'monthly'
                    ? '/month'
                    : impact.deltaPeriod === 'yearly'
                      ? '/year'
                      : ''}
                </ThemedText>
                {impact.deltaAnnual !== undefined && impact.deltaPeriod !== 'yearly' ? (
                  <ThemedText type="small" themeColor="textSecondary">
                    {formatMoney(impact.deltaAnnual, currency, { signed: true })}/year
                  </ThemedText>
                ) : null}
              </View>
            ) : null}

            {confidencePct !== undefined ? (
              <ThemedText type="caption" themeColor="textTertiary">
                Confidence {confidencePct}% ·{' '}
                {impact.matchMethod === 'deterministic'
                  ? 'matched from your plan details'
                  : 'assessed by AI from your plan details'}
              </ThemedText>
            ) : null}
          </>
        ) : (
          <ThemedText type="small" themeColor="textSecondary">
            Loading your details…
          </ThemedText>
        )}
      </Card>

      {/* Feedback */}
      <Card>
        <ThemedText type="subtitle">Is this right?</ThemedText>
        {(feedbackGiven ?? impact?.feedback) ? (
          <View style={styles.feedbackDone}>
            <Ionicons name="checkmark-circle" size={18} color={theme.positive} />
            <ThemedText type="small" themeColor="textSecondary">
              Thanks — your feedback makes Affects You more accurate.
            </ThemedText>
          </View>
        ) : (
          <View style={styles.feedbackGrid}>
            {FEEDBACK_OPTIONS.map((option) => (
              <Pressable
                key={option.value}
                accessibilityRole="button"
                onPress={() => {
                  if (!impact) return;
                  submitFeedback(impact.id, option.value);
                  setFeedbackGiven(option.value);
                  if (option.value !== 'correct') dismiss(alert.id);
                }}
                style={({ pressed }) => [
                  styles.feedbackChip,
                  {
                    backgroundColor: theme.backgroundElement,
                    opacity: pressed ? 0.7 : 1,
                  },
                ]}
              >
                <Ionicons name={option.icon} size={16} color={theme.textSecondary} />
                <ThemedText type="smallBold" themeColor="textSecondary">
                  {option.label}
                </ThemedText>
              </Pressable>
            ))}
          </View>
        )}
      </Card>

      <View style={styles.footerActions}>
        <Button title="Remind me later" variant="secondary" onPress={() => snooze(alert.id)} />
        <Button title="Got it — resolve" variant="ghost" onPress={() => resolve(alert.id)} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.three },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.two,
    marginTop: Spacing.two,
  },
  backBtn: { marginLeft: -Spacing.one, marginTop: 4 },
  headerTitle: { flex: 1 },
  confirmedRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sectionLabel: { marginTop: Spacing.one },
  statesRow: { flexDirection: 'row', gap: Spacing.two },
  stateBox: {
    flex: 1,
    borderRadius: 10,
    padding: Spacing.two,
    gap: 2,
  },
  deltaRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: Spacing.two,
    marginTop: Spacing.one,
  },
  feedbackGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  feedbackChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: Spacing.two + 2,
    paddingVertical: Spacing.two,
    borderRadius: 999,
  },
  feedbackDone: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  footerActions: { gap: Spacing.two },
});
