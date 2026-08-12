import { PubSub } from '@google-cloud/pubsub';
import { COL, db, now } from './firestore';
import { deterministicId } from './ids';
import { log } from './logger';

/**
 * The job ledger: every Pub/Sub message is paired with a jobs/{jobId} doc so
 * work is claimable exactly once, failures are retried with backoff by the
 * jobRetrier schedule, and nothing is ever lost to an unacked message.
 * Consumers run with retry:false — THIS ledger is the reliability story.
 */

export const TOPICS = {
  /** Gmail service-detection scan for one user. */
  gmailScan: 'gmail-scan',
  /** Check one tracked policy against its provider for a new version. */
  policyCheck: 'policy-check',
  /** Fan one published policy change out to every watcher. */
  policyNotify: 'policy-notify',
} as const;
export type TopicName = (typeof TOPICS)[keyof typeof TOPICS];

export const MAX_JOB_ATTEMPTS = 5;

export interface JobDoc {
  id: string;
  topic: TopicName;
  payload: Record<string, unknown>;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'dead';
  attempts: number;
  /** Failed jobs are retried by the scheduler once now() >= runAfter. */
  runAfter: number;
  lastError: string;
  createdAt: number;
  updatedAt: number;
}

let pubsubClient: PubSub | undefined;
function pubsub(): PubSub {
  pubsubClient ??= new PubSub();
  return pubsubClient;
}

async function publish(topic: string, json: Record<string, unknown>): Promise<void> {
  try {
    await pubsub().topic(topic).publishMessage({ json });
  } catch (err) {
    // First publish to a topic in a fresh project/emulator: create and retry.
    if (String(err).includes('NOT_FOUND')) {
      await pubsub().createTopic(topic);
      await pubsub().topic(topic).publishMessage({ json });
      return;
    }
    throw err;
  }
}

/**
 * Create the job doc (idempotent via deterministic id over dedupeKeyParts)
 * and publish {jobId, ...payload}. When an identical job already exists the
 * doc is reused as-is — attempts and state survive, which is what lets the
 * retry ladder converge — and the publish is skipped. Returns the jobId
 * either way. Time-bucketing dedupe keys is the caller's responsibility.
 */
export async function enqueueJob(
  topic: TopicName,
  payload: Record<string, unknown>,
  dedupeKeyParts: string[],
): Promise<string> {
  const jobId = deterministicId('job', topic, ...dedupeKeyParts);
  const t = now();
  const doc: JobDoc = {
    id: jobId,
    topic,
    payload,
    status: 'queued',
    attempts: 0,
    runAfter: 0,
    lastError: '',
    createdAt: t,
    updatedAt: t,
  };

  const created = await db
    .collection(COL.jobs)
    .doc(jobId)
    .create(doc)
    .then(() => true)
    .catch((err: { code?: number }) => {
      if (err.code === 6) return false; // ALREADY_EXISTS — dedupe hit
      throw err;
    });

  if (created) {
    await publish(topic, { jobId, ...payload });
  }
  return jobId;
}

/**
 * Transactionally claim a job for execution: queued/failed -> running with
 * attempts+1. Returns false for duplicate deliveries (already running,
 * completed, dead) and for unknown job ids, so workers bail silently.
 */
export async function claimJob(jobId: string): Promise<boolean> {
  const ref = db.collection(COL.jobs).doc(jobId);
  return db.runTransaction(async (txn) => {
    const snap = await txn.get(ref);
    if (!snap.exists) return false;
    const job = snap.data() as JobDoc;
    if (job.status !== 'queued' && job.status !== 'failed') return false;
    txn.update(ref, { status: 'running', attempts: (job.attempts ?? 0) + 1, updatedAt: now() });
    return true;
  });
}

export async function completeJob(jobId: string): Promise<void> {
  await db
    .collection(COL.jobs)
    .doc(jobId)
    .update({ status: 'completed', lastError: '', updatedAt: now() });
}

/**
 * Record a failure. Below the attempt cap the job goes to 'failed' with an
 * exponential runAfter (the 30-minute jobRetrier republishes it once due);
 * at the cap it goes to 'dead' for admin attention. Returns the verdict so
 * workers can rethrow retryable errors for log visibility.
 */
export async function failJob(jobId: string, err: unknown): Promise<'retryable' | 'dead'> {
  const ref = db.collection(COL.jobs).doc(jobId);
  const t = now();
  const message = (err instanceof Error ? err.message : String(err)).slice(0, 500);

  const verdict = await db.runTransaction(async (txn) => {
    const snap = await txn.get(ref);
    const attempts = snap.exists ? ((snap.data() as JobDoc).attempts ?? 1) : 1;
    if (attempts >= MAX_JOB_ATTEMPTS) {
      txn.set(ref, { status: 'dead', lastError: message, updatedAt: t }, { merge: true });
      return 'dead' as const;
    }
    // 2, 4, 8, 16 minutes — the 30-minute retrier picks it up when due.
    const backoffMs = Math.min(2 ** attempts * 60_000, 30 * 60_000);
    txn.set(
      ref,
      { status: 'failed', lastError: message, runAfter: t + backoffMs, updatedAt: t },
      { merge: true },
    );
    return 'retryable' as const;
  });

  log.warn('job failed', { jobId, verdict, error: message.slice(0, 200) });
  return verdict;
}
