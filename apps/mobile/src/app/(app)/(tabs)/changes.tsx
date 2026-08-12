import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ChangeRow } from '@/components/ui/change-row';
import { Screen } from '@/components/ui/screen';
import { SectionHeader } from '@/components/ui/section-header';
import { SkeletonCard } from '@/components/ui/skeleton';
import { Spacing } from '@/constants/theme';
import { groupByDay } from '@/features/watching/date-grouping';
import { isChangeUnread, useChanges, useDeliveries } from '@/features/watching/use-changes';
import { useServices } from '@/features/watching/use-services';
import { useWatches } from '@/features/watching/use-watches';
import { useTheme } from '@/hooks/use-theme';

export default function ChangesScreen() {
  const theme = useTheme();
  // Session-stable clock so grouping stays pure across re-renders.
  const [nowMs] = useState(() => Date.now());
  const { watchedServiceIds, loading: watchesLoading } = useWatches();
  const { changes, loading: changesLoading } = useChanges(watchedServiceIds);
  const { deliveries } = useDeliveries();
  const { servicesById } = useServices();

  const loading = watchesLoading || changesLoading;
  const groups = groupByDay(changes, nowMs);

  return (
    <Screen withTabBar>
      <View style={styles.header}>
        <ThemedText type="display">Changes</ThemedText>
        <ThemedText themeColor="textSecondary">
          What changed in the fine print of your services.
        </ThemedText>
      </View>

      {loading ? (
        <View style={styles.rows}>
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </View>
      ) : changes.length === 0 ? (
        watchedServiceIds.length === 0 ? (
          <Card style={styles.emptyCard}>
            <View style={[styles.emptyIcon, { backgroundColor: theme.accentSoft }]}>
              <Ionicons name="eye-outline" size={26} color={theme.accent} />
            </View>
            <ThemedText type="heading" style={styles.centerText}>
              Nothing to watch yet
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary" style={styles.centerText}>
              Pick the services you use and their policy changes will show up here.
            </ThemedText>
            <Button
              title="Choose services"
              variant="secondary"
              onPress={() => router.push({ pathname: '/', params: { manage: '1' } })}
            />
          </Card>
        ) : (
          <Card style={styles.emptyCard}>
            <View style={[styles.emptyIcon, { backgroundColor: theme.positiveSoft }]}>
              <Ionicons name="checkmark-circle" size={26} color={theme.positive} />
            </View>
            <ThemedText type="heading" style={styles.centerText}>
              All quiet
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary" style={styles.centerText}>
              Nothing important has changed.
            </ThemedText>
          </Card>
        )
      ) : (
        groups.map((group) => (
          <View key={group.label}>
            <SectionHeader title={group.label} />
            <View style={styles.rows}>
              {group.items.map((change) => (
                <ChangeRow
                  key={change.id}
                  change={change}
                  unread={isChangeUnread(deliveries, change.id)}
                  brandColor={servicesById.get(change.serviceId)?.brandColor}
                  onPress={() => router.push(`/change/${change.id}`)}
                />
              ))}
            </View>
          </View>
        ))
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: Spacing.one, marginTop: Spacing.two },
  rows: { gap: Spacing.two },
  emptyCard: {
    alignItems: 'center',
    paddingVertical: Spacing.five,
    gap: Spacing.two,
  },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.one,
  },
  centerText: { textAlign: 'center' },
});
