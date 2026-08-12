import { MAX_WATCHED_SERVICES, type Service } from '@affects-you/shared';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { doc, updateDoc } from 'firebase/firestore';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Screen } from '@/components/ui/screen';
import { SkeletonCard } from '@/components/ui/skeleton';
import { SelectableServiceRow } from '@/components/ui/selectable-service-row';
import { Radius, Spacing } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-context';
import { useSaveWatches } from '@/features/watching/use-watches';
import { useServices } from '@/features/watching/use-services';
import { useTheme } from '@/hooks/use-theme';
import { db } from '@/lib/firebase';

/** Case-insensitive match against everything a person might type. */
function matchesQuery(service: Service, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (service.name.toLowerCase().includes(q)) return true;
  if (service.category.includes(q)) return true;
  if (service.aliases.some((alias) => alias.includes(q))) return true;
  return service.domains.some((domain) => domain.includes(q));
}

export default function OnboardingPick() {
  const theme = useTheme();
  const { user } = useAuth();
  const { services, loading } = useServices();
  const { saveWatches, saving, error: saveError } = useSaveWatches();

  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  // Insertion order preserved — first pick stays first.
  const [selected, setSelected] = useState<string[]>([]);
  const [finishing, setFinishing] = useState(false);
  const [localError, setLocalError] = useState<string | undefined>();

  const filtered = useMemo(
    () => services.filter((service) => matchesQuery(service, query)),
    [services, query],
  );

  const atLimit = selected.length >= MAX_WATCHED_SERVICES;

  function toggle(serviceId: string) {
    setLocalError(undefined);
    setSelected((prev) =>
      prev.includes(serviceId)
        ? prev.filter((id) => id !== serviceId)
        : prev.length >= MAX_WATCHED_SERVICES
          ? prev
          : [...prev, serviceId],
    );
  }

  async function finish(serviceIds: string[]) {
    if (!user) return;
    setLocalError(undefined);
    const ok = await saveWatches(serviceIds);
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
  const catalogEmpty = !loading && services.length === 0;

  return (
    <Screen scroll={false}>
      <View style={styles.header}>
        <ThemedText type="caption" themeColor="accent">
          PICK SERVICES
        </ThemedText>
        <ThemedText type="title">What do you use?</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          Choose up to {MAX_WATCHED_SERVICES} — free plan. We’ll watch their Terms of Service and
          Privacy Policy for you.
        </ThemedText>
      </View>

      <View
        style={[
          styles.search,
          {
            backgroundColor: theme.card,
            borderColor: searchFocused ? theme.accent : theme.border,
          },
        ]}
      >
        <Ionicons name="search-outline" size={18} color={theme.textTertiary} />
        <TextInput
          accessibilityLabel="Search services"
          placeholder="Search services"
          placeholderTextColor={theme.textTertiary}
          autoCapitalize="none"
          autoCorrect={false}
          value={query}
          onChangeText={setQuery}
          onFocus={() => setSearchFocused(true)}
          onBlur={() => setSearchFocused(false)}
          style={[styles.searchInput, { color: theme.text }]}
        />
        {query.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            hitSlop={8}
            onPress={() => setQuery('')}
          >
            <Ionicons name="close-circle" size={18} color={theme.textTertiary} />
          </Pressable>
        ) : null}
      </View>

      <View style={styles.counterRow}>
        <ThemedText type="smallBold" themeColor="textSecondary">
          {selected.length} of {MAX_WATCHED_SERVICES} selected
        </ThemedText>
        {atLimit ? (
          <ThemedText type="caption" themeColor="textTertiary">
            That’s your {MAX_WATCHED_SERVICES} — deselect one to swap.
          </ThemedText>
        ) : null}
      </View>

      {loading ? (
        <View style={styles.skeletons}>
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </View>
      ) : catalogEmpty ? (
        <View style={styles.emptyState}>
          <Ionicons name="cloud-offline-outline" size={36} color={theme.textTertiary} />
          <ThemedText type="heading" style={styles.centerText}>
            Couldn’t load the catalog
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary" style={styles.centerText}>
            Check your connection and come back — or finish setup now and pick services later.
          </ThemedText>
          <Button
            title="Finish setup without picking"
            variant="ghost"
            onPress={() => finish([])}
            loading={busy}
          />
        </View>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(service) => service.id}
          renderItem={({ item }) => {
            const isSelected = selected.includes(item.id);
            return (
              <SelectableServiceRow
                service={item}
                selected={isSelected}
                disabled={!isSelected && atLimit}
                onPress={() => toggle(item.id)}
              />
            );
          }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.listContent}
          style={styles.list}
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <Ionicons name="search-outline" size={32} color={theme.textTertiary} />
              <ThemedText type="small" themeColor="textSecondary" style={styles.centerText}>
                No matches for “{query.trim()}”. We’re adding more services all the time.
              </ThemedText>
            </View>
          }
        />
      )}

      {errorText ? (
        <ThemedText type="small" themeColor="danger">
          {errorText}
        </ThemedText>
      ) : null}

      {!catalogEmpty ? (
        <Button
          title={
            selected.length > 0
              ? `Watch ${selected.length === 1 ? 'this service' : `these ${selected.length} services`}`
              : 'Watch these services'
          }
          disabled={selected.length === 0}
          loading={busy}
          onPress={() => finish(selected)}
        />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: Spacing.two, marginTop: Spacing.four },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    borderRadius: Radius.md,
    borderWidth: 1,
    paddingHorizontal: Spacing.three,
  },
  searchInput: {
    flex: 1,
    minHeight: 46,
    fontSize: 16,
    paddingVertical: 0,
  },
  counterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  skeletons: { gap: Spacing.two, flex: 1 },
  list: { flex: 1 },
  listContent: { gap: Spacing.two, paddingBottom: Spacing.three },
  emptyState: {
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.five,
    paddingHorizontal: Spacing.three,
  },
  centerText: { textAlign: 'center' },
});
