import { onSchedule } from 'firebase-functions/v2/scheduler';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import {
  GEMINI_API_KEY,
  GMAIL_OAUTH_REDIRECT_URI,
  GOOGLE_OAUTH_CLIENT_ID,
  GOOGLE_OAUTH_CLIENT_SECRET,
  REGION,
  TOKEN_ENCRYPTION_KEY,
} from '../config';
import { COL, db, now } from '../lib/firestore';
import { log } from '../lib/logger';
import { getGmailForUser, listMessageIds } from './gmail-client';
import { processMessages, refineRelationships } from './scan';
import { dedupeMessageIds } from './queries';

/**
 * Incremental Gmail sync. After onboarding we NEVER rescan the whole mailbox:
 * gmail.users.history.list returns only messages added since the stored
 * historyId. If the cursor expired (Gmail keeps ~a week), we fall back to a
 * narrow newer_than:7d search — still tiny compared to a full scan.
 */

function oauthConfig() {
  return {
    clientId: GOOGLE_OAUTH_CLIENT_ID.value(),
    clientSecret: GOOGLE_OAUTH_CLIENT_SECRET.value(),
    redirectUri: GMAIL_OAUTH_REDIRECT_URI.value(),
    tokenKey: TOKEN_ENCRYPTION_KEY.value(),
  };
}

const FALLBACK_QUERIES = [
  'subject:(receipt OR invoice OR subscription OR renewal OR "price change") newer_than:7d',
  'category:purchases newer_than:7d',
];

export async function syncUser(uid: string): Promise<{ processed: number }> {
  const gmail = await getGmailForUser(uid, oauthConfig());
  if (!gmail) return { processed: 0 };

  const userSnap = await db.collection(COL.users).doc(uid).get();
  const historyId = userSnap.data()?.gmail?.historyId as string | undefined;

  let messageIds: string[] = [];

  if (historyId) {
    try {
      let pageToken: string | undefined;
      do {
        const res = await gmail.users.history.list({
          userId: 'me',
          startHistoryId: historyId,
          historyTypes: ['messageAdded'],
          maxResults: 100,
          ...(pageToken ? { pageToken } : {}),
        });
        for (const h of res.data.history ?? []) {
          for (const added of h.messagesAdded ?? []) {
            if (added.message?.id) messageIds.push(added.message.id);
          }
        }
        pageToken = res.data.nextPageToken ?? undefined;
      } while (pageToken && messageIds.length < 300);
    } catch (err) {
      if (String(err).includes('404')) {
        // Cursor expired — narrow fallback search instead of full rescan.
        log.info('gmail history cursor expired; using fallback search', { uid });
        const lists = await Promise.all(FALLBACK_QUERIES.map((q) => listMessageIds(gmail, q, 50)));
        messageIds = dedupeMessageIds(lists);
      } else {
        throw err;
      }
    }
  } else {
    const lists = await Promise.all(FALLBACK_QUERIES.map((q) => listMessageIds(gmail, q, 50)));
    messageIds = dedupeMessageIds(lists);
  }

  // No new mail still refines: the fingerprint gate makes this free unless
  // the stored list changed (e.g. this deploy improved consolidation).
  const stats =
    messageIds.length > 0
      ? await processMessages(uid, gmail, messageIds)
      : {
          created: 0,
          updated: 0,
          skipped: 0,
          candidatesFound: 0,
          emailsExamined: 0,
          emailsExtracted: 0,
          alreadyProcessed: 0,
          capped: false,
          ...(await refineRelationships(uid)),
        };

  const profile = await gmail.users.getProfile({ userId: 'me' });
  await db
    .collection(COL.users)
    .doc(uid)
    .set(
      {
        gmail: {
          lastSyncAt: now(),
          ...(profile.data.historyId ? { historyId: String(profile.data.historyId) } : {}),
        },
        updatedAt: now(),
      },
      { merge: true },
    );

  return { processed: messageIds.length, ...stats };
}

/** Daily incremental sync across all connected users. */
export const gmailDailySync = onSchedule(
  {
    schedule: 'every day 06:00',
    region: REGION,
    secrets: [GEMINI_API_KEY, GOOGLE_OAUTH_CLIENT_SECRET, TOKEN_ENCRYPTION_KEY],
    timeoutSeconds: 540,
    memory: '512MiB',
  },
  async () => {
    const users = await db.collection(COL.users).where('gmail.connected', '==', true).get();
    log.info('gmail daily sync starting', { users: users.size });
    for (const doc of users.docs) {
      try {
        await syncUser(doc.id);
      } catch (err) {
        log.error('gmail sync failed for user', { uid: doc.id, err: String(err) });
      }
    }
  },
);

/** Manual sync from the app (pull-to-refresh on Services). */
export const gmailSyncNow = onCall(
  {
    region: REGION,
    secrets: [GEMINI_API_KEY, GOOGLE_OAUTH_CLIENT_SECRET, TOKEN_ENCRYPTION_KEY],
    timeoutSeconds: 300,
  },
  async (request) => {
    const auth = request.auth;
    if (!auth) throw new HttpsError('unauthenticated', 'Sign in first.');
    const user = await db.collection(COL.users).doc(auth.uid).get();
    if (user.data()?.gmail?.connected !== true) {
      throw new HttpsError('failed-precondition', 'Connect Gmail first.');
    }
    return syncUser(auth.uid);
  },
);
