import {
  MAX_WATCHED_SERVICES,
  POLICY_KIND_LABELS,
  type PolicyChange,
  type Service,
} from '@affects-you/shared';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { formatRelativeTime } from '@/components/ui/change-row';
import { EyeIllustration, type EyeMood } from '@/components/ui/eye-illustration';
import { Screen } from '@/components/ui/screen';
import { SectionHeader } from '@/components/ui/section-header';
import { SelectableServiceRow } from '@/components/ui/selectable-service-row';
import { ServiceCard } from '@/components/ui/service-card';
import { SkeletonCard } from '@/components/ui/skeleton';
import { MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { usePushCatchUpRegistration } from '@/features/notifications/use-push';
import { useUserDoc } from '@/features/user/use-user-doc';
import { isChangeUnread, useChanges, useDeliveries } from '@/features/watching/use-changes';
import { useServices } from '@/features/watching/use-services';
import { useSaveWatches, useWatches } from '@/features/watching/use-watches';
import { useTheme } from '@/hooks/use-theme';

/**
 * Reduce-motion preference, polled once at mount (matches the pattern used
 * by EyeIllustration). Defaults to false until the async check resolves.
 */
export function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);

  useEffect(() => {
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (!cancelled) setReduce(value);
      })
      .catch(() => {
        // Unknown preference — keep animations, the system default.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return reduce;
}

/** "Terms & Privacy watched" (or the single policy) for a watched-service card. */
function watchedSubtitle(service: Service | undefined): string {
  if (!service || service.policies.length === 0) return 'Watched for you';
  if (service.policies.length >= 2) return 'Terms & Privacy watched';
  const kind = service.policies[0];
  return kind ? `${POLICY_KIND_LABELS[kind]} watched` : 'Watched for you';
}

/**
 * Full-screen sheet for picking which services to watch. Mount it only while
 * open (`{open ? <ManageWatchesModal .../> : null}`) so the selection is
 * seeded from the live watch list at open time. Also used by Settings.
 */
export function ManageWatchesModal({ onClose }: { onClose: () => void }) {
  const theme = useTheme();
  const reduceMotion = useReduceMotion();
  const { services, loading: servicesLoading } = useServices();
  const { watchedServiceIds, loading: watchesLoading } = useWatches();
  const { saveWatches, saving, error } = useSaveWatches();

  // Seed the selection only once the watches subscription has SETTLED. A
  // mount-time seed could capture the pre-settle empty list, and Save would
  // then silently wipe every watch.
  const [selected, setSelected] = useState<string[] | undefined>(undefined);

  // Derived, not seeded from an effect: `effectiveSelected` already falls back
  // to the live list, so "usable" simply means the watches have settled (or
  // the user has already touched something). Writing this from an effect was
  // a synchronous setState-in-effect and bought nothing.
  const seeded = selected !== undefined || !watchesLoading;
  const effectiveSelected = selected ?? watchedServiceIds;
  const atLimit = effectiveSelected.length >= MAX_WATCHED_SERVICES;
  const dirty = seeded && effectiveSelected.join('\n') !== watchedServiceIds.join('\n');

  function toggle(serviceId: string) {
    if (!seeded) return;
    setSelected((prev) => {
      const base = prev ?? watchedServiceIds;
      return base.includes(serviceId)
        ? base.filter((id) => id !== serviceId)
        : base.length < MAX_WATCHED_SERVICES
          ? [...base, serviceId]
          : base;
    });
  }

  async function onSave() {
    if (!seeded) return;
    const ok = await saveWatches(effectiveSelected);
    if (ok) onClose();
  }

  return (
    <Modal
      visible
      animationType={reduceMotion ? 'none' : 'slide'}
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <View style={[styles.modalFill, { backgroundColor: theme.background }]}>
        <SafeAreaView style={styles.modalFill} edges={['bottom', 'left', 'right']}>
          <View style={styles.modalColumn}>
            <View style={styles.modalHeader}>
              <ThemedText type="heading">Your services</ThemedText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Cancel"
                onPress={onClose}
                hitSlop={8}
                style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
              >
                <ThemedText type="link">Cancel</ThemedText>
              </Pressable>
            </View>
            <ThemedText type="small" themeColor="textSecondary">
              Pick up to {MAX_WATCHED_SERVICES} services — that’s the free plan. We’ll watch their
              Terms of Service and Privacy Policy for you.
            </ThemedText>

            <ScrollView
              style={styles.modalFill}
              contentContainerStyle={styles.modalList}
              showsVerticalScrollIndicator={false}
            >
              {servicesLoading ? (
                <>
                  <SkeletonCard />
                  <SkeletonCard />
                  <SkeletonCard />
                </>
              ) : services.length === 0 ? (
                <ThemedText type="small" themeColor="textSecondary" style={styles.centerText}>
                  The service catalog isn’t available right now. Please try again in a moment.
                </ThemedText>
              ) : (
                services.map((service) => {
                  const isSelected = effectiveSelected.includes(service.id);
                  return (
                    <SelectableServiceRow
                      key={service.id}
                      service={service}
                      selected={isSelected}
                      disabled={!isSelected && atLimit}
                      onPress={() => toggle(service.id)}
                    />
                  );
                })
              )}
            </ScrollView>

            <View style={styles.modalFooter}>
              <ThemedText type="caption" themeColor="textTertiary">
                {effectiveSelected.length} of {MAX_WATCHED_SERVICES} selected
              </ThemedText>
              {error ? (
                <ThemedText type="caption" themeColor="danger">
                  {error}
                </ThemedText>
              ) : null}
              <Button title="Save" onPress={onSave} loading={saving} disabled={!dirty || !seeded} />
            </View>
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

export default function HomeScreen() {
  const theme = useTheme();
  const [nowMs] = useState(() => Date.now());
  const { watches, watchedServiceIds, loading: watchesLoading } = useWatches();
  const { servicesById, loading: servicesLoading } = useServices();
  const { changes } = useChanges(watchedServiceIds);
  const { deliveries } = useDeliveries();
  const { userDoc } = useUserDoc();

  // Push is on by default in prefs, but the OS permission + device token only
  // exist after registration — catch up once, right after onboarding.
  usePushCatchUpRegistration({
    onboardingComplete: userDoc?.onboardingComplete === true,
    pushEnabled: userDoc?.notifications?.push === true,
    hasToken: (userDoc?.pushTokens?.length ?? 0) > 0,
  });

  const params = useLocalSearchParams<{ manage?: string }>();
  const [manuallyOpened, setManuallyOpened] = useState(false);

  // Other screens deep-link in with `/?manage=1`. Reading the param during
  // render (rather than copying it into state from an effect) means the sheet
  // is open on the very first frame, with no flash of the closed screen.
  const manageOpen = manuallyOpened || params.manage === '1';

  function openManage() {
    setManuallyOpened(true);
  }

  function closeManage() {
    setManuallyOpened(false);
    // Clear the deep-link param, or the sheet would immediately reopen.
    if (params.manage) router.setParams({ manage: '' });
  }

  // Gentle entrance: fade + drift up. Skipped entirely under reduce-motion.
  const [entrance] = useState(() => new Animated.Value(0));
  useEffect(() => {
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((reduceMotion) => {
        if (cancelled) return;
        if (reduceMotion) {
          entrance.setValue(1);
          return;
        }
        Animated.timing(entrance, { toValue: 1, duration: 450, useNativeDriver: true }).start();
      })
      .catch(() => entrance.setValue(1));
    return () => {
      cancelled = true;
    };
  }, [entrance]);

  const loading = watchesLoading || servicesLoading;
  const watching = watches.length;
  const unread = changes.filter((change) => isChangeUnread(deliveries, change.id));
  const firstUnread = unread[0];

  const mood: EyeMood = watching === 0 ? 'sleepy' : unread.length > 0 ? 'neutral' : 'happy';
  const caption =
    watching > 0
      ? `Watching ${watching} service${watching === 1 ? '' : 's'} for you`
      : 'Nothing being watched yet';

  // Most recent change per watched service, for the subtle card hint.
  const latestByService = new Map<string, PolicyChange>();
  for (const change of changes) {
    if (!latestByService.has(change.serviceId)) latestByService.set(change.serviceId, change);
  }

  return (
    <Screen withTabBar>
      <Animated.View
        style={[
          styles.animatedColumn,
          {
            opacity: entrance,
            transform: [
              { translateY: entrance.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) },
            ],
          },
        ]}
      >
        <View style={styles.hero}>
          <EyeIllustration size={150} mood={mood} />
          <ThemedText type="small" themeColor="textSecondary">
            {caption}
          </ThemedText>
        </View>

        {firstUnread ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`New change: ${firstUnread.serviceName} updated its ${POLICY_KIND_LABELS[firstUnread.policyKind]}`}
            onPress={() => router.push(`/change/${firstUnread.id}`)}
            style={({ pressed }) => [
              styles.banner,
              { backgroundColor: theme.accentSoft, opacity: pressed ? 0.85 : 1 },
            ]}
          >
            <View style={[styles.bannerDot, { backgroundColor: theme.accent }]} />
            <ThemedText type="small" style={styles.bannerText}>
              <ThemedText type="smallBold">{firstUnread.serviceName}</ThemedText> updated its{' '}
              {POLICY_KIND_LABELS[firstUnread.policyKind]}
              {unread.length > 1
                ? ` — and ${unread.length - 1} more update${unread.length > 2 ? 's' : ''}`
                : ''}
            </ThemedText>
            <Ionicons name="chevron-forward" size={16} color={theme.accent} />
          </Pressable>
        ) : null}

        {loading ? (
          <View style={styles.cards}>
            <SkeletonCard />
            <SkeletonCard />
          </View>
        ) : watching > 0 ? (
          <View>
            <SectionHeader
              title="Watching"
              action={{ label: 'Edit', onPress: openManage }}
            />
            <View style={styles.cards}>
              {watches.map((watch) => {
                const service = servicesById.get(watch.serviceId);
                const latest = latestByService.get(watch.serviceId);
                return (
                  <ServiceCard
                    key={watch.serviceId}
                    service={
                      service ?? {
                        // Catalog entry not loaded (e.g. service hidden since) —
                        // fall back to the denormalized watch fields.
                        id: watch.serviceId,
                        name: watch.serviceName,
                        category: 'other',
                        brandColor: theme.accent,
                        domains: [],
                        aliases: [],
                        provider: 'ota',
                        providerServiceId: watch.serviceId,
                        policies: ['Terms of Service'],
                        status: 'active',
                        createdAt: watch.addedAt,
                        updatedAt: watch.addedAt,
                      }
                    }
                    subtitle={watchedSubtitle(service)}
                    right={
                      latest ? (
                        <ThemedText type="caption" themeColor="textTertiary">
                          {formatRelativeTime(latest.detectedAt, nowMs)}
                        </ThemedText>
                      ) : undefined
                    }
                    onPress={latest ? () => router.push(`/change/${latest.id}`) : undefined}
                  />
                );
              })}
            </View>
            <ThemedText type="caption" themeColor="textTertiary" style={styles.tierNote}>
              Free plan — watch up to {MAX_WATCHED_SERVICES} services.
            </ThemedText>
          </View>
        ) : (
          <Card style={styles.emptyCard}>
            <View style={[styles.emptyIcon, { backgroundColor: theme.accentSoft }]}>
              <Ionicons name="eye-outline" size={26} color={theme.accent} />
            </View>
            <ThemedText type="heading" style={styles.centerText}>
              Pick your services
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary" style={styles.centerText}>
              Choose the services you rely on and we’ll tell you when their terms or privacy
              policies change — in plain English. Free for up to {MAX_WATCHED_SERVICES} services.
            </ThemedText>
            <Button title="Choose services" onPress={openManage} />
          </Card>
        )}
      </Animated.View>

      {manageOpen ? <ManageWatchesModal onClose={closeManage} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  animatedColumn: { gap: Spacing.three },
  hero: {
    alignItems: 'center',
    gap: Spacing.three,
    marginTop: Spacing.five,
    marginBottom: Spacing.two,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    borderRadius: Radius.lg,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
  },
  bannerDot: { width: 8, height: 8, borderRadius: Radius.full },
  bannerText: { flex: 1 },
  cards: { gap: Spacing.two },
  tierNote: { textAlign: 'center', marginTop: Spacing.three },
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
  // Manage modal
  modalFill: { flex: 1 },
  modalColumn: {
    flex: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.four,
    gap: Spacing.three,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalList: { gap: Spacing.two, paddingBottom: Spacing.three },
  modalFooter: { gap: Spacing.two, paddingBottom: Spacing.two },
});
