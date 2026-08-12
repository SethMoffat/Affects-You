import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { onMessagePublished } from 'firebase-functions/v2/pubsub';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import {
  POLICY_KIND_LABELS,
  PolicyChangeSchema,
  ServiceSchema,
  TrackedPolicySchema,
  type PolicyChange,
  type PolicyAnalysis,
  type Service,
  type TrackedPolicy,
} from '@affects-you/shared';
import {
  GEMINI_API_KEY,
  GEMINI_POLICY_MODEL,
  POLICY_CHECK_BATCH_LIMIT,
  POLICY_CHECK_INTERVAL_HOURS,
  POLICY_FAILING_THRESHOLD,
  REGION,
} from '../config';
import { audit } from '../lib/audit';
import { COL, COLLECTION_GROUPS, db, now, storage } from '../lib/firestore';
import { deterministicId } from '../lib/ids';
import { claimJob, completeJob, enqueueJob, failJob, TOPICS } from '../lib/jobs';
import { log } from '../lib/logger';
import { getProvider } from '../providers';
import { analyzePolicyChange } from './analyze';
import { diffPolicy, normalizePolicyText } from './diff';

/** Policy text lives in Cloud Storage, keyed by provider version id. */
export function policyStoragePath(serviceId: string, policyId: string, versionId: string): string {
  return `policy-text/${serviceId}/${policyId}/${versionId}.md`;
}

async function savePolicyText(path: string, text: string): Promise<void> {
  await storage.bucket().file(path).save(text, {
    contentType: 'text/markdown; charset=utf-8',
    resumable: false,
  });
}

/**
 * Load previously processed policy text. ONLY a genuinely missing object
 * returns undefined (-> baseline semantics); transient Storage failures are
 * rethrown so the job ledger retries with the version cursor unmoved — an
 * operational failure must never be absorbed as "no previous copy" or the
 * change it was hiding is skipped forever.
 */
async function loadPolicyText(path: string): Promise<string | undefined> {
  try {
    const [buf] = await storage.bucket().file(path).download();
    return buf.toString('utf8');
  } catch (err) {
    const code = (err as { code?: number }).code;
    if (code === 404 || String(err).includes('No such object')) {
      log.warn('policy text missing from storage', { path });
      return undefined;
    }
    throw err;
  }
}

/** Hourly scheduler: enqueue check jobs for every due, active tracked policy. */
export const policyScheduler = onSchedule(
  { schedule: 'every 1 hours', region: REGION },
  async () => {
    const due = await db
      .collectionGroup(COLLECTION_GROUPS.policies)
      .where('status', '==', 'active')
      .where('nextCheckAt', '<=', now())
      .limit(POLICY_CHECK_BATCH_LIMIT)
      .get();

    log.info('policy scheduler tick', { due: due.size });
    const hourBucket = String(Math.floor(now() / 3_600_000));
    for (const doc of due.docs) {
      const serviceId = doc.data().serviceId as string;
      await enqueueJob(TOPICS.policyCheck, { serviceId, policyId: doc.id }, [
        serviceId,
        doc.id,
        hourBucket,
      ]);
    }
  },
);

/** Ops escape hatch: check one policy immediately (admin claim only, no UI). */
export const checkPolicyNow = onCall({ region: REGION }, async (request) => {
  if (request.auth?.token?.admin !== true) {
    throw new HttpsError('permission-denied', 'Admin only.');
  }
  const { serviceId, policyId } = (request.data ?? {}) as {
    serviceId?: string;
    policyId?: string;
  };
  if (!serviceId || !policyId) {
    throw new HttpsError('invalid-argument', 'serviceId and policyId required.');
  }
  const jobId = await enqueueJob(TOPICS.policyCheck, { serviceId, policyId }, [
    serviceId,
    policyId,
    'manual',
    String(now()),
  ]);
  return { jobId };
});

/** Policy check worker: poll the provider and run the change ladder. */
export const onPolicyCheck = onMessagePublished(
  {
    topic: TOPICS.policyCheck,
    region: REGION,
    secrets: [GEMINI_API_KEY],
    timeoutSeconds: 300,
    memory: '512MiB',
    retry: false,
  },
  async (event) => {
    const { jobId, serviceId, policyId } = event.data.message.json as {
      jobId: string;
      serviceId: string;
      policyId: string;
    };
    if (!jobId || !serviceId || !policyId) return;
    if (!(await claimJob(jobId))) {
      log.info('policy check duplicate delivery — skipped', { jobId });
      return;
    }
    try {
      await processTrackedPolicy(serviceId, policyId);
      await completeJob(jobId);
    } catch (err) {
      const verdict = await failJob(jobId, err);
      if (verdict === 'retryable') throw err;
    }
  },
);

export async function processTrackedPolicy(serviceId: string, policyId: string): Promise<void> {
  const serviceSnap = await db.collection(COL.services).doc(serviceId).get();
  const policyRef = db.collection(COL.policies(serviceId)).doc(policyId);
  const policySnap = await policyRef.get();
  if (!serviceSnap.exists || !policySnap.exists) {
    log.warn('service or policy vanished before check', { serviceId, policyId });
    return;
  }
  const serviceParsed = ServiceSchema.safeParse({ ...serviceSnap.data(), id: serviceId });
  const policyParsed = TrackedPolicySchema.safeParse({ ...policySnap.data(), id: policyId });
  if (!serviceParsed.success || !policyParsed.success) {
    log.error('service/policy doc failed validation', { serviceId, policyId });
    return;
  }
  const service = serviceParsed.data;
  const policy = policyParsed.data;
  if (service.status === 'hidden') return;

  const t = now();
  const intervalMs = POLICY_CHECK_INTERVAL_HOURS * 3_600_000;
  const provider = getProvider(service.provider);

  let latest;
  try {
    latest = await provider.getLatestVersion(service.providerServiceId, policy.kind);
    if (!latest)
      throw new Error(`provider does not track ${service.providerServiceId}/${policy.kind}`);
  } catch (err) {
    // A provider failure is an OPERATIONAL event, never a content change.
    const failureCount = policy.failureCount + 1;
    const backoffMs = Math.min(2 ** failureCount * 3_600_000, 24 * 3_600_000);
    await policyRef.update({
      lastCheckedAt: t,
      failureCount,
      lastError: String(err).slice(0, 500),
      nextCheckAt: t + backoffMs,
      ...(failureCount >= POLICY_FAILING_THRESHOLD ? { status: 'failing' } : {}),
      updatedAt: t,
    });
    log.warn('policy check failed', { serviceId, policyId, failureCount, err: String(err) });
    return;
  }
  if (!latest) return; // unreachable (thrown above); narrows the type

  const successPatch = {
    lastCheckedAt: t,
    failureCount: 0,
    lastError: '',
    nextCheckAt: t + intervalMs,
    updatedAt: t,
    ...(policy.status === 'failing' ? { status: 'active' } : {}),
  };

  if (latest.versionId === policy.lastVersionId) {
    await policyRef.update(successPatch);
    return;
  }

  // New provider version: persist it, then decide whether it means anything.
  const newPath = policyStoragePath(serviceId, policyId, latest.versionId);
  await savePolicyText(newPath, latest.content);

  // Opportunistically capture the live policy URL the first time through.
  let sourceUrlPatch: { sourceUrl?: string } = {};
  if (!policy.sourceUrl) {
    const sourceUrl = await provider.getPolicySourceUrl(service.providerServiceId, policy.kind);
    if (sourceUrl) sourceUrlPatch = { sourceUrl };
  }

  const cursorPatch = {
    ...successPatch,
    ...sourceUrlPatch,
    lastVersionId: latest.versionId,
    lastVersionAt: latest.fetchedAt,
    lastContentPath: newPath,
  };

  const prevText = policy.lastContentPath
    ? await loadPolicyText(policy.lastContentPath)
    : undefined;

  if (prevText === undefined) {
    // Baseline: first observation (or lost history) — record, never alert.
    await policyRef.update(cursorPatch);
    log.info('policy baseline recorded', { serviceId, policyId, versionId: latest.versionId });
    return;
  }

  const diff = diffPolicy(prevText, latest.content);

  if (!diff.changed || diff.trivialOnly) {
    // Re-extractions and formatting churn advance the cursor silently.
    await policyRef.update(cursorPatch);
    log.info('policy change trivial — suppressed deterministically', {
      serviceId,
      policyId,
      added: diff.addedLines,
      removed: diff.removedLines,
    });
    return;
  }

  const analysis = await analyzePolicyChange({
    apiKey: GEMINI_API_KEY.value(),
    model: GEMINI_POLICY_MODEL.value(),
    serviceName: service.name,
    kind: policy.kind,
    diffExcerpt: diff.excerpt,
  });

  const effectiveSourceUrl = policy.sourceUrl ?? sourceUrlPatch.sourceUrl;

  if (!analysis) {
    // Model failed or returned garbage. Store an unclassified change for the
    // audit trail and DO NOT advance the cursor — the next cycle retries.
    await writePolicyChange({
      service,
      policy,
      latest,
      diff,
      analysis: undefined,
      sourceUrl: effectiveSourceUrl,
    });
    await policyRef.update({ ...successPatch, ...sourceUrlPatch });
    return;
  }

  const changeId = await writePolicyChange({
    service,
    policy,
    latest,
    diff,
    analysis,
    sourceUrl: effectiveSourceUrl,
  });

  if (analysis.meaningful) {
    // Enqueue BEFORE advancing the cursor: enqueueJob is idempotent on
    // [changeId], so a crash between these awaits re-runs this branch on
    // retry and converges. The opposite order would let the version-equality
    // fast path swallow the notify job forever.
    await enqueueJob(TOPICS.policyNotify, { changeId }, [changeId]);
    await policyRef.update({ ...cursorPatch, lastChangeAt: t });
  } else {
    await policyRef.update(cursorPatch);
  }
}

/**
 * Create the change doc idempotently. A retry after a model failure upgrades
 * the existing 'unclassified' doc in place; anything else is left untouched.
 * Returns the change id.
 */
async function writePolicyChange(args: {
  service: Service;
  policy: TrackedPolicy;
  latest: { versionId: string; providerUrl?: string };
  diff: {
    addedLines: number;
    removedLines: number;
    hunkPairs: Array<{ before: string; after: string }>;
  };
  analysis: PolicyAnalysis | undefined;
  /** Live policy URL — the policy doc's stored value or the one just fetched. */
  sourceUrl?: string;
}): Promise<string> {
  const { service, policy, latest, diff, analysis } = args;
  const t = now();
  const changeId = deterministicId(
    'pc',
    service.id,
    policy.id,
    policy.lastVersionId ?? 'none',
    latest.versionId,
  );

  const status: PolicyChange['status'] =
    analysis === undefined ? 'unclassified' : analysis.meaningful ? 'published' : 'suppressed';

  // The model chooses illustrative excerpts; the deterministic hunk pairs are
  // the fallback so a published change never renders without evidence.
  const excerpts =
    analysis && analysis.excerpts.length > 0
      ? analysis.excerpts
      : diff.hunkPairs
          .slice(0, 3)
          .map((h) => ({ before: h.before.slice(0, 600), after: h.after.slice(0, 600) }));

  const change: PolicyChange = PolicyChangeSchema.parse({
    id: changeId,
    serviceId: service.id,
    serviceName: service.name,
    policyKind: policy.kind,
    detectedAt: t,
    whatChanged:
      analysis?.whatChanged && analysis.whatChanged.length > 0
        ? analysis.whatChanged
        : `The ${POLICY_KIND_LABELS[policy.kind]} changed, but the change could not be summarized yet.`,
    whyItMatters: analysis?.whyItMatters ?? '',
    excerpts,
    diffStats: { addedLines: diff.addedLines, removedLines: diff.removedLines },
    ...(policy.lastVersionId ? { prevVersionId: policy.lastVersionId } : {}),
    newVersionId: latest.versionId,
    ...(args.sourceUrl ? { sourceUrl: args.sourceUrl } : {}),
    ...(latest.providerUrl ? { providerUrl: latest.providerUrl } : {}),
    status,
    model: analysis ? GEMINI_POLICY_MODEL.value() : '',
    createdAt: t,
    updatedAt: t,
  });

  const created = await db
    .collection(COL.policyChanges)
    .doc(changeId)
    .create(change)
    .then(() => true)
    .catch((err: { code?: number }) => {
      if (err.code === 6) return false; // ALREADY_EXISTS
      throw err;
    });

  if (!created) {
    // Upgrade path: a previous cycle stored this transition as unclassified.
    const existing = await db.collection(COL.policyChanges).doc(changeId).get();
    if (existing.data()?.status === 'unclassified' && status !== 'unclassified') {
      await db.collection(COL.policyChanges).doc(changeId).update({
        whatChanged: change.whatChanged,
        whyItMatters: change.whyItMatters,
        excerpts: change.excerpts,
        status,
        model: change.model,
        updatedAt: t,
      });
    } else {
      return changeId;
    }
  }

  await audit('policy_change.recorded', {
    changeId,
    serviceId: service.id,
    policyId: policy.id,
    status,
  });
  log.info('policy change recorded', { changeId, serviceId: service.id, status });
  return changeId;
}
