import { POLICY_KIND_LABELS, type ChangeExcerpt, type PolicyChange } from '@affects-you/shared';
import { Ionicons } from '@expo/vector-icons';
import * as Linking from 'expo-linking';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Monogram } from '@/components/ui/monogram';
import { Screen } from '@/components/ui/screen';
import { SectionHeader } from '@/components/ui/section-header';
import { Skeleton, SkeletonCard } from '@/components/ui/skeleton';
import { Radius, Spacing } from '@/constants/theme';
import { markChangeRead, useChange } from '@/features/watching/use-changes';
import { useServices } from '@/features/watching/use-services';
import { useTheme } from '@/hooks/use-theme';

function goBack() {
  if (router.canGoBack()) {
    router.back();
  } else {
    // Cold start from a push deep link — there is no history to pop.
    router.replace('/changes');
  }
}

function formatDate(millis: number): string {
  return new Date(millis).toLocaleDateString(undefined, {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

/** One tinted quote block: red-ish for old text, green-ish for new text. */
function QuoteBlock({
  label,
  tone,
  text,
}: {
  label: string;
  tone: 'removed' | 'added';
  text: string;
}) {
  const theme = useTheme();
  const soft = tone === 'removed' ? theme.dangerSoft : theme.positiveSoft;
  const strong = tone === 'removed' ? theme.danger : theme.positive;
  return (
    <View style={[styles.quote, { backgroundColor: soft, borderLeftColor: strong }]}>
      <ThemedText type="caption" style={{ color: strong, letterSpacing: 0.8 }}>
        {label.toUpperCase()}
      </ThemedText>
      <ThemedText type="small">{text}</ThemedText>
    </View>
  );
}

/**
 * A before/after excerpt pair. An empty `before` means the passage is new;
 * an empty `after` means it was removed — each renders as a single block.
 */
function ExcerptPair({ excerpt }: { excerpt: ChangeExcerpt }) {
  const hasBefore = excerpt.before.trim().length > 0;
  const hasAfter = excerpt.after.trim().length > 0;
  if (!hasBefore && !hasAfter) return null;
  return (
    <View style={styles.excerptPair}>
      {hasBefore ? (
        <QuoteBlock label={hasAfter ? 'Before' : 'Removed'} tone="removed" text={excerpt.before} />
      ) : null}
      {hasAfter ? (
        <QuoteBlock label={hasBefore ? 'Now' : 'New'} tone="added" text={excerpt.after} />
      ) : null}
    </View>
  );
}

function ChangeDetail({ change }: { change: PolicyChange }) {
  const theme = useTheme();
  const { servicesById } = useServices();
  const brandColor = servicesById.get(change.serviceId)?.brandColor ?? theme.accent;
  const { addedLines, removedLines } = change.diffStats;
  const sourceUrl = change.sourceUrl;
  const providerUrl = change.providerUrl;

  return (
    <>
      <View style={styles.detailHeader}>
        <Monogram name={change.serviceName} color={brandColor} size={56} />
        <ThemedText type="title" style={styles.centerText}>
          {change.serviceName}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {POLICY_KIND_LABELS[change.policyKind]} · {formatDate(change.detectedAt)}
        </ThemedText>
        {addedLines + removedLines > 0 ? (
          <ThemedText type="caption" themeColor="textTertiary">
            +{addedLines} −{removedLines} lines
          </ThemedText>
        ) : null}
      </View>

      <View>
        <SectionHeader title="What changed" />
        <Card>
          <ThemedText>{change.whatChanged}</ThemedText>
        </Card>
      </View>

      {change.whyItMatters.trim() ? (
        <View>
          <SectionHeader title="Why you might care" />
          <Card>
            <ThemedText>{change.whyItMatters}</ThemedText>
          </Card>
        </View>
      ) : null}

      {change.excerpts.length > 0 ? (
        <View>
          <SectionHeader title="In their own words" />
          <View style={styles.excerpts}>
            {change.excerpts.map((excerpt, index) => (
              <ExcerptPair key={index} excerpt={excerpt} />
            ))}
          </View>
        </View>
      ) : null}

      <View style={styles.footer}>
        {sourceUrl ? (
          <Button
            title="Read the full policy"
            variant="secondary"
            onPress={() => {
              void Linking.openURL(sourceUrl);
            }}
          />
        ) : null}
        <Pressable
          accessibilityRole={providerUrl ? 'link' : 'text'}
          disabled={!providerUrl}
          onPress={() => {
            if (providerUrl) void Linking.openURL(providerUrl);
          }}
          style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
        >
          <ThemedText type="caption" themeColor="textTertiary" style={styles.centerText}>
            Change archived by{' '}
            <ThemedText type="caption" themeColor={providerUrl ? 'accent' : 'textTertiary'}>
              Open Terms Archive
            </ThemedText>
          </ThemedText>
        </Pressable>
      </View>
    </>
  );
}

function DetailSkeleton() {
  return (
    <>
      <View style={styles.detailHeader}>
        <Skeleton width={56} height={56} radius={18} />
        <Skeleton width="50%" height={24} />
        <Skeleton width="35%" height={14} />
      </View>
      <SkeletonCard />
      <SkeletonCard />
    </>
  );
}

function NotFound() {
  const theme = useTheme();
  return (
    <Card style={styles.notFoundCard}>
      <View style={[styles.notFoundIcon, { backgroundColor: theme.backgroundElement }]}>
        <Ionicons name="help-circle-outline" size={26} color={theme.textSecondary} />
      </View>
      <ThemedText type="heading" style={styles.centerText}>
        We couldn’t find that change
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary" style={styles.centerText}>
        It may have been removed, or the link is out of date.
      </ThemedText>
      <Button title="Back to changes" variant="secondary" onPress={goBack} />
    </Card>
  );
}

export default function ChangeDetailScreen() {
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const changeId = typeof id === 'string' ? id : '';
  const { change, loading } = useChange(changeId);

  // Seen it — clear the unread dot (best-effort, tolerates no delivery doc).
  useEffect(() => {
    if (changeId) void markChangeRead(changeId);
  }, [changeId]);

  return (
    <Screen>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Back"
        onPress={goBack}
        hitSlop={8}
        style={({ pressed }) => [styles.backRow, { opacity: pressed ? 0.6 : 1 }]}
      >
        <Ionicons name="chevron-back" size={22} color={theme.accent} />
        <ThemedText type="link">Back</ThemedText>
      </Pressable>

      {change ? <ChangeDetail change={change} /> : loading ? <DetailSkeleton /> : <NotFound />}
    </Screen>
  );
}

const styles = StyleSheet.create({
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    alignSelf: 'flex-start',
    marginTop: Spacing.two,
  },
  detailHeader: {
    alignItems: 'center',
    gap: Spacing.two,
    marginTop: Spacing.two,
  },
  centerText: { textAlign: 'center' },
  excerpts: { gap: Spacing.three },
  excerptPair: { gap: Spacing.two },
  quote: {
    borderRadius: Radius.md,
    borderLeftWidth: 3,
    padding: Spacing.three,
    gap: Spacing.one,
  },
  footer: {
    gap: Spacing.three,
    marginTop: Spacing.two,
  },
  notFoundCard: {
    alignItems: 'center',
    paddingVertical: Spacing.five,
    gap: Spacing.two,
    marginTop: Spacing.four,
  },
  notFoundIcon: {
    width: 56,
    height: 56,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.one,
  },
});
