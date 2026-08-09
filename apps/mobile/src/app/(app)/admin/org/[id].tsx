import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ChipSelect } from '@/components/ui/chip-select';
import { Screen } from '@/components/ui/screen';
import { TextField } from '@/components/ui/text-field';
import { Spacing } from '@/constants/theme';
import {
  registryAdmin,
  useOrganizations,
  useProducts,
  useSources,
  type SourceDoc,
} from '@/features/registry/use-registry';
import { useTheme } from '@/hooks/use-theme';

const SOURCE_KINDS = [
  { value: 'pricing', label: 'Pricing' },
  { value: 'terms', label: 'Terms' },
  { value: 'cancellation', label: 'Cancellation' },
  { value: 'billing', label: 'Billing' },
  { value: 'plans', label: 'Plans' },
  { value: 'other', label: 'Other' },
] as const;

function splitCsv(value: string): string[] {
  return value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export default function AdminOrgDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const { organizations } = useOrganizations();
  const { products } = useProducts(id);
  const { sources } = useSources(id);

  const org = organizations.find((o) => o.id === id);

  const [aliases, setAliases] = useState<string | undefined>();
  const [domains, setDomains] = useState<string | undefined>();
  const [savingOrg, setSavingOrg] = useState(false);

  const [productName, setProductName] = useState('');
  const [productAliases, setProductAliases] = useState('');
  const [productPlans, setProductPlans] = useState('');
  const [addingProduct, setAddingProduct] = useState(false);

  const [sourceLabel, setSourceLabel] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [sourceKind, setSourceKind] = useState<(typeof SOURCE_KINDS)[number]['value']>('pricing');
  const [sourceProductId, setSourceProductId] = useState<string>('');
  const [addingSource, setAddingSource] = useState(false);
  const [sourceError, setSourceError] = useState<string | undefined>();

  if (!org) {
    return (
      <Screen scroll={false}>
        <View style={styles.center}>
          <ThemedText type="heading">Organization not found</ThemedText>
          <Button title="Back" variant="secondary" onPress={() => router.back()} />
        </View>
      </Screen>
    );
  }

  async function saveOrgMeta() {
    if (!org) return;
    setSavingOrg(true);
    try {
      await registryAdmin.upsertOrganization(
        {
          name: org.name,
          aliases: aliases !== undefined ? splitCsv(aliases) : org.aliases,
          domains: domains !== undefined ? splitCsv(domains) : org.domains,
        },
        org.id,
      );
    } finally {
      setSavingOrg(false);
    }
  }

  async function addProduct() {
    if (!org || !productName.trim()) return;
    setAddingProduct(true);
    try {
      await registryAdmin.upsertProduct(org.id, {
        name: productName.trim(),
        aliases: splitCsv(productAliases),
        plans: splitCsv(productPlans).map((name) => ({
          id: name.toLowerCase().replace(/\s+/g, '_'),
          name,
          aliases: [],
        })),
      });
      setProductName('');
      setProductAliases('');
      setProductPlans('');
    } finally {
      setAddingProduct(false);
    }
  }

  async function addSource() {
    if (!org) return;
    if (!sourceLabel.trim() || !sourceUrl.trim()) {
      setSourceError('A label and URL are required.');
      return;
    }
    try {
      new URL(sourceUrl.trim());
    } catch {
      setSourceError('That URL doesn’t look valid.');
      return;
    }
    setAddingSource(true);
    setSourceError(undefined);
    try {
      await registryAdmin.upsertSource({
        orgId: org.id,
        ...(sourceProductId ? { productId: sourceProductId } : {}),
        label: sourceLabel.trim(),
        url: sourceUrl.trim(),
        kind: sourceKind,
      });
      setSourceLabel('');
      setSourceUrl('');
    } finally {
      setAddingSource(false);
    }
  }

  function sourceStatusColor(status: SourceDoc['status']) {
    return status === 'active'
      ? theme.positive
      : status === 'paused'
        ? theme.textTertiary
        : theme.danger;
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
        <ThemedText type="title">{org.name}</ThemedText>
      </View>

      <Card>
        <ThemedText type="subtitle">Matching</ThemedText>
        <TextField
          label="Aliases (comma-separated)"
          placeholder="Adobe Inc, Adobe Systems"
          value={aliases ?? org.aliases.join(', ')}
          onChangeText={setAliases}
        />
        <TextField
          label="Domains (comma-separated)"
          placeholder="adobe.com"
          autoCapitalize="none"
          value={domains ?? org.domains.join(', ')}
          onChangeText={setDomains}
        />
        <Button title="Save" variant="secondary" onPress={saveOrgMeta} loading={savingOrg} />
      </Card>

      <Card>
        <ThemedText type="subtitle">Products</ThemedText>
        {products.map((product) => (
          <View key={product.id} style={[styles.itemRow, { borderTopColor: theme.border }]}>
            <View style={styles.itemText}>
              <ThemedText type="smallBold">{product.name}</ThemedText>
              <ThemedText type="caption" themeColor="textTertiary">
                {product.plans.length > 0
                  ? `Plans: ${product.plans.map((p) => p.name).join(', ')}`
                  : 'No plans listed'}
              </ThemedText>
            </View>
          </View>
        ))}
        <TextField
          label="New product"
          placeholder="e.g. Creative Cloud"
          value={productName}
          onChangeText={setProductName}
        />
        <TextField
          label="Product aliases (comma-separated)"
          placeholder="Creative Cloud All Apps"
          value={productAliases}
          onChangeText={setProductAliases}
        />
        <TextField
          label="Plans (comma-separated)"
          placeholder="Individual, Students, Teams"
          value={productPlans}
          onChangeText={setProductPlans}
        />
        <Button
          title="Add product"
          variant="secondary"
          onPress={addProduct}
          loading={addingProduct}
        />
      </Card>

      <Card>
        <ThemedText type="subtitle">Monitored sources</ThemedText>
        {sources.map((source) => (
          <View key={source.id} style={[styles.itemRow, { borderTopColor: theme.border }]}>
            <View style={styles.itemText}>
              <View style={styles.sourceTitleRow}>
                <View
                  style={[styles.statusDot, { backgroundColor: sourceStatusColor(source.status) }]}
                />
                <ThemedText type="smallBold">{source.label}</ThemedText>
                <ThemedText type="caption" themeColor="textTertiary">
                  {source.kind}
                </ThemedText>
              </View>
              <ThemedText type="caption" themeColor="textTertiary" numberOfLines={1}>
                {source.url}
              </ThemedText>
              {source.lastError ? (
                <ThemedText type="caption" themeColor="danger" numberOfLines={2}>
                  {source.lastError}
                </ThemedText>
              ) : null}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={source.status === 'paused' ? 'Resume source' : 'Pause source'}
              onPress={() =>
                registryAdmin.setSourceStatus(
                  source.id,
                  source.status === 'paused' ? 'active' : 'paused',
                )
              }
              style={styles.iconBtn}
            >
              <Ionicons
                name={source.status === 'paused' ? 'play' : 'pause'}
                size={18}
                color={theme.textSecondary}
              />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Delete source"
              onPress={() => registryAdmin.deleteSource(source.id)}
              style={styles.iconBtn}
            >
              <Ionicons name="trash-outline" size={18} color={theme.danger} />
            </Pressable>
          </View>
        ))}

        <TextField
          label="Label"
          placeholder="Creative Cloud pricing (US)"
          value={sourceLabel}
          onChangeText={setSourceLabel}
        />
        <TextField
          label="URL"
          placeholder="https://www.adobe.com/creativecloud/plans.html"
          autoCapitalize="none"
          value={sourceUrl}
          onChangeText={setSourceUrl}
        />
        <ChipSelect
          label="Kind"
          options={[...SOURCE_KINDS]}
          value={sourceKind}
          onChange={setSourceKind}
        />
        {products.length > 0 ? (
          <ChipSelect
            label="Product (optional)"
            options={[
              { value: '', label: 'Whole org' },
              ...products.map((p) => ({ value: p.id, label: p.name })),
            ]}
            value={sourceProductId}
            onChange={setSourceProductId}
          />
        ) : null}
        {sourceError ? (
          <ThemedText type="small" themeColor="danger">
            {sourceError}
          </ThemedText>
        ) : null}
        <Button title="Add source" variant="secondary" onPress={addSource} loading={addingSource} />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.three },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    marginTop: Spacing.two,
  },
  backBtn: { marginLeft: -Spacing.one },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Spacing.two,
  },
  itemText: { flex: 1, gap: 2 },
  sourceTitleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  iconBtn: { padding: Spacing.two },
});
