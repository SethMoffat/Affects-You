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
import { registryAdmin, useOrganizations } from '@/features/registry/use-registry';
import { useTheme } from '@/hooks/use-theme';

export default function AdminHome() {
  const theme = useTheme();
  const { organizations, loading } = useOrganizations();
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
        <ThemedText type="title">Registry admin</ThemedText>
      </View>
      <ThemedText themeColor="textSecondary">
        Organizations, products, and the official pages we monitor.
      </ThemedText>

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
  list: { gap: Spacing.two },
  orgRow: { flexDirection: 'row', alignItems: 'center' },
  orgText: { flex: 1, gap: 2 },
});
