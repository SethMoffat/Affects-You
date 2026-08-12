import { onMessagePublished } from 'firebase-functions/v2/pubsub';
import {
  DeliverySchema,
  PolicyChangeSchema,
  UserSchema,
  WatchSchema,
  type Delivery,
  type PolicyChange,
} from '@affects-you/shared';
import { ALERT_EMAIL_FROM, APP_PUBLIC_URL, REGION, RESEND_API_KEY } from '../config';
import { audit } from '../lib/audit';
import { COL, COLLECTION_GROUPS, db, now } from '../lib/firestore';
import { claimJob, completeJob, failJob, TOPICS } from '../lib/jobs';
import { log } from '../lib/logger';
import { sendChangeEmail } from './email';
import { sendPush } from './push';

/**
 * Fan one published policy change out to every user watching that service.
 * Delivery docs are the idempotency record: one per (user, change), created
 * after the sends with the real channel outcomes. The narrow crash window
 * between a send and the doc write means a retry can rarely double-send —
 * chosen deliberately over the opposite failure (a user silently never told).
 */
export const onPolicyNotify = onMessagePublished(
  {
    topic: TOPICS.policyNotify,
    region: REGION,
    secrets: [RESEND_API_KEY],
    timeoutSeconds: 300,
    memory: '512MiB',
    retry: false,
  },
  async (event) => {
    const { jobId, changeId } = event.data.message.json as { jobId: string; changeId: string };
    if (!jobId || !changeId) return;
    if (!(await claimJob(jobId))) {
      log.info('policy notify duplicate delivery — skipped', { jobId });
      return;
    }
    try {
      await processPolicyNotify(changeId);
      await completeJob(jobId);
    } catch (err) {
      const verdict = await failJob(jobId, err);
      if (verdict === 'retryable') throw err;
    }
  },
);

/** Notification copy: "Spotify changed its Privacy Policy — …". */
export function composeNotification(change: PolicyChange): { title: string; body: string } {
  return {
    title: `${change.serviceName} changed its ${change.policyKind}`,
    body: change.whatChanged,
  };
}

export async function processPolicyNotify(changeId: string): Promise<void> {
  const changeSnap = await db.collection(COL.policyChanges).doc(changeId).get();
  if (!changeSnap.exists) {
    log.warn('policy change vanished before notify', { changeId });
    return;
  }
  const parsed = PolicyChangeSchema.safeParse({ ...changeSnap.data(), id: changeId });
  if (!parsed.success) {
    log.error('policy change failed validation', { changeId });
    return;
  }
  const change = parsed.data;
  if (change.status !== 'published') {
    log.info('change not published — no notifications', { changeId, status: change.status });
    return;
  }

  const watchers = await db
    .collectionGroup(COLLECTION_GROUPS.watches)
    .where('serviceId', '==', change.serviceId)
    .get();

  let notified = 0;
  let skipped = 0;
  let transportFailures = 0;
  for (const watchDoc of watchers.docs) {
    const watch = WatchSchema.safeParse(watchDoc.data());
    if (!watch.success) continue;
    const outcome = await notifyWatcher(change, watch.data.userId);
    if (outcome === 'notified') notified += 1;
    else if (outcome === 'transport-failed') transportFailures += 1;
    else skipped += 1;
  }

  if (transportFailures > 0) {
    // Users whose every channel failed have no delivery doc yet; throwing
    // routes through failJob so the ledger retries them (already-delivered
    // users are skipped by their delivery docs).
    throw new Error(
      `notify fan-out incomplete: ${transportFailures} watcher(s) hit transport failures`,
    );
  }

  await changeSnap.ref.update({ notifiedAt: now(), updatedAt: now() });
  await audit('policy_change.notified', {
    changeId,
    serviceId: change.serviceId,
    watchers: watchers.size,
    notified,
    skipped,
  });
  log.info('policy change fan-out complete', { changeId, watchers: watchers.size, notified });
}

async function notifyWatcher(
  change: PolicyChange,
  userId: string,
): Promise<'notified' | 'skipped' | 'transport-failed'> {
  const deliveryRef = db.collection(COL.deliveries(userId)).doc(change.id);

  // Retry fast-path: this user was already handled for this change.
  if ((await deliveryRef.get()).exists) return 'skipped';

  const userSnap = await db.collection(COL.users).doc(userId).get();
  if (!userSnap.exists) return 'skipped';
  const user = UserSchema.safeParse({ ...userSnap.data(), uid: userId });
  if (!user.success) {
    log.warn('user doc failed validation during notify', { userId });
    return 'skipped';
  }
  const prefs = user.data.notifications;
  const { title, body } = composeNotification(change);

  let push: Delivery['channels']['push'] = 'skipped';
  if (prefs.push && user.data.pushTokens.length > 0) {
    push = await sendPush({
      uid: userId,
      tokens: user.data.pushTokens,
      title,
      body,
      changeId: change.id,
    });
  }

  let email: Delivery['channels']['email'] = 'skipped';
  if (prefs.email && user.data.email) {
    email = await sendChangeEmail({
      apiKey: RESEND_API_KEY.value(),
      from: ALERT_EMAIL_FROM.value(),
      to: user.data.email,
      appUrl: APP_PUBLIC_URL.value(),
      change,
    });
  }

  // Every attempted channel failed (transient transport trouble): record no
  // delivery doc so a job-ledger retry re-attempts this user, instead of
  // freezing 'failed' as a permanent outcome. Partial success is final.
  const attempted = [push, email].filter((c) => c !== 'skipped');
  if (attempted.length > 0 && attempted.every((c) => c === 'failed')) {
    return 'transport-failed';
  }

  const t = now();
  const delivery = DeliverySchema.parse({
    changeId: change.id,
    userId,
    serviceId: change.serviceId,
    channels: { push, email },
    read: false,
    createdAt: t,
    updatedAt: t,
  });
  await deliveryRef.create(delivery).catch((err: { code?: number }) => {
    if (err.code !== 6) throw err; // ALREADY_EXISTS — concurrent retry won
  });

  return push === 'sent' || email === 'sent' ? 'notified' : 'skipped';
}
