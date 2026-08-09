import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { onMessagePublished } from 'firebase-functions/v2/pubsub';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import {
  ChangeEventSchema,
  SourceSchema,
  type ChangeEvent,
  type Source,
} from '@affects-you/shared';
import {
  CHANGE_EVENT_AUTO_CONFIRM_CONFIDENCE,
  GEMINI_API_KEY,
  GEMINI_RADAR_MODEL,
  REGION,
  SOURCE_FAILING_THRESHOLD,
} from '../config';
import { audit } from '../lib/audit';
import { COL, db, now, storage } from '../lib/firestore';
import { deterministicId, sha256 } from '../lib/ids';
import { claimJob, completeJob, enqueueJob, failJob, TOPICS } from '../lib/jobs';
import { log } from '../lib/logger';
import { analyzeChange } from './analyze';
import { evaluateSnapshot } from './evaluate';
import { fetchSourcePage } from './fetcher';
import { extractReadableText } from './normalize';

/** Snapshot text lives in Cloud Storage, not Firestore. */
export function snapshotStoragePath(sourceId: string, hash: string): string {
  return `snapshots/${sourceId}/${hash}.txt`;
}

async function saveSnapshotText(sourceId: string, hash: string, text: string): Promise<string> {
  const path = snapshotStoragePath(sourceId, hash);
  await storage.bucket().file(path).save(text, {
    contentType: 'text/plain; charset=utf-8',
    resumable: false,
  });
  return path;
}

async function loadSnapshotText(path: string): Promise<string | undefined> {
  try {
    const [buf] = await storage.bucket().file(path).download();
    return buf.toString('utf8');
  } catch (err) {
    log.warn('snapshot text missing from storage', { path, err: String(err) });
    return undefined;
  }
}

/** Hourly scheduler: enqueue fetch jobs for every due, active source. */
export const radarScheduler = onSchedule(
  { schedule: 'every 1 hours', region: REGION },
  async () => {
    const due = await db
      .collection(COL.sources)
      .where('status', '==', 'active')
      .where('nextFetchAt', '<=', now())
      .limit(200)
      .get();

    log.info('radar scheduler tick', { due: due.size });
    const hourBucket = String(Math.floor(now() / 3_600_000));
    for (const doc of due.docs) {
      await enqueueJob(TOPICS.sourceFetch, { sourceId: doc.id }, [doc.id, hourBucket]);
    }
  },
);

/** Admin: scan one source immediately. */
export const scanSourceNow = onCall({ region: REGION }, async (request) => {
  if (request.auth?.token?.admin !== true) {
    throw new HttpsError('permission-denied', 'Admin only.');
  }
  const sourceId = request.data?.sourceId as string | undefined;
  if (!sourceId) throw new HttpsError('invalid-argument', 'sourceId required.');
  const jobId = await enqueueJob(TOPICS.sourceFetch, { sourceId }, [
    sourceId,
    'manual',
    String(now()),
  ]);
  return { jobId };
});

/** Radar Worker: fetch one source and run the change-detection ladder. */
export const onSourceFetch = onMessagePublished(
  {
    topic: TOPICS.sourceFetch,
    region: REGION,
    secrets: [GEMINI_API_KEY],
    timeoutSeconds: 300,
    memory: '512MiB',
    retry: false,
  },
  async (event) => {
    const { jobId, sourceId } = event.data.message.json as { jobId: string; sourceId: string };
    if (!jobId || !sourceId) return;
    if (!(await claimJob(jobId))) {
      log.info('source fetch duplicate delivery — skipped', { jobId });
      return;
    }

    try {
      await processSource(sourceId);
      await completeJob(jobId);
    } catch (err) {
      const verdict = await failJob(jobId, err);
      if (verdict === 'retryable') throw err;
    }
  },
);

export async function processSource(sourceId: string): Promise<void> {
  const sourceSnap = await db.collection(COL.sources).doc(sourceId).get();
  if (!sourceSnap.exists) {
    log.warn('source vanished before fetch', { sourceId });
    return;
  }
  const parsed = SourceSchema.safeParse({ ...sourceSnap.data(), id: sourceId });
  if (!parsed.success) {
    log.error('source doc failed validation', { sourceId });
    return;
  }
  const source = parsed.data;
  if (source.status === 'paused') return;

  const t = now();
  const intervalMs = source.fetchIntervalHours * 3_600_000;

  const outcome = await fetchSourcePage(source.url);

  if (!outcome.ok || !outcome.html) {
    // A fetch failure is an OPERATIONAL event, never a content change.
    const failureCount = source.failureCount + 1;
    const backoffMs = Math.min(2 ** failureCount * 3_600_000, 24 * 3_600_000);
    await sourceSnap.ref.update({
      lastFetchAt: t,
      failureCount,
      lastError: outcome.error ?? `HTTP ${outcome.status}`,
      nextFetchAt: t + backoffMs,
      ...(failureCount >= SOURCE_FAILING_THRESHOLD ? { status: 'failing' } : {}),
      updatedAt: t,
    });
    log.warn('source fetch failed', { sourceId, failureCount, error: outcome.error });
    return;
  }

  const newText = extractReadableText(outcome.html, source.contentSelector);
  const newHash = sha256(newText);

  const prevText = source.lastHash
    ? await loadSnapshotText(snapshotStoragePath(sourceId, source.lastHash))
    : undefined;

  const evaluation = evaluateSnapshot({
    ...(source.lastHash ? { prevHash: source.lastHash } : {}),
    ...(prevText !== undefined ? { prevText } : {}),
    newHash,
    newText,
  });

  // Success bookkeeping shared by every branch.
  const successPatch = {
    lastFetchAt: t,
    lastSuccessAt: t,
    failureCount: 0,
    lastError: '',
    nextFetchAt: t + intervalMs,
    updatedAt: t,
    ...(source.status === 'failing' ? { status: 'active' } : {}),
  };

  if (evaluation.kind === 'unchanged') {
    await sourceSnap.ref.update(successPatch);
    return;
  }

  // Content is new (baseline/cosmetic/analyze): persist the snapshot.
  const storagePath = await saveSnapshotText(sourceId, newHash, newText);
  const snapshotId = newHash.slice(0, 32);
  await db.collection(COL.snapshots(sourceId)).doc(snapshotId).set({
    id: snapshotId,
    sourceId,
    fetchedAt: t,
    contentHash: newHash,
    storagePath,
    httpStatus: outcome.status,
    contentLength: newText.length,
  });

  const pointerPatch = {
    ...successPatch,
    lastHash: newHash,
    lastSnapshotId: snapshotId,
  };

  if (evaluation.kind === 'baseline' || evaluation.kind === 'cosmetic') {
    await sourceSnap.ref.update(pointerPatch);
    if (evaluation.kind === 'cosmetic') {
      log.info('cosmetic change ignored', {
        sourceId,
        added: evaluation.diff.addedLines,
        removed: evaluation.diff.removedLines,
      });
    }
    return;
  }

  // Real change: analyze ONLY the diff excerpt with Gemini.
  const org = await db.collection(COL.organizations).doc(source.orgId).get();
  const orgName = (org.data()?.name as string | undefined) ?? source.orgId;
  let productName: string | undefined;
  if (source.productId) {
    const product = await db.collection(COL.products(source.orgId)).doc(source.productId).get();
    productName = product.data()?.name as string | undefined;
  }

  const analysis = await analyzeChange({
    apiKey: GEMINI_API_KEY.value(),
    model: GEMINI_RADAR_MODEL.value(),
    orgName,
    ...(productName ? { productName } : {}),
    sourceKind: source.kind,
    sourceLabel: source.label,
    url: source.url,
    diffExcerpt: evaluation.diff.excerpt,
  });

  if (!analysis) {
    // Model failed or returned invalid output. Surface to admins as an
    // unclassified pending event; DO NOT advance lastHash so the next cycle
    // retries the analysis.
    await createChangeEvent({
      source,
      orgName,
      newSnapshotId: snapshotId,
      prevSnapshotId: source.lastSnapshotId,
      diffExcerpt: evaluation.diff.excerpt,
      analysis: undefined,
    });
    await sourceSnap.ref.update({ ...successPatch, updatedAt: t });
    return;
  }

  if (!analysis.isMaterial) {
    log.info('change judged not material', { sourceId, confidence: analysis.confidence });
    await sourceSnap.ref.update(pointerPatch);
    return;
  }

  await createChangeEvent({
    source,
    orgName,
    newSnapshotId: snapshotId,
    prevSnapshotId: source.lastSnapshotId,
    diffExcerpt: evaluation.diff.excerpt,
    analysis,
  });

  await sourceSnap.ref.update({ ...pointerPatch, lastChangeAt: t });
}

async function createChangeEvent(args: {
  source: Source;
  orgName: string;
  newSnapshotId: string;
  prevSnapshotId?: string;
  diffExcerpt: string;
  analysis:
    | {
        eventTypes: string[];
        summary: string;
        affectedPlans: string[];
        oldState: string;
        newState: string;
        oldPrices: unknown[];
        newPrices: unknown[];
        effectiveDate?: string | null;
        geography: string[];
        conditions: string;
        confidence: number;
      }
    | undefined;
}): Promise<void> {
  const { source, analysis } = args;
  const t = now();
  const eventId = deterministicId(
    'ce',
    source.id,
    args.prevSnapshotId ?? 'none',
    args.newSnapshotId,
  );

  const confirmed =
    analysis !== undefined && analysis.confidence >= CHANGE_EVENT_AUTO_CONFIRM_CONFIDENCE;

  const event: ChangeEvent = ChangeEventSchema.parse({
    id: eventId,
    sourceId: source.id,
    orgId: source.orgId,
    ...(source.productId ? { productId: source.productId } : {}),
    detectedAt: t,
    eventTypes:
      analysis && analysis.eventTypes.length > 0 ? analysis.eventTypes : ['SERVICE_CHANGE'],
    summary:
      analysis?.summary ?? 'Unclassified change — model output was invalid. Needs admin review.',
    details: {
      affectedPlans: analysis?.affectedPlans ?? [],
      oldState: analysis?.oldState ?? '',
      newState: analysis?.newState ?? '',
      oldPrices: (analysis?.oldPrices ?? []).map(cleanPrice),
      newPrices: (analysis?.newPrices ?? []).map(cleanPrice),
      ...(analysis?.effectiveDate ? { effectiveDate: analysis.effectiveDate } : {}),
      geography: analysis?.geography ?? [],
      conditions: analysis?.conditions ?? '',
    },
    confidence: analysis?.confidence ?? 0,
    status: confirmed ? 'confirmed' : 'pending_review',
    ...(args.prevSnapshotId ? { prevSnapshotId: args.prevSnapshotId } : {}),
    newSnapshotId: args.newSnapshotId,
    diffExcerpt: args.diffExcerpt.slice(0, 8000),
    model: GEMINI_RADAR_MODEL.value(),
    createdAt: t,
    updatedAt: t,
  });

  const created = await db
    .collection(COL.changeEvents)
    .doc(eventId)
    .create(event)
    .then(() => true)
    .catch((err: { code?: number }) => {
      if (err.code === 6) return false; // ALREADY_EXISTS — idempotent retry
      throw err;
    });

  if (!created) return;

  await audit('change_event.created', {
    changeEventId: eventId,
    sourceId: source.id,
    orgId: source.orgId,
    status: event.status,
    eventTypes: event.eventTypes,
  });
  log.info('change event created', { eventId, status: event.status, summary: event.summary });

  if (event.status === 'confirmed') {
    await enqueueJob(TOPICS.impactMatch, { changeEventId: eventId }, [eventId]);
  }
}

function cleanPrice(raw: unknown): {
  plan: string;
  price?: number;
  currency?: string;
  billingPeriod?: 'weekly' | 'monthly' | 'quarterly' | 'yearly' | 'one_time';
} {
  const p = raw as {
    plan?: string;
    price?: number | null;
    currency?: string | null;
    billingPeriod?: 'weekly' | 'monthly' | 'quarterly' | 'yearly' | 'one_time' | null;
  };
  return {
    plan: p.plan ?? '',
    ...(typeof p.price === 'number' ? { price: p.price } : {}),
    ...(p.currency ? { currency: p.currency } : {}),
    ...(p.billingPeriod ? { billingPeriod: p.billingPeriod } : {}),
  };
}
