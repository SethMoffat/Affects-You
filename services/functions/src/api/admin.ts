import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { PubSub } from '@google-cloud/pubsub';
import { REGION } from '../config';
import { audit } from '../lib/audit';
import { COL, db, now } from '../lib/firestore';
import { enqueueJob, MAX_JOB_ATTEMPTS, TOPICS, type JobDoc, type TopicName } from '../lib/jobs';
import { log } from '../lib/logger';

function requireAdmin(request: CallableRequest): string {
  if (request.auth?.token?.admin !== true) {
    throw new HttpsError('permission-denied', 'Admin only.');
  }
  return request.auth.uid;
}

/**
 * Approve or reject a pending ChangeEvent. Approval releases it into the
 * Impact pipeline; rejection ends it. This is the human gate for uncertain
 * or unclassifiable detections.
 */
export const reviewChangeEvent = onCall({ region: REGION }, async (request) => {
  const adminUid = requireAdmin(request);
  const { changeEventId, decision } = request.data as {
    changeEventId?: string;
    decision?: 'approve' | 'reject';
  };
  if (!changeEventId || (decision !== 'approve' && decision !== 'reject')) {
    throw new HttpsError('invalid-argument', 'changeEventId and decision required.');
  }

  const ref = db.collection(COL.changeEvents).doc(changeEventId);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'Change event not found.');
  if (snap.data()?.status !== 'pending_review') {
    throw new HttpsError('failed-precondition', 'Change event is not pending review.');
  }

  await ref.update({
    status: decision === 'approve' ? 'confirmed' : 'rejected',
    updatedAt: now(),
  });
  await audit('change_event.reviewed', { actor: adminUid, changeEventId, decision });

  if (decision === 'approve') {
    await enqueueJob(TOPICS.impactMatch, { changeEventId }, [changeEventId, 'admin-approved']);
  }
  return { status: decision === 'approve' ? 'confirmed' : 'rejected' };
});

/** Aggregate system metrics for the admin dashboard (count() aggregations). */
export const adminStats = onCall({ region: REGION }, async (request) => {
  requireAdmin(request);

  const [
    activeSources,
    failingSources,
    pendingEvents,
    confirmedEvents,
    deadJobs,
    failedJobs,
    users,
  ] = await Promise.all([
    db.collection(COL.sources).where('status', '==', 'active').count().get(),
    db.collection(COL.sources).where('status', '==', 'failing').count().get(),
    db.collection(COL.changeEvents).where('status', '==', 'pending_review').count().get(),
    db.collection(COL.changeEvents).where('status', '==', 'confirmed').count().get(),
    db.collection(COL.jobs).where('status', '==', 'dead').count().get(),
    db.collection(COL.jobs).where('status', '==', 'failed').count().get(),
    db.collection(COL.users).count().get(),
  ]);

  return {
    sources: { active: activeSources.data().count, failing: failingSources.data().count },
    changeEvents: {
      pendingReview: pendingEvents.data().count,
      confirmed: confirmedEvents.data().count,
    },
    jobs: { dead: deadJobs.data().count, failed: failedJobs.data().count },
    users: users.data().count,
  };
});

/** Recent user feedback on impacts — accuracy signal for the registry. */
export const adminRecentFeedback = onCall({ region: REGION }, async (request) => {
  requireAdmin(request);
  const snap = await db.collectionGroup('impacts').orderBy('feedbackAt', 'desc').limit(50).get();
  return {
    items: snap.docs.map((d) => {
      const data = d.data();
      return {
        impactId: d.id,
        userId: data.userId,
        orgName: data.orgName,
        productName: data.productName,
        planName: data.planName,
        feedback: data.feedback,
        feedbackAt: data.feedbackAt,
        changeEventId: data.changeEventId,
        matchMethod: data.matchMethod,
        confidence: data.confidence,
      };
    }),
  };
});

/**
 * A job untouched for this long in 'running' or 'queued' has lost its worker
 * (crash/OOM/timeout — functions cap at 9 minutes) or its Pub/Sub message
 * (crash between the job txn and the publish). It must be rescued or it
 * stays stuck forever: claimJob refuses 'running' duplicates by design.
 */
const STALE_JOB_MS = 45 * 60_000;

/** Retry failed jobs past backoff, and rescue stale running/queued jobs. */
export const jobRetrier = onSchedule({ schedule: 'every 30 minutes', region: REGION }, async () => {
  const pubsub = new PubSub();
  let retried = 0;
  let rescued = 0;

  const due = await db
    .collection(COL.jobs)
    .where('status', '==', 'failed')
    .where('runAfter', '<=', now())
    .limit(50)
    .get();
  for (const doc of due.docs) {
    const job = doc.data() as JobDoc;
    if (!job.topic || job.topic === ('unknown' as TopicName)) continue;
    await doc.ref.update({ status: 'queued', updatedAt: now() });
    await pubsub.topic(job.topic).publishMessage({ json: { jobId: job.id, ...job.payload } });
    retried += 1;
  }

  for (const status of ['running', 'queued'] as const) {
    const stale = await db
      .collection(COL.jobs)
      .where('status', '==', status)
      .where('updatedAt', '<=', now() - STALE_JOB_MS)
      .limit(50)
      .get();
    for (const doc of stale.docs) {
      const job = doc.data() as JobDoc;
      if (!job.topic || job.topic === ('unknown' as TopicName)) {
        await doc.ref.update({ status: 'dead', lastError: 'stale job with unknown topic', updatedAt: now() });
        continue;
      }
      if ((job.attempts ?? 0) >= MAX_JOB_ATTEMPTS) {
        await doc.ref.update({ status: 'dead', lastError: 'worker died repeatedly (stale)', updatedAt: now() });
        continue;
      }
      await doc.ref.update({ status: 'queued', updatedAt: now() });
      await pubsub.topic(job.topic).publishMessage({ json: { jobId: job.id, ...job.payload } });
      rescued += 1;
    }
  }
  log.info('job retrier pass', { retried, rescued });
});
