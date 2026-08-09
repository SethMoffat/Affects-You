import { assessLifecycle, lifecycleReasonLabel, normalizeKey } from '@affects-you/shared';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ChipSelect } from '@/components/ui/chip-select';
import { Screen } from '@/components/ui/screen';
import { TextField } from '@/components/ui/text-field';
import { Spacing } from '@/constants/theme';
import { RelationshipCard, StatusPill } from '@/features/relationships/relationship-card';
import {
  hasFreshCurationVouch,
  useRelationships,
} from '@/features/relationships/use-relationships';
import { useTheme } from '@/hooks/use-theme';

const PERIODS = [
  { value: 'monthly', label: 'Monthly' },
  { value: 'yearly', label: 'Yearly' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'quarterly', label: 'Quarterly' },
  { value: 'unknown', label: 'Not sure' },
] as const;

function confirmDelete(orgName: string, onConfirm: () => void) {
  const title = `Remove ${orgName}?`;
  const message = 'We’ll stop watching it and remove it from your list.';
  if (Platform.OS === 'web') {
    if (window.confirm(`${title}\n\n${message}`)) onConfirm();
  } else {
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: onConfirm },
    ]);
  }
}

export default function RelationshipDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const { relationships, approve, reject, pause, resume, remove, updateRelationship } =
    useRelationships();

  const rel = relationships.find((r) => r.id === id);

  const [editing, setEditing] = useState(false);
  const [orgName, setOrgName] = useState('');
  const [productName, setProductName] = useState('');
  const [planName, setPlanName] = useState('');
  const [price, setPrice] = useState('');
  const [period, setPeriod] = useState<(typeof PERIODS)[number]['value']>('monthly');
  const [renewalDate, setRenewalDate] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | undefined>();
  // Session-stable clock for lifecycle display (purity rules).
  const [nowMs] = useState(() => Date.now());

  if (!rel) {
    return (
      <Screen scroll={false}>
        <View style={styles.center}>
          <ThemedText type="heading">Service not found</ThemedText>
          <Button title="Back" variant="secondary" onPress={() => router.back()} />
        </View>
      </Screen>
    );
  }

  function startEditing() {
    if (!rel) return;
    setOrgName(rel.orgName);
    setProductName(rel.productName);
    setPlanName(rel.planName);
    setPrice(rel.price !== undefined ? String(rel.price) : '');
    setPeriod(rel.billingPeriod === 'one_time' ? 'unknown' : rel.billingPeriod);
    setRenewalDate(rel.renewalDate ?? '');
    setEditing(true);
  }

  async function saveEdits() {
    if (!rel) return;
    const name = orgName.trim();
    if (!name) {
      setError('The company name can’t be empty.');
      return;
    }
    const parsedPrice = price.trim() ? Number.parseFloat(price.replace(',', '.')) : undefined;
    if (price.trim() && (!Number.isFinite(parsedPrice) || parsedPrice! < 0)) {
      setError('The price should be a number like 11.99.');
      return;
    }
    if (renewalDate.trim() && !/^\d{4}-\d{2}-\d{2}$/.test(renewalDate.trim())) {
      setError('Renewal date should look like 2026-11-12 (or leave it empty).');
      return;
    }
    setSaving(true);
    setError(undefined);
    try {
      await updateRelationship(rel.id, {
        orgName: name,
        productName: productName.trim(),
        planName: planName.trim(),
        orgKey: normalizeKey(name),
        productKey: normalizeKey(productName),
        planKey: normalizeKey(planName),
        ...(parsedPrice !== undefined ? { price: parsedPrice } : {}),
        billingPeriod: period,
        ...(renewalDate.trim() ? { renewalDate: renewalDate.trim() } : {}),
      });
      setEditing(false);
    } catch (err) {
      console.warn('[relationship] save failed', err);
      setError('Could not save changes. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  // Lifecycle-aware framing: an un-reviewed candidate whose evidence says
  // the subscription is over gets "looks finished" treatment, not a pitch
  // to watch it. Explicit 'ended' status gets the same card.
  const lifecycle = assessLifecycle({
    evidence: rel.evidence ?? [],
    billingPeriod: rel.billingPeriod,
    ...(rel.renewalDate ? { renewalDate: rel.renewalDate } : {}),
    now: nowMs,
  });
  const awaitingReview = rel.status === 'likely' || rel.status === 'needs_review';
  const looksEnded =
    rel.status === 'ended' ||
    (awaitingReview && !hasFreshCurationVouch(rel, nowMs) && lifecycle.state === 'ended');
  const pendingApproval = awaitingReview && !looksEnded;
  const endedReason =
    lifecycleReasonLabel(
      lifecycle.state === 'ended' ? lifecycle : { state: 'ended', reason: 'stale_evidence' },
    ) ?? 'No recent billing activity';
  const evidence = rel.evidence ?? [];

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
        <ThemedText type="title" style={styles.headerTitle} numberOfLines={1}>
          {rel.orgName}
        </ThemedText>
        <StatusPill status={rel.status} />
      </View>

      {editing ? (
        <View style={styles.form}>
          <TextField label="Company" value={orgName} onChangeText={setOrgName} />
          <TextField label="Product" value={productName} onChangeText={setProductName} />
          <TextField label="Plan" value={planName} onChangeText={setPlanName} />
          <TextField
            label="Price per period"
            keyboardType="decimal-pad"
            value={price}
            onChangeText={setPrice}
          />
          <ChipSelect label="Billed" options={[...PERIODS]} value={period} onChange={setPeriod} />
          <TextField
            label="Next renewal"
            placeholder="YYYY-MM-DD"
            autoCapitalize="none"
            value={renewalDate}
            onChangeText={setRenewalDate}
          />
          {error ? (
            <ThemedText type="small" themeColor="danger">
              {error}
            </ThemedText>
          ) : null}
          <Button title="Save changes" onPress={saveEdits} loading={saving} />
          <Button title="Cancel" variant="ghost" onPress={() => setEditing(false)} />
        </View>
      ) : (
        <>
          <RelationshipCard relationship={rel} />

          {pendingApproval ? (
            <Card>
              <ThemedText type="subtitle">Is this yours?</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                We found this in your billing emails. Approve it and we’ll start watching for
                changes that affect it.
              </ThemedText>
              <Button title="Yes, watch it" onPress={() => approve(rel.id)} />
              <Button title="Not mine" variant="ghost" onPress={() => reject(rel.id)} />
            </Card>
          ) : null}

          {looksEnded ? (
            <Card>
              <ThemedText type="subtitle">This looks finished</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {endedReason}. We’re not watching it and it won’t generate alerts. If you still use
                it, bring it back with one tap.
              </ThemedText>
              <Button
                title="Still using this — watch it"
                variant="secondary"
                onPress={() => resume(rel.id)}
              />
            </Card>
          ) : null}

          <Card>
            <ThemedText type="subtitle">Manage</ThemedText>
            <Button title="Edit details" variant="secondary" onPress={startEditing} />
            {rel.status === 'paused' ? (
              <Button title="Resume watching" variant="secondary" onPress={() => resume(rel.id)} />
            ) : rel.status === 'confirmed' ? (
              <Button title="Pause watching" variant="secondary" onPress={() => pause(rel.id)} />
            ) : null}
            <Button
              title="Remove"
              variant="danger"
              onPress={() =>
                confirmDelete(rel.orgName, async () => {
                  await remove(rel.id);
                  router.back();
                })
              }
            />
          </Card>

          {evidence.length > 0 ? (
            <Card>
              <ThemedText type="subtitle">Where this came from</ThemedText>
              {evidence.slice(0, 5).map((ev, i) => (
                <View key={i} style={[styles.evidenceRow, { borderTopColor: theme.border }]}>
                  <Ionicons name="mail-outline" size={16} color={theme.textTertiary} />
                  <View style={styles.evidenceText}>
                    <ThemedText type="small" numberOfLines={1}>
                      {ev.subject ?? 'Email'}
                    </ThemedText>
                    <ThemedText type="caption" themeColor="textTertiary">
                      {[
                        ev.senderDomain,
                        ev.messageDate
                          ? new Date(ev.messageDate).toLocaleDateString(undefined, {
                              year: 'numeric',
                              month: 'short',
                              day: 'numeric',
                            })
                          : undefined,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </ThemedText>
                  </View>
                </View>
              ))}
              <ThemedText type="caption" themeColor="textTertiary">
                We keep references to these emails — not the emails themselves.
              </ThemedText>
            </Card>
          ) : null}
        </>
      )}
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
  headerTitle: { flex: 1 },
  form: { gap: Spacing.three },
  evidenceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Spacing.two,
  },
  evidenceText: { flex: 1, gap: 1 },
});
