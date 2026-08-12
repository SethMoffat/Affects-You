import { onSchedule } from 'firebase-functions/v2/scheduler';
import { PubSub } from '@google-cloud/pubsub';
import { REGION } from '../config';
import { COL, db, now } from '../lib/firestore';
import { MAX_JOB_ATTEMPTS, type JobDoc } from '../lib/jobs';
import { log } from '../lib/logger';

/**
 * A job untouched for this long in 'running' or 'queued' has lost its worker
 * (crash/OOM/timeout) or its Pub/Sub message (crash between the job txn and
 * the publish). It must be rescued or it stays stuck forever: claimJob
 * refuses 'running' duplicates by design.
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
    if (!job.topic) continue;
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
      if (!job.topic) {
        await doc.ref.update({
          status: 'dead',
          lastError: 'stale job with unknown topic',
          updatedAt: now(),
        });
        continue;
      }
      if ((job.attempts ?? 0) >= MAX_JOB_ATTEMPTS) {
        await doc.ref.update({
          status: 'dead',
          lastError: 'worker died repeatedly (stale)',
          updatedAt: now(),
        });
        continue;
      }
      await doc.ref.update({ status: 'queued', updatedAt: now() });
      await pubsub.topic(job.topic).publishMessage({ json: { jobId: job.id, ...job.payload } });
      rescued += 1;
    }
  }
  log.info('job retrier pass', { retried, rescued });
});
