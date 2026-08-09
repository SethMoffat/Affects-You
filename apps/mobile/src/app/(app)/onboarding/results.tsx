import { Ionicons } from '@expo/vector-icons';
import { doc, updateDoc, writeBatch } from 'firebase/firestore';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Screen } from '@/components/ui/screen';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-context';
import { OrgMark, RelationshipCard } from '@/features/relationships/relationship-card';
import {
  splitCandidatesByLifecycle,
  useRelationships,
} from '@/features/relationships/use-relationships';
import { useTheme } from '@/hooks/use-theme';
import { db } from '@/lib/firebase';

export default function OnboardingResults() {
  const theme = useTheme();
  const { user } = useAuth();
  const { relationships, approve, reject, loading, updateRelationship } = useRelationships();
  const [finishing, setFinishing] = useState(false);
  // Session-stable clock (purity rules; day-level granularity is plenty).
  const [nowMs] = useState(() => Date.now());
  const [showPast, setShowPast] = useState(false);
  // Services the user explicitly rescued via "Still active?" — the Finish
  // batch must never re-demote them, even if the snapshot lags the write.
  const [rescuedIds, setRescuedIds] = useState<Set<string>>(new Set());

  const { active, ended: endedAll } = splitCandidatesByLifecycle(relationships, nowMs);
  // Rescued items leave the "finished" list immediately, snapshot lag or not.
  const ended = endedAll.filter((e) => !rescuedIds.has(e.relationship.id));
  const confirmed = relationships.filter((r) => r.status === 'confirmed');

  async function finish() {
    if (!user) return;
    setFinishing(true);
    try {
      // Converge: anything still displayed as "looks finished" is persisted as
      // ended so every screen (and future scans) agrees. No taps required.
      // Rescued services are excluded — the user's word beats the heuristic.
      const toPersist = ended.filter(
        (e) => e.relationship.status !== 'ended' && !rescuedIds.has(e.relationship.id),
      );
      if (toPersist.length > 0) {
        const batch = writeBatch(db);
        for (const item of toPersist) {
          batch.update(doc(db, 'users', user.uid, 'relationships', item.relationship.id), {
            status: 'ended',
            updatedAt: Date.now(),
          });
        }
        await batch.commit();
      }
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

      {active.length === 0 && !loading ? (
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
              : 'No current subscriptions surfaced. You can add services manually from the Services tab.'}
          </ThemedText>
        </Card>
      ) : (
        <View style={styles.list}>
          {active.map((rel) => (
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

      {ended.length > 0 ? (
        <View style={styles.pastSection}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={showPast ? 'Hide past services' : 'Show past services'}
            onPress={() => setShowPast(!showPast)}
            style={styles.pastHeader}
          >
            <View style={styles.pastHeaderText}>
              <ThemedText type="subtitle" themeColor="textSecondary">
                These look finished
              </ThemedText>
              <ThemedText type="caption" themeColor="textTertiary">
                {ended.length} service{ended.length === 1 ? '' : 's'} that seem canceled or lapsed —
                we won’t watch them. Nothing to do here.
              </ThemedText>
            </View>
            <Ionicons
              name={showPast ? 'chevron-up' : 'chevron-down'}
              size={18}
              color={theme.textTertiary}
            />
          </Pressable>

          {showPast
            ? ended.map(({ relationship: rel, endedReason }) => (
                <Card key={rel.id} style={styles.pastCard}>
                  <View style={styles.pastRow}>
                    <View style={styles.pastMark}>
                      <OrgMark name={rel.orgName} />
                    </View>
                    <View style={styles.pastBody}>
                      <ThemedText type="smallBold" themeColor="textSecondary" numberOfLines={1}>
                        {[rel.orgName, rel.productName].filter(Boolean).join(' · ')}
                      </ThemedText>
                      {endedReason ? (
                        <ThemedText type="caption" themeColor="textTertiary">
                          {endedReason}
                        </ThemedText>
                      ) : null}
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Still using ${rel.orgName}`}
                      onPress={() => {
                        setRescuedIds((prev) => new Set(prev).add(rel.id));
                        updateRelationship(rel.id, { status: 'confirmed', confidence: 1 });
                      }}
                      style={({ pressed }) => [
                        styles.stillActiveBtn,
                        { backgroundColor: theme.backgroundElement, opacity: pressed ? 0.7 : 1 },
                      ]}
                    >
                      <ThemedText type="caption" themeColor="textSecondary">
                        Still active?
                      </ThemedText>
                    </Pressable>
                  </View>
                </Card>
              ))
            : null}
        </View>
      ) : null}

      {confirmed.length > 0 ? (
        <ThemedText type="small" themeColor="textSecondary" style={styles.centerText}>
          {confirmed.length} approved so far
        </ThemedText>
      ) : null}

      <Button
        title={active.length > 0 ? 'Finish — watch approved services' : 'Continue to the app'}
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
  pastSection: { gap: Spacing.two },
  pastHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.one,
  },
  pastHeaderText: { flex: 1, gap: 2 },
  pastCard: { opacity: 0.75, paddingVertical: Spacing.two },
  pastRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  pastMark: { transform: [{ scale: 0.8 }] },
  pastBody: { flex: 1, gap: 1 },
  stillActiveBtn: {
    paddingHorizontal: Spacing.two + 2,
    paddingVertical: 6,
    borderRadius: 999,
  },
});
