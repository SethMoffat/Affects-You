import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Card } from '@/components/ui/card';
import { Screen } from '@/components/ui/screen';
import { Spacing } from '@/constants/theme';
import { useAdminSources } from '@/features/admin/use-admin-data';
import { useTheme } from '@/hooks/use-theme';

function timeAgo(ms?: number): string {
  if (!ms) return 'never';
  const mins = Math.round((Date.now() - ms) / 60000);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

export default function AdminSources() {
  const theme = useTheme();
  const { sources, loading, scanNow, setStatus } = useAdminSources();
  const [busyId, setBusyId] = useState<string | undefined>();

  const failing = sources.filter((s) => s.status === 'failing');
  const rest = sources.filter((s) => s.status !== 'failing');

  async function withBusy(id: string, fn: () => Promise<void>) {
    setBusyId(id);
    try {
      await fn();
    } finally {
      setBusyId(undefined);
    }
  }

  const renderSource = (source: (typeof sources)[number]) => {
    const dotColor =
      source.status === 'active'
        ? theme.positive
        : source.status === 'paused'
          ? theme.textTertiary
          : theme.danger;
    return (
      <Card key={source.id}>
        <View style={styles.titleRow}>
          <View style={[styles.dot, { backgroundColor: dotColor }]} />
          <ThemedText type="subtitle" style={styles.titleText} numberOfLines={1}>
            {source.label}
          </ThemedText>
          <ThemedText type="caption" themeColor="textTertiary">
            {source.kind}
          </ThemedText>
        </View>
        <ThemedText type="caption" themeColor="textTertiary" numberOfLines={1}>
          {source.url}
        </ThemedText>
        <ThemedText type="caption" themeColor="textSecondary">
          Fetched {timeAgo(source.lastFetchAt)} · changed {timeAgo(source.lastChangeAt)}
          {source.failureCount > 0 ? ` · ${source.failureCount} consecutive failures` : ''}
        </ThemedText>
        {source.lastError ? (
          <ThemedText type="caption" themeColor="danger" numberOfLines={2}>
            {source.lastError}
          </ThemedText>
        ) : null}
        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Scan ${source.label} now`}
            disabled={busyId === source.id}
            onPress={() => withBusy(source.id, () => scanNow(source.id))}
            style={({ pressed }) => [
              styles.chip,
              { backgroundColor: theme.accentSoft, opacity: pressed ? 0.7 : 1 },
            ]}
          >
            <Ionicons name="scan-outline" size={14} color={theme.accent} />
            <ThemedText type="caption" style={{ color: theme.accent }}>
              Scan now
            </ThemedText>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={source.status === 'paused' ? 'Resume' : 'Pause'}
            onPress={() =>
              withBusy(source.id, () =>
                setStatus(source.id, source.status === 'paused' ? 'active' : 'paused'),
              )
            }
            style={({ pressed }) => [
              styles.chip,
              { backgroundColor: theme.backgroundElement, opacity: pressed ? 0.7 : 1 },
            ]}
          >
            <Ionicons
              name={source.status === 'paused' ? 'play' : 'pause'}
              size={14}
              color={theme.textSecondary}
            />
            <ThemedText type="caption" themeColor="textSecondary">
              {source.status === 'paused' ? 'Resume' : 'Pause'}
            </ThemedText>
          </Pressable>
        </View>
      </Card>
    );
  };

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
        <ThemedText type="title">Source health</ThemedText>
      </View>

      {failing.length > 0 ? (
        <>
          <ThemedText type="caption" themeColor="danger">
            FAILING — NEEDS ATTENTION
          </ThemedText>
          <View style={styles.list}>{failing.map(renderSource)}</View>
        </>
      ) : null}

      <ThemedText type="caption" themeColor="textTertiary">
        ALL SOURCES ({sources.length})
      </ThemedText>
      {sources.length === 0 && !loading ? (
        <ThemedText type="small" themeColor="textSecondary">
          No sources registered yet.
        </ThemedText>
      ) : (
        <View style={styles.list}>{rest.map(renderSource)}</View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    marginTop: Spacing.two,
  },
  backBtn: { marginLeft: -Spacing.one },
  list: { gap: Spacing.two },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  titleText: { flex: 1 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  actions: { flexDirection: 'row', gap: Spacing.two, marginTop: Spacing.one },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: Spacing.two + 2,
    paddingVertical: 6,
    borderRadius: 999,
  },
});
