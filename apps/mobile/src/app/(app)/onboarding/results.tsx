import { Ionicons } from '@expo/vector-icons';
import { doc, updateDoc } from 'firebase/firestore';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Screen } from '@/components/ui/screen';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-context';
import { useGmailActions } from '@/features/gmail/use-gmail';
import { useUserDoc } from '@/features/user/use-user-doc';
import { OrgMark, RelationshipCard } from '@/features/relationships/relationship-card';
import {
  splitCandidatesByLifecycle,
  useRelationships,
  type RelationshipDoc,
} from '@/features/relationships/use-relationships';
import { useTheme } from '@/hooks/use-theme';
import { db } from '@/lib/firebase';

/**
 * The delivery screen: after the scan (and its server-side refinement pass)
 * this presents ONE list — the services the user is very likely subscribed
 * to right now. Default path is a single tap: "Looks right — watch these".
 * Everything doubtful sits folded below, opt-in instead of triage.
 */
export default function OnboardingResults() {
  const theme = useTheme();
  const { user } = useAuth();
  const { userDoc } = useUserDoc();
  const { relationships, reject, approve, loading, updateRelationship } = useRelationships();
  const { syncNow } = useGmailActions();
  const [finishing, setFinishing] = useState(false);

  // One silent sync on arrival: the server's refine pass (consolidation +
  // curation) runs even with no new mail, so a list scanned before the
  // latest refinements upgrades itself while the user looks at it. The
  // fingerprint gate makes repeat visits free.
  const syncRequested = useRef(false);
  const gmailConnected = userDoc?.gmail?.connected === true;
  const scanDone = userDoc?.gmail?.scanStatus === 'done';
  useEffect(() => {
    if (!gmailConnected || !scanDone || syncRequested.current) return;
    syncRequested.current = true;
    syncNow().catch((err) => console.warn('[results] background refine failed', err));
  }, [gmailConnected, scanDone, syncNow]);
  // Session-stable clock (purity rules; day-level granularity is plenty).
  const [nowMs] = useState(() => Date.now());
  const [showPast, setShowPast] = useState(false);
  const [showUnsure, setShowUnsure] = useState(false);
  // Local shields against snapshot lag: services the user explicitly rescued
  // ("Still active?") must never be re-demoted by Finish, and ones they just
  // removed must never be re-confirmed by it.
  const [rescuedIds, setRescuedIds] = useState<Set<string>>(new Set());
  const [removedIds, setRemovedIds] = useState<Set<string>>(new Set());

  const { active, ended: endedAll } = splitCandidatesByLifecycle(relationships, nowMs);
  const ended = endedAll.filter((e) => !rescuedIds.has(e.relationship.id));
  const confirmed = relationships.filter((r) => r.status === 'confirmed');
  // The headline list: high-confidence AND current. Doubtful ones opt in.
  const mainList = active.filter((r) => r.status === 'likely' && !removedIds.has(r.id));
  const lessSure = active.filter((r) => r.status === 'needs_review' && !removedIds.has(r.id));

  const watchTotal = mainList.length + confirmed.length;

  async function finish() {
    if (!user) return;
    setFinishing(true);
    try {
      // Per-doc writes, not one batch: the server's refine pass may have
      // absorbed (deleted) a doc since our snapshot, and one missing doc
      // must not sink every confirmation and strand onboarding.
      const writes: Promise<void>[] = [
        // One tap confirms the whole headline list…
        ...mainList.map((rel) =>
          updateDoc(doc(db, 'users', user.uid, 'relationships', rel.id), {
            status: 'confirmed',
            confidence: 1,
            updatedAt: Date.now(),
          }),
        ),
        // …and quietly files the finished ones, honoring explicit rescues.
        ...ended
          .filter(
            (item) =>
              item.relationship.status !== 'ended' && !rescuedIds.has(item.relationship.id),
          )
          .map((item) =>
            updateDoc(doc(db, 'users', user.uid, 'relationships', item.relationship.id), {
              status: 'ended',
              updatedAt: Date.now(),
            }),
          ),
      ];
      const results = await Promise.allSettled(writes);
      const failed = results.filter((r) => r.status === 'rejected');
      if (failed.length > 0) {
        console.warn(`[results] ${failed.length} finish write(s) skipped`, failed[0]);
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

  function removeFromList(rel: RelationshipDoc) {
    setRemovedIds((prev) => new Set(prev).add(rel.id));
    reject(rel.id);
  }

  function unsureCaption(rel: RelationshipDoc): string {
    if (rel.curation?.verdict === 'not_subscription') {
      return rel.curation.reason ?? 'Might not be a subscription';
    }
    return rel.curation?.reason ?? 'We couldn’t fully verify this one';
  }

  return (
    <Screen>
      <View style={styles.header}>
        <ThemedText type="caption" themeColor="accent">
          STEP 2 OF 2
        </ThemedText>
        <ThemedText type="title">Your subscriptions</ThemedText>
        <ThemedText themeColor="textSecondary">
          {mainList.length > 0
            ? 'These look like the services you’re subscribed to right now. Remove anything that isn’t yours — one tap does the rest.'
            : 'Here’s what the scan turned up.'}
        </ThemedText>
      </View>

      {mainList.length === 0 && lessSure.length === 0 && !loading ? (
        <Card style={styles.emptyCard}>
          <Ionicons
            name={confirmed.length > 0 ? 'checkmark-circle' : 'search-outline'}
            size={32}
            color={confirmed.length > 0 ? theme.positive : theme.textTertiary}
          />
          <ThemedText type="heading">
            {confirmed.length > 0 ? 'All set' : 'Nothing found yet'}
          </ThemedText>
          <ThemedText themeColor="textSecondary" style={styles.centerText}>
            {confirmed.length > 0
              ? `We’re watching ${confirmed.length} service${confirmed.length === 1 ? '' : 's'} for you.`
              : 'No current subscriptions surfaced. You can add services manually from the Services tab.'}
          </ThemedText>
        </Card>
      ) : (
        <View style={styles.list}>
          {mainList.map((rel) => (
            <RelationshipCard key={rel.id} relationship={rel}>
              <View style={[styles.actionsRow, { borderTopColor: theme.border }]}>
                {rel.curation?.reason ? (
                  <ThemedText
                    type="caption"
                    themeColor="textTertiary"
                    numberOfLines={1}
                    style={styles.reason}
                  >
                    {rel.curation.reason}
                  </ThemedText>
                ) : (
                  <View style={styles.reason} />
                )}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Not mine: ${rel.orgName}`}
                  onPress={() => removeFromList(rel)}
                  style={({ pressed }) => [styles.actionBtn, { opacity: pressed ? 0.6 : 1 }]}
                >
                  <Ionicons name="close" size={16} color={theme.textSecondary} />
                  <ThemedText type="smallBold" themeColor="textSecondary">
                    Not mine
                  </ThemedText>
                </Pressable>
              </View>
            </RelationshipCard>
          ))}
        </View>
      )}

      {lessSure.length > 0 ? (
        <View style={styles.foldSection}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={showUnsure ? 'Hide unverified services' : 'Show unverified services'}
            onPress={() => setShowUnsure(!showUnsure)}
            style={styles.foldHeader}
          >
            <View style={styles.foldHeaderText}>
              <ThemedText type="subtitle" themeColor="textSecondary">
                Less sure about these
              </ThemedText>
              <ThemedText type="caption" themeColor="textTertiary">
                {lessSure.length} possible service{lessSure.length === 1 ? '' : 's'} we couldn’t
                verify. Add any that are really yours.
              </ThemedText>
            </View>
            <Ionicons
              name={showUnsure ? 'chevron-up' : 'chevron-down'}
              size={18}
              color={theme.textTertiary}
            />
          </Pressable>

          {showUnsure
            ? lessSure.map((rel) => (
                <Card key={rel.id} style={styles.foldCard}>
                  <View style={styles.foldRow}>
                    <View style={styles.foldMark}>
                      <OrgMark name={rel.orgName} />
                    </View>
                    <View style={styles.foldBody}>
                      <ThemedText type="smallBold" themeColor="textSecondary" numberOfLines={1}>
                        {[rel.orgName, rel.productName, rel.planName].filter(Boolean).join(' · ')}
                      </ThemedText>
                      <ThemedText type="caption" themeColor="textTertiary" numberOfLines={1}>
                        {unsureCaption(rel)}
                      </ThemedText>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Add ${rel.orgName}`}
                      onPress={() => approve(rel.id)}
                      style={({ pressed }) => [
                        styles.pillBtn,
                        { backgroundColor: theme.accentSoft, opacity: pressed ? 0.7 : 1 },
                      ]}
                    >
                      <ThemedText type="caption" style={{ color: theme.accent }}>
                        Add
                      </ThemedText>
                    </Pressable>
                  </View>
                </Card>
              ))
            : null}
        </View>
      ) : null}

      {ended.length > 0 ? (
        <View style={styles.foldSection}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={showPast ? 'Hide past services' : 'Show past services'}
            onPress={() => setShowPast(!showPast)}
            style={styles.foldHeader}
          >
            <View style={styles.foldHeaderText}>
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
                <Card key={rel.id} style={styles.foldCard}>
                  <View style={styles.foldRow}>
                    <View style={styles.foldMark}>
                      <OrgMark name={rel.orgName} />
                    </View>
                    <View style={styles.foldBody}>
                      <ThemedText type="smallBold" themeColor="textSecondary" numberOfLines={1}>
                        {[rel.orgName, rel.productName].filter(Boolean).join(' · ')}
                      </ThemedText>
                      {rel.curation?.reason ?? endedReason ? (
                        <ThemedText type="caption" themeColor="textTertiary" numberOfLines={1}>
                          {rel.curation?.reason ?? endedReason}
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
                        styles.pillBtn,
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

      <Button
        title={
          watchTotal > 0
            ? `Looks right — watch ${watchTotal} service${watchTotal === 1 ? '' : 's'}`
            : 'Continue to the app'
        }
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
    alignItems: 'center',
    gap: Spacing.two,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Spacing.two,
    marginTop: Spacing.one,
  },
  reason: { flex: 1 },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: Spacing.two,
    paddingVertical: 6,
    borderRadius: 999,
  },
  foldSection: { gap: Spacing.two },
  foldHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.one,
  },
  foldHeaderText: { flex: 1, gap: 2 },
  foldCard: { opacity: 0.75, paddingVertical: Spacing.two },
  foldRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  foldMark: { transform: [{ scale: 0.8 }] },
  foldBody: { flex: 1, gap: 1 },
  pillBtn: {
    paddingHorizontal: Spacing.two + 2,
    paddingVertical: 6,
    borderRadius: 999,
  },
});
