import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Screen } from '@/components/ui/screen';
import { TextField } from '@/components/ui/text-field';
import { Spacing } from '@/constants/theme';
import { useAdminStats } from '@/features/admin/use-admin-data';
import { registryAdmin, useOrganizations } from '@/features/registry/use-registry';
import { useTheme } from '@/hooks/use-theme';

function StatTile({
  label,
  value,
  tone,
}: {
  label: string;
  value: number | string;
  tone?: 'ok' | 'warn' | 'bad';
}) {
  const theme = useTheme();
  const color = tone === 'bad' ? theme.danger : tone === 'warn' ? theme.warning : theme.text;
  return (
    <View style={[styles.tile, { backgroundColor: theme.backgroundElement }]}>
      <ThemedText type="title" style={{ color }}>
        {value}
      </ThemedText>
      <ThemedText type="caption" themeColor="textTertiary">
        {label}
      </ThemedText>
    </View>
  );
}

export default function AdminHome() {
  const theme = useTheme();
  const { organizations, loading } = useOrganizations();
  const { stats, refresh, loading: statsLoading } = useAdminStats();
  const [newOrgName, setNewOrgName] = useState('');
  const [creating, setCreating] = useState(false);

  async function createOrg() {
    const name = newOrgName.trim();
    if (!name) return;
    setCreating(true);
    try {
      const id = await registryAdmin.upsertOrganization({ name });
      setNewOrgName('');
      router.push(`/admin/org/${id}`);
    } finally {
      setCreating(false);
    }
  }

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
          Admin
        </ThemedText>
        <Pressable accessibilityRole="button" accessibilityLabel="Refresh stats" onPress={refresh}>
          <Ionicons
            name="refresh"
            size={20}
            color={statsLoading ? theme.textTertiary : theme.accent}
          />
        </Pressable>
      </View>

      {stats ? (
        <View style={styles.tiles}>
          <StatTile label="Users" value={stats.users} />
          <StatTile label="Active sources" value={stats.sources.active} />
          <StatTile
            label="Failing sources"
            value={stats.sources.failing}
            tone={stats.sources.failing > 0 ? 'bad' : 'ok'}
          />
          <StatTile
            label="Pending review"
            value={stats.changeEvents.pendingReview}
            tone={stats.changeEvents.pendingReview > 0 ? 'warn' : 'ok'}
          />
          <StatTile label="Confirmed events" value={stats.changeEvents.confirmed} />
          <StatTile
            label="Dead jobs"
            value={stats.jobs.dead}
            tone={stats.jobs.dead > 0 ? 'bad' : 'ok'}
          />
        </View>
      ) : null}

      <View style={styles.nav}>
        <Button
          title="Review change events"
          variant="secondary"
          onPress={() => router.push('/admin/events')}
        />
        <Button
          title="Source health"
          variant="secondary"
          onPress={() => router.push('/admin/sources')}
        />
        <Button
          title="User feedback"
          variant="secondary"
          onPress={() => router.push('/admin/feedback')}
        />
      </View>

      <Card>
        <ThemedText type="subtitle">Add organization</ThemedText>
        <TextField
          label="Canonical name"
          placeholder="e.g. Adobe"
          value={newOrgName}
          onChangeText={setNewOrgName}
        />
        <Button title="Create" onPress={createOrg} loading={creating} />
      </Card>

      <View style={styles.list}>
        <ThemedText type="caption" themeColor="textTertiary">
          ORGANIZATIONS
        </ThemedText>
        {organizations.map((org) => (
          <Pressable
            key={org.id}
            accessibilityRole="button"
            onPress={() => router.push(`/admin/org/${org.id}`)}
            style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
          >
            <Card style={styles.orgRow}>
              <View style={styles.orgText}>
                <ThemedText type="subtitle">{org.name}</ThemedText>
                <ThemedText type="caption" themeColor="textTertiary">
                  {org.domains.join(', ') || 'no domains'} ·{' '}
                  {org.status === 'active' ? 'active' : 'archived'}
                </ThemedText>
              </View>
              <Ionicons name="chevron-forward" size={18} color={theme.textTertiary} />
            </Card>
          </Pressable>
        ))}
        {organizations.length === 0 && !loading ? (
          <ThemedText type="small" themeColor="textSecondary">
            No organizations yet. Seed the registry with `node scripts/seed-registry.mjs` or add one
            above.
          </ThemedText>
        ) : null}
      </View>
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
  headerTitle: { flex: 1 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  tile: {
    flexGrow: 1,
    flexBasis: '30%',
    borderRadius: 12,
    padding: Spacing.three,
    gap: 2,
  },
  nav: { gap: Spacing.two },
  list: { gap: Spacing.two },
  orgRow: { flexDirection: 'row', alignItems: 'center' },
  orgText: { flex: 1, gap: 2 },
});
