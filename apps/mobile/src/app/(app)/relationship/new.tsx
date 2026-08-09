import { normalizeKey } from '@affects-you/shared';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { collection, doc, setDoc } from 'firebase/firestore';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { ChipSelect } from '@/components/ui/chip-select';
import { Screen } from '@/components/ui/screen';
import { TextField } from '@/components/ui/text-field';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-context';
import { useTheme } from '@/hooks/use-theme';
import { db } from '@/lib/firebase';

const PERIODS = [
  { value: 'monthly', label: 'Monthly' },
  { value: 'yearly', label: 'Yearly' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'quarterly', label: 'Quarterly' },
  { value: 'unknown', label: 'Not sure' },
] as const;

const CURRENCIES = [
  { value: 'USD', label: '$ USD' },
  { value: 'EUR', label: '€ EUR' },
  { value: 'GBP', label: '£ GBP' },
  { value: 'CAD', label: 'CA$' },
] as const;

export default function NewRelationshipScreen() {
  const theme = useTheme();
  const { user } = useAuth();

  const [orgName, setOrgName] = useState('');
  const [productName, setProductName] = useState('');
  const [planName, setPlanName] = useState('');
  const [price, setPrice] = useState('');
  const [currency, setCurrency] = useState<(typeof CURRENCIES)[number]['value']>('USD');
  const [period, setPeriod] = useState<(typeof PERIODS)[number]['value']>('monthly');
  const [renewalDate, setRenewalDate] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  async function save() {
    if (!user) return;
    const name = orgName.trim();
    if (!name) {
      setError('Who do you pay? Enter the company name.');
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

    setBusy(true);
    setError(undefined);
    try {
      const ref = doc(collection(db, 'users', user.uid, 'relationships'));
      const t = Date.now();
      await setDoc(ref, {
        id: ref.id,
        userId: user.uid,
        orgName: name,
        productName: productName.trim(),
        planName: planName.trim(),
        orgKey: normalizeKey(name),
        productKey: normalizeKey(productName),
        planKey: normalizeKey(planName),
        ...(parsedPrice !== undefined ? { price: parsedPrice } : {}),
        currency,
        billingPeriod: period,
        ...(renewalDate.trim() ? { renewalDate: renewalDate.trim() } : {}),
        status: 'confirmed',
        confidence: 1,
        source: 'manual',
        evidence: [],
        createdAt: t,
        updatedAt: t,
      });
      router.back();
    } catch (err) {
      console.warn('[relationship] create failed', err);
      setError('Could not save. Please try again.');
    } finally {
      setBusy(false);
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
        <ThemedText type="title">Add a service</ThemedText>
      </View>
      <ThemedText themeColor="textSecondary">
        Tell us what you pay for and we’ll watch it like the rest.
      </ThemedText>

      <View style={styles.form}>
        <TextField
          label="Company"
          placeholder="e.g. Adobe"
          value={orgName}
          onChangeText={setOrgName}
        />
        <TextField
          label="Product (optional)"
          placeholder="e.g. Creative Cloud"
          value={productName}
          onChangeText={setProductName}
        />
        <TextField
          label="Plan (optional)"
          placeholder="e.g. Individual"
          value={planName}
          onChangeText={setPlanName}
        />
        <TextField
          label="Price per period (optional)"
          placeholder="59.99"
          keyboardType="decimal-pad"
          value={price}
          onChangeText={setPrice}
        />
        <ChipSelect
          label="Currency"
          options={[...CURRENCIES]}
          value={currency}
          onChange={setCurrency}
        />
        <ChipSelect label="Billed" options={[...PERIODS]} value={period} onChange={setPeriod} />
        <TextField
          label="Next renewal (optional)"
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

        <Button title="Start watching" onPress={save} loading={busy} />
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
  form: { gap: Spacing.three, marginTop: Spacing.two },
});
