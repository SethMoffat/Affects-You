import { Ionicons } from '@expo/vector-icons';
import { doc, updateDoc } from 'firebase/firestore';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Screen } from '@/components/ui/screen';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-context';
import { RelationshipCard } from '@/features/relationships/relationship-card';
import { pendingReview, useRelationships } from '@/features/relationships/use-relationships';
import { useTheme } from '@/hooks/use-theme';
import { db } from '@/lib/firebase';

export default function OnboardingResults() {
  const theme = useTheme();
  const { user } = useAuth();
  const { relationships, approve, reject, loading } = useRelationships();
  const [finishing, setFinishing] = useState(false);

  const candidates = pendingReview(relationships);
  const confirmed = relationships.filter((r) => r.status === 'confirmed');

  async function finish() {
    if (!user) return;
    setFinishing(true);
    try {
      await updateDoc(doc(db, 'users', user.uid), {
        onboardingComplete: true,
        updatedAt: Date.now(),
      });
      router.replace('/');
    } finally {
      setFinishing(false);
    }
  }

  return (
    <Screen>
      <View style={styles.header}>
        <ThemedText type="caption" themeColor="accent">
          STEP 2 OF 2
        </ThemedText>
        <ThemedText type="title">Here’s what we found</ThemedText>
        <ThemedText themeColor="textSecondary">
          Approve the services you want us to watch. Remove anything that doesn’t belong — we’ll
          never bring it back.
        </ThemedText>
      </View>

      {candidates.length === 0 && !loading ? (
        <Card style={styles.emptyCard}>
          <Ionicons
            name={confirmed.length > 0 ? 'checkmark-circle' : 'search-outline'}
            size={32}
            color={confirmed.length > 0 ? theme.positive : theme.textTertiary}
          />
          <ThemedText type="heading">
            {confirmed.length > 0 ? 'All reviewed' : 'Nothing found yet'}
          </ThemedText>
          <ThemedText themeColor="textSecondary" style={styles.centerText}>
            {confirmed.length > 0
              ? `We’re watching ${confirmed.length} service${confirmed.length === 1 ? '' : 's'} for you.`
              : 'No subscription emails surfaced. You can add services manually from the Services tab.'}
          </ThemedText>
        </Card>
      ) : (
        <View style={styles.list}>
          {candidates.map((rel) => (
            <RelationshipCard key={rel.id} relationship={rel}>
              <View style={[styles.actionsRow, { borderTopColor: theme.border }]}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Not mine: ${rel.orgName}`}
                  onPress={() => reject(rel.id)}
                  style={({ pressed }) => [styles.actionBtn, { opacity: pressed ? 0.6 : 1 }]}
                >
                  <Ionicons name="close" size={18} color={theme.textSecondary} />
                  <ThemedText type="smallBold" themeColor="textSecondary">
                    Not mine
                  </ThemedText>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Watch ${rel.orgName}`}
                  onPress={() => approve(rel.id)}
                  style={({ pressed }) => [
                    styles.actionBtn,
                    styles.approveBtn,
                    { backgroundColor: theme.accentSoft, opacity: pressed ? 0.7 : 1 },
                  ]}
                >
                  <Ionicons name="checkmark" size={18} color={theme.accent} />
                  <ThemedText type="smallBold" style={{ color: theme.accent }}>
                    Watch this
                  </ThemedText>
                </Pressable>
              </View>
            </RelationshipCard>
          ))}
        </View>
      )}

      {confirmed.length > 0 ? (
        <ThemedText type="small" themeColor="textSecondary" style={styles.centerText}>
          {confirmed.length} approved so far
        </ThemedText>
      ) : null}

      <Button
        title={candidates.length > 0 ? 'Finish — watch approved services' : 'Continue to the app'}
        onPress={finish}
        loading={finishing}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: Spacing.two, marginTop: Spacing.four },
  list: { gap: Spacing.two },
  emptyCard: { alignItems: 'center', paddingVertical: Spacing.five, gap: Spacing.two },
  centerText: { textAlign: 'center' },
  actionsRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: Spacing.two,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Spacing.two,
    marginTop: Spacing.one,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: 999,
  },
  approveBtn: {},
});
