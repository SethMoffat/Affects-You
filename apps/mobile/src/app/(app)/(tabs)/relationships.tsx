import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Screen } from '@/components/ui/screen';
import { Spacing } from '@/constants/theme';
import { SkeletonCard } from '@/components/ui/skeleton';
import { useGmailActions } from '@/features/gmail/use-gmail';
import { RelationshipCard } from '@/features/relationships/relationship-card';
import {
  splitCandidatesByLifecycle,
  useLifecycleConvergence,
  useRelationships,
  type RelationshipDoc,
} from '@/features/relationships/use-relationships';
import { useUserDoc } from '@/features/user/use-user-doc';
import { useTheme } from '@/hooks/use-theme';

function Section({ title, items }: { title: string; items: RelationshipDoc[] }) {
  if (items.length === 0) return null;
  return (
    <View style={styles.section}>
      <ThemedText type="caption" themeColor="textTertiary" style={styles.sectionTitle}>
        {title.toUpperCase()}
      </ThemedText>
      <View style={styles.list}>
        {items.map((rel) => (
          <Pressable
            key={rel.id}
            accessibilityRole="button"
            accessibilityLabel={`${rel.orgName} details`}
            onPress={() => router.push(`/relationship/${rel.id}`)}
            style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
          >
            <RelationshipCard relationship={rel} />
          </Pressable>
        ))}
      </View>
    </View>
  );
}

export default function RelationshipsScreen() {
  const theme = useTheme();
  const { relationships, loading } = useRelationships();
  const { userDoc } = useUserDoc();
  const { syncNow } = useGmailActions();
  const [refreshing, setRefreshing] = useState(false);
  // Session-stable clock for lifecycle grouping (purity rules).
  const [nowMs] = useState(() => Date.now());

  const gmailConnected = userDoc?.gmail?.connected === true;

  const onRefresh = useCallback(async () => {
    if (!gmailConnected) return;
    setRefreshing(true);
    try {
      await syncNow();
    } catch (err) {
      console.warn('[relationships] refresh failed', err);
    } finally {
      setRefreshing(false);
    }
  }, [gmailConnected, syncNow]);

  // Lifecycle-aware grouping: candidates that look canceled/lapsed sit under
  // "Past", never nagging for review. Convergence persists that state so the
  // backend agrees with what's on screen.
  useLifecycleConvergence(relationships, nowMs);
  const { active: needsReview, ended } = splitCandidatesByLifecycle(relationships, nowMs);
  const watching = relationships.filter((r) => r.status === 'confirmed');
  const paused = relationships.filter((r) => r.status === 'paused');
  const past = ended.map((e) => e.relationship);
  const visible = needsReview.length + watching.length + paused.length + past.length;

  return (
    <Screen
      withTabBar
      refreshControl={
        gmailConnected ? (
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.accent} />
        ) : undefined
      }
    >
      <View style={styles.headerRow}>
        <View style={styles.headerText}>
          <ThemedText type="display">Services</ThemedText>
          <ThemedText themeColor="textSecondary">
            {watching.length > 0
              ? `Watching ${watching.length} service${watching.length === 1 ? '' : 's'}.`
              : 'The subscriptions and services we watch for you.'}
          </ThemedText>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add a service"
          onPress={() => router.push('/relationship/new')}
          style={({ pressed }) => [
            styles.addButton,
            { backgroundColor: theme.accent, opacity: pressed ? 0.85 : 1 },
          ]}
        >
          <Ionicons name="add" size={26} color={theme.onAccent} />
        </Pressable>
      </View>

      {loading ? (
        <View style={styles.list}>
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </View>
      ) : visible === 0 && !loading ? (
        <Card style={styles.empty}>
          <Ionicons name="card-outline" size={32} color={theme.textTertiary} />
          <ThemedText type="heading">No services yet</ThemedText>
          <ThemedText themeColor="textSecondary" style={styles.centerText}>
            Connect Gmail to discover your subscriptions automatically, or add one manually.
          </ThemedText>
          <View style={styles.emptyActions}>
            {!gmailConnected ? (
              <Button
                title="Connect Gmail"
                variant="secondary"
                onPress={() => router.push('/onboarding/connect')}
              />
            ) : null}
            <Button
              title="Add manually"
              variant="ghost"
              onPress={() => router.push('/relationship/new')}
            />
          </View>
        </Card>
      ) : (
        <>
          <Section title="Needs your review" items={needsReview} />
          <Section title="Watching" items={watching} />
          <Section title="Paused" items={paused} />
          <Section title="Past services" items={past} />
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.three,
    marginTop: Spacing.two,
  },
  headerText: { flex: 1, gap: Spacing.one },
  addButton: {
    width: 44,
    height: 44,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  section: { gap: Spacing.two },
  sectionTitle: { marginLeft: Spacing.one },
  list: { gap: Spacing.two },
  empty: {
    alignItems: 'center',
    paddingVertical: Spacing.five,
    gap: Spacing.two,
  },
  emptyActions: { gap: Spacing.two, alignSelf: 'stretch', marginTop: Spacing.two },
  centerText: { textAlign: 'center' },
});
