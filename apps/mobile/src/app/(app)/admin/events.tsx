import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Screen } from '@/components/ui/screen';
import { Spacing } from '@/constants/theme';
import { usePendingChangeEvents } from '@/features/admin/use-admin-data';
import { useTheme } from '@/hooks/use-theme';

export default function AdminEvents() {
  const theme = useTheme();
  const { events, loading, review } = usePendingChangeEvents();
  const [busyId, setBusyId] = useState<string | undefined>();
  const [expanded, setExpanded] = useState<string | undefined>();

  async function decide(id: string, decision: 'approve' | 'reject') {
    setBusyId(id);
    try {
      await review(id, decision);
    } finally {
      setBusyId(undefined);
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
        <ThemedText type="title">Pending change events</ThemedText>
      </View>
      <ThemedText type="small" themeColor="textSecondary">
        Low-confidence or unclassified detections. Approving releases them into the impact pipeline;
        rejecting discards them. Users are never alerted until you decide.
      </ThemedText>

      {events.length === 0 && !loading ? (
        <Card style={styles.empty}>
          <Ionicons name="checkmark-done" size={28} color={theme.positive} />
          <ThemedText type="heading">Queue is clear</ThemedText>
        </Card>
      ) : (
        <View style={styles.list}>
          {events.map((event) => (
            <Card key={event.id}>
              <ThemedText type="subtitle">{event.summary}</ThemedText>
              <ThemedText type="caption" themeColor="textTertiary">
                {event.eventTypes.join(', ')} · confidence {Math.round(event.confidence * 100)}% ·{' '}
                {new Date(event.detectedAt).toLocaleString()}
              </ThemedText>
              {event.details.oldState || event.details.newState ? (
                <ThemedText type="small" themeColor="textSecondary">
                  {event.details.oldState ? `Before: ${event.details.oldState}` : ''}
                  {event.details.oldState && event.details.newState ? '\n' : ''}
                  {event.details.newState ? `After: ${event.details.newState}` : ''}
                </ThemedText>
              ) : null}

              <Pressable
                accessibilityRole="button"
                onPress={() => setExpanded(expanded === event.id ? undefined : event.id)}
              >
                <ThemedText type="link">
                  {expanded === event.id ? 'Hide raw diff' : 'Show raw diff'}
                </ThemedText>
              </Pressable>
              {expanded === event.id ? (
                <View style={[styles.diffBox, { backgroundColor: theme.backgroundElement }]}>
                  <ThemedText type="code">
                    {event.diffExcerpt.slice(0, 3000) || '(empty)'}
                  </ThemedText>
                </View>
              ) : null}

              <View style={styles.actions}>
                <Button
                  title="Approve"
                  onPress={() => decide(event.id, 'approve')}
                  loading={busyId === event.id}
                  style={styles.actionBtn}
                />
                <Button
                  title="Reject"
                  variant="danger"
                  onPress={() => decide(event.id, 'reject')}
                  loading={busyId === event.id}
                  style={styles.actionBtn}
                />
              </View>
            </Card>
          ))}
        </View>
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
  empty: { alignItems: 'center', paddingVertical: Spacing.five, gap: Spacing.two },
  diffBox: { borderRadius: 10, padding: Spacing.two },
  actions: { flexDirection: 'row', gap: Spacing.two },
  actionBtn: { flex: 1 },
});
