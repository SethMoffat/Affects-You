import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { onMessagePublished } from 'firebase-functions/v2/pubsub';
import { ServiceSchema } from '@affects-you/shared';
import {
  GMAIL_OAUTH_REDIRECT_URI,
  GOOGLE_OAUTH_CLIENT_ID,
  GOOGLE_OAUTH_CLIENT_SECRET,
  REGION,
  TOKEN_ENCRYPTION_KEY,
} from '../config';
import { audit } from '../lib/audit';
import { COL, db, now } from '../lib/firestore';
import { claimJob, completeJob, enqueueJob, failJob, TOPICS } from '../lib/jobs';
import { log } from '../lib/logger';
import { detectServices, type CatalogEntryForDetection } from './detection';
import { getGmailForUser, getMessageMeta, listMessageIds, type gmail_v1 } from './gmail-client';
import { GMAIL_SEARCH_QUERIES, type MessageMeta } from './queries';

/**
 * Gmail service detection. Deliberately METADATA-ONLY: we list candidate
 * billing/subscription messages with targeted searches, fetch only From +
 * Subject headers, and match senders against the supported-services catalog.
 * Bodies are never fetched; nothing about the mailbox is stored beyond the
 * ranked DetectedService list on the user doc.
 */

const IDS_PER_QUERY = 100;
const META_FETCH_CAP = 400;
const META_CONCURRENCY = 8;

async function loadCatalog(): Promise<CatalogEntryForDetection[]> {
  const snap = await db.collection(COL.services).where('status', '==', 'active').get();
  const entries: CatalogEntryForDetection[] = [];
  for (const doc of snap.docs) {
    const parsed = ServiceSchema.safeParse({ ...doc.data(), id: doc.id });
    if (parsed.success) {
      entries.push({
        id: parsed.data.id,
        name: parsed.data.name,
        domains: parsed.data.domains,
        aliases: parsed.data.aliases,
      });
    }
  }
  return entries;
}

async function collectMetas(gmail: gmail_v1.Gmail): Promise<MessageMeta[]> {
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const query of GMAIL_SEARCH_QUERIES) {
    const queryIds = await listMessageIds(gmail, query, IDS_PER_QUERY);
    for (const id of queryIds) {
      if (!seen.has(id)) {
        seen.add(id);
        ids.push(id);
      }
    }
  }

  const toFetch = ids.slice(0, META_FETCH_CAP);
  const metas: MessageMeta[] = [];
  for (let i = 0; i < toFetch.length; i += META_CONCURRENCY) {
    const chunk = toFetch.slice(i, i + META_CONCURRENCY);
    const fetched = await Promise.all(chunk.map((id) => getMessageMeta(gmail, id)));
    for (const meta of fetched) {
      if (meta) metas.push(meta);
    }
  }
  return metas;
}

export async function runDetectionScan(uid: string): Promise<void> {
  const t = now();
  const oauthConfig = {
    clientId: GOOGLE_OAUTH_CLIENT_ID.value(),
    clientSecret: GOOGLE_OAUTH_CLIENT_SECRET.value(),
    redirectUri: GMAIL_OAUTH_REDIRECT_URI.value(),
    tokenKey: TOKEN_ENCRYPTION_KEY.value(),
  };

  // A scan job racing account deletion must not resurrect the user doc via
  // merge writes — if the doc is gone, the user is gone.
  const userRef = db.collection(COL.users).doc(uid);
  if (!(await userRef.get()).exists) {
    log.info('scan skipped — user no longer exists', { uid });
    return;
  }

  const gmail = await getGmailForUser(uid, oauthConfig);
  if (!gmail) {
    await userRef.set(
      {
        gmail: {
          connected: false,
          scanStatus: 'error',
          scanError: 'Gmail is not connected. Connect it and try again.',
        },
        updatedAt: now(),
      },
      { merge: true },
    );
    return;
  }

  const [catalog, metas, profile] = await Promise.all([
    loadCatalog(),
    collectMetas(gmail),
    gmail.users.getProfile({ userId: 'me' }).catch(() => undefined),
  ]);

  const detected = detectServices(metas, catalog, t);
  const emailAddress = profile?.data.emailAddress ?? undefined;

  if (!(await userRef.get()).exists) {
    log.info('scan result discarded — user deleted mid-scan', { uid });
    return;
  }
  await userRef.set(
    {
      gmail: {
        connected: true,
        scanStatus: 'done',
        lastScanAt: now(),
        scanError: '',
        detected,
        ...(emailAddress ? { emailAddress } : {}),
      },
      updatedAt: now(),
    },
    { merge: true },
  );

  await audit('gmail.scan.completed', {
    userId: uid,
    messagesConsidered: metas.length,
    detected: detected.length,
  });
  log.info('gmail detection scan complete', {
    uid,
    messages: metas.length,
    detected: detected.length,
  });
}

/** Detection worker — consumes gmailScan jobs enqueued by OAuth or the app. */
export const onGmailScan = onMessagePublished(
  {
    topic: TOPICS.gmailScan,
    region: REGION,
    secrets: [GOOGLE_OAUTH_CLIENT_SECRET, TOKEN_ENCRYPTION_KEY],
    timeoutSeconds: 300,
    memory: '512MiB',
    retry: false,
  },
  async (event) => {
    const { jobId, uid } = event.data.message.json as { jobId: string; uid: string };
    if (!jobId || !uid) {
      log.error('gmail scan message missing jobId/uid');
      return;
    }
    if (!(await claimJob(jobId))) {
      log.info('gmail scan duplicate delivery — skipped', { jobId });
      return;
    }
    try {
      await runDetectionScan(uid);
      await completeJob(jobId);
    } catch (err) {
      await db
        .collection(COL.users)
        .doc(uid)
        .set(
          {
            gmail: { scanStatus: 'error', scanError: 'The scan hit a snag. Try again in a bit.' },
            updatedAt: now(),
          },
          { merge: true },
        )
        .catch(() => undefined);
      const verdict = await failJob(jobId, err);
      if (verdict === 'retryable') throw err;
    }
  },
);

/** App-triggered rescan. Refuses only while a fresh scan is already running. */
export const startGmailScan = onCall({ region: REGION }, async (request) => {
  const auth = request.auth;
  if (!auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  const uid = auth.uid;

  const userSnap = await db.collection(COL.users).doc(uid).get();
  const gmailState = userSnap.data()?.gmail as
    { connected?: boolean; scanStatus?: string; scanStartedAt?: number } | undefined;
  if (!gmailState?.connected) {
    return { started: false, reason: 'Gmail is not connected.' };
  }
  if (
    gmailState.scanStatus === 'scanning' &&
    typeof gmailState.scanStartedAt === 'number' &&
    now() - gmailState.scanStartedAt < 30 * 60_000
  ) {
    return { started: false, reason: 'A scan is already running.' };
  }

  await db
    .collection(COL.users)
    .doc(uid)
    .set(
      { gmail: { scanStatus: 'scanning', scanStartedAt: now() }, updatedAt: now() },
      { merge: true },
    );
  await audit('gmail.scan.started', { userId: uid, actor: uid });
  const jobId = await enqueueJob(TOPICS.gmailScan, { uid, mode: 'manual' }, [
    uid,
    'scan',
    String(now()),
  ]);
  return { started: true, jobId };
});
