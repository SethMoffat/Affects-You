import { MAX_WATCHED_SERVICES, type Service } from '@affects-you/shared';
import { router } from 'expo-router';
import { doc, updateDoc } from 'firebase/firestore';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { EyeIllustration } from '@/components/ui/eye-illustration';
import { Screen } from '@/components/ui/screen';
import { SectionHeader } from '@/components/ui/section-header';
import { SkeletonCard } from '@/components/ui/skeleton';
import { SelectableServiceRow } from '@/components/ui/selectable-service-row';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-context';
import { useUserDoc } from '@/features/user/use-user-doc';
import { useSaveWatches } from '@/features/watching/use-watches';
import { useServices } from '@/features/watching/use-services';
import { db } from '@/lib/firebase';

/**
 * The scan's payoff: one ranked list of the services Gmail detection matched.
 * The top picks come pre-selected; everything else waits below, one tap from
 * swapping in once a slot is free.
 */
export default function OnboardingResults() {
  const { user } = useAuth();
  const { userDoc, loading: userLoading } = useUserDoc();
  const { servicesById, loading: servicesLoading } = useServices();
  const { saveWatches, saving, error: saveError } = useSaveWatches();

  const [finishing, setFinishing] = useState(false);
  const [localError, setLocalError] = useState<string | undefined>();
  // undefined = not seeded yet (waiting on the detected list + catalog).
  const [selected, setSelected] = useState<string[] | undefined>(undefined);

  const loading = userLoading || servicesLoading;
  const detected = userDoc?.gmail?.detected;

  // Detected services, best first, resolved against the live catalog.
  // Detection only ever emits catalog services, but a service hidden since
  // the scan simply drops out here.
  const ranked = useMemo(() => {
    if (!detected) return [];
    return [...detected]
      .sort((a, b) => b.score - a.score)
      .map((d) => servicesById.get(d.serviceId))
      .filter((s): s is Service => s !== undefined);
  }, [detected, servicesById]);

  const recommended = ranked.slice(0, MAX_WATCHED_SERVICES);
  const more = ranked.slice(MAX_WATCHED_SERVICES);

  // Pre-selection is derived, not written from an effect: until the user
  // touches anything, the picks simply ARE the top recommendations. (Writing
  // this from an effect was a synchronous setState-in-effect, and it also
  // rendered one frame with nothing selected.)
  const picks =
    selected ?? (loading || detected === undefined ? [] : recommended.map((s) => s.id));
  const atLimit = picks.length >= MAX_WATCHED_SERVICES;

  function toggle(serviceId: string) {
    setLocalError(undefined);
    setSelected((prev) => {
      const current = prev ?? [];
      return current.includes(serviceId)
        ? current.filter((id) => id !== serviceId)
        : current.length >= MAX_WATCHED_SERVICES
          ? current
          : [...current, serviceId];
    });
  }

  async function finish() {
    if (!user) return;
    setLocalError(undefined);
    const ok = await saveWatches(picks);
    if (!ok) return; // saveError carries the friendly message.
    setFinishing(true);
    try {
      await updateDoc(doc(db, 'users', user.uid), {
        onboardingComplete: true,
        updatedAt: Date.now(),
      });
      router.replace('/');
    } catch (err) {
      console.warn('[onboarding] failed to complete onboarding', err);
      setLocalError("Saved your services, but couldn't finish setup. Please try again.");
    } finally {
      setFinishing(false);
    }
  }

  const busy = saving || finishing;
  const errorText = localError ?? saveError;

  if (loading) {
    return (
      <Screen>
        <View style={styles.header}>
          <ThemedText type="caption" themeColor="accent">
            SCAN RESULTS
          </ThemedText>
          <ThemedText type="title">Here’s what we found</ThemedText>
        </View>
        <View style={styles.list}>
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </View>
      </Screen>
    );
  }

  // --- Nothing detected: hand off to the manual picker. ---
  if (ranked.length === 0) {
    return (
      <Screen scroll={false}>
        <View style={styles.emptyCenter}>
          <EyeIllustration size={110} mood="sleepy" />
          <ThemedText type="title" style={styles.centerText}>
            Nothing turned up
          </ThemedText>
          <ThemedText themeColor="textSecondary" style={styles.centerText}>
            We didn’t spot any supported services in your inbox. No problem — picking them yourself
            takes under a minute.
          </ThemedText>
          <View style={styles.emptyActions}>
            <Button
              title="Pick services myself"
              onPress={() => router.replace('/onboarding/pick')}
            />
          </View>
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <View style={styles.header}>
        <ThemedText type="caption" themeColor="accent">
          SCAN RESULTS
        </ThemedText>
        <ThemedText type="title">Here’s what we found</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          Based on who emails you, these look like your services. We’ve pre-selected your top{' '}
          {Math.min(recommended.length, MAX_WATCHED_SERVICES)} — tap to adjust.
        </ThemedText>
      </View>

      <View>
        <SectionHeader title="Recommended for you" />
        <View style={styles.list}>
          {recommended.map((service) => {
            const isSelected = picks.includes(service.id);
            return (
              <SelectableServiceRow
                key={service.id}
                service={service}
                selected={isSelected}
                disabled={!isSelected && atLimit}
                onPress={() => toggle(service.id)}
              />
            );
          })}
        </View>
      </View>

      {more.length > 0 ? (
        <View>
          <SectionHeader title="Also detected" />
          <ThemedText type="caption" themeColor="textTertiary" style={styles.sectionNote}>
            The free plan watches up to {MAX_WATCHED_SERVICES} services. Deselect one above to swap
            in one of these.
          </ThemedText>
          <View style={styles.list}>
            {more.map((service) => {
              const isSelected = picks.includes(service.id);
              return (
                <SelectableServiceRow
                  key={service.id}
                  service={service}
                  selected={isSelected}
                  disabled={!isSelected && atLimit}
                  onPress={() => toggle(service.id)}
                />
              );
            })}
          </View>
        </View>
      ) : null}

      {errorText ? (
        <ThemedText type="small" themeColor="danger">
          {errorText}
        </ThemedText>
      ) : null}

      <View style={styles.footer}>
        <Button
          title={
            picks.length > 0
              ? `Watch ${picks.length === 1 ? 'this service' : `these ${picks.length} services`}`
              : 'Continue without watching'
          }
          onPress={finish}
          loading={busy}
        />
        <Button
          title="Browse the full catalog instead"
          variant="ghost"
          onPress={() => router.push('/onboarding/pick')}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: Spacing.two, marginTop: Spacing.four },
  list: { gap: Spacing.two },
  sectionNote: { marginBottom: Spacing.two },
  footer: { gap: Spacing.two, marginTop: 'auto', paddingTop: Spacing.two },
  emptyCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.three,
    paddingHorizontal: Spacing.three,
  },
  emptyActions: { alignSelf: 'stretch', gap: Spacing.two, marginTop: Spacing.two },
  centerText: { textAlign: 'center' },
});
