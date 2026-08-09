import { onMessagePublished } from 'firebase-functions/v2/pubsub';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import type { gmail_v1 } from 'googleapis/build/src/apis/gmail';
import {
  assessLifecycle,
  OrganizationSchema,
  ProductSchema,
  RelationshipSchema,
  unionEvidence,
  type Organization,
  type Product,
  type Relationship,
  type RelationshipEvidence,
} from '@affects-you/shared';
import {
  GEMINI_API_KEY,
  GEMINI_EXTRACTION_MODEL,
  GMAIL_OAUTH_REDIRECT_URI,
  GOOGLE_OAUTH_CLIENT_ID,
  GOOGLE_OAUTH_CLIENT_SECRET,
  REGION,
  TOKEN_ENCRYPTION_KEY,
} from '../config';
import { audit } from '../lib/audit';
import { COL, db, FieldValue, now } from '../lib/firestore';
import { deterministicId, sha256 } from '../lib/ids';
import { claimJob, completeJob, failJob, TOPICS } from '../lib/jobs';
import { log } from '../lib/logger';
import { extractEmailText, focusRelevantContent } from './email-content';
import { extractSubscriptions } from './extract';
import {
  getGmailForUser,
  getMessageFull,
  getMessageMeta,
  listMessageIds,
  type OAuthConfig,
} from './gmail-client';
import {
  buildCurationItems,
  curateList,
  planCurationChanges,
  MAX_CURATION_ITEMS,
  type CurationChange,
} from './curate';
import {
  buildRegistryIndexes,
  consolidateExisting,
  decideCandidates,
  isMachineOwned,
  mergeExtractions,
  type ExtractionWithEvidence,
  type RelationshipCandidate,
} from './merge';
import {
  MAX_EXTRACTION_ATTEMPTS,
  mergeFailedCounts,
  mergeProcessedIds,
} from './processed';
import {
  dedupeMessageIds,
  GMAIL_SEARCH_QUERIES,
  passesBodyFilter,
  passesMetadataFilter,
} from './queries';

/** Caps that keep a single scan bounded in time and cost. */
const MAX_IDS_PER_QUERY = 100;
const MAX_METADATA_FETCHES = 250;
const MAX_FULL_FETCHES = 120;
const MAX_GEMINI_EXTRACTIONS = 80;
const EXTRACTION_CONCURRENCY = 4;

function oauthConfig(): OAuthConfig {
  return {
    clientId: GOOGLE_OAUTH_CLIENT_ID.value(),
    clientSecret: GOOGLE_OAUTH_CLIENT_SECRET.value(),
    redirectUri: GMAIL_OAUTH_REDIRECT_URI.value(),
    tokenKey: TOKEN_ENCRYPTION_KEY.value(),
  };
}

async function loadRegistry(): Promise<{
  orgs: Organization[];
  productsByOrg: Map<string, Product[]>;
}> {
  const orgSnap = await db.collection(COL.organizations).where('status', '==', 'active').get();
  const orgs: Organization[] = [];
  const productsByOrg = new Map<string, Product[]>();
  for (const doc of orgSnap.docs) {
    const parsed = OrganizationSchema.safeParse({ id: doc.id, ...doc.data() });
    if (!parsed.success) continue;
    orgs.push(parsed.data);
    const productSnap = await db.collection(COL.products(doc.id)).get();
    productsByOrg.set(
      doc.id,
      productSnap.docs
        .map((p) => ProductSchema.safeParse({ id: p.id, orgId: doc.id, ...p.data() }))
        .filter((r): r is { success: true; data: Product } => r.success)
        .map((r) => r.data),
    );
  }
  return { orgs, productsByOrg };
}

async function loadExistingRelationships(uid: string): Promise<Relationship[]> {
  const snap = await db.collection(COL.relationships(uid)).get();
  return snap.docs
    .map((d) => RelationshipSchema.safeParse({ ...d.data(), id: d.id }))
    .filter((r): r is { success: true; data: Relationship } => r.success)
    .map((r) => r.data);
}

/** Simple bounded-concurrency map. */
async function mapConcurrent<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let index = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const i = index++;
      results[i] = await fn(items[i]!);
    }
  });
  await Promise.all(workers);
  return results;
}

export interface ScanStats {
  candidatesFound: number;
  emailsExamined: number;
  emailsExtracted: number;
  created: number;
  updated: number;
  skipped: number;
  /** Message ids skipped because a previous scan already extracted them. */
  alreadyProcessed: number;
  /**
   * True when a volume cap truncated this scan — more unprocessed mail
   * remains and a follow-up scan should be enqueued. Without this, busy
   * inboxes would permanently miss whatever sorted behind the cap (welcome
   * emails, i.e. free subscriptions, are the last search priority).
   */
  capped: boolean;
  /** Stored duplicate docs folded into their canonical twin. */
  consolidated: number;
  /** Curation changes applied (status flips, notes, merges). */
  curated: number;
}

const processedLedgerRef = (uid: string) =>
  db.collection(COL.gmailMeta(uid)).doc('processedMessages');

interface ProcessedLedger {
  ids: string[];
  /** Extraction failure counts — ids at MAX_EXTRACTION_ATTEMPTS stop retrying. */
  failed: Record<string, number>;
}

async function loadProcessedLedger(uid: string): Promise<ProcessedLedger> {
  const snap = await processedLedgerRef(uid).get();
  const data = snap.data();
  return {
    ids: Array.isArray(data?.ids) ? (data.ids as string[]) : [],
    failed:
      data?.failed && typeof data.failed === 'object'
        ? (data.failed as Record<string, number>)
        : {},
  };
}

async function recordProcessedIds(
  uid: string,
  added: string[],
  failedIds: string[],
): Promise<void> {
  if (added.length === 0 && failedIds.length === 0) return;
  // Plain read-modify-write: a lost race only forgets a few ids, and the
  // worst case of forgetting is one redundant re-extraction later.
  const existing = await loadProcessedLedger(uid);
  await processedLedgerRef(uid).set({
    ids: mergeProcessedIds(existing.ids, added),
    failed: mergeFailedCounts(existing.failed, failedIds),
    updatedAt: now(),
  });
}

/**
 * Core scan over a set of message ids (used by both the initial scan and
 * incremental sync). Deterministic filters run before any model call.
 */
export async function processMessages(
  uid: string,
  gmail: gmail_v1.Gmail,
  messageIds: string[],
): Promise<ScanStats> {
  const stats: ScanStats = {
    candidatesFound: messageIds.length,
    emailsExamined: 0,
    emailsExtracted: 0,
    created: 0,
    updated: 0,
    skipped: 0,
    alreadyProcessed: 0,
    capped: false,
    consolidated: 0,
    curated: 0,
  };

  // Step 1.5: skip every message a previous scan already judged with the
  // model — ids recorded in the ledger, ids living as evidence on stored
  // relationships, and ids that failed extraction too many times. A rescan
  // of an unchanged inbox costs ~zero AI calls.
  const existing = await loadExistingRelationships(uid);
  const ledger = await loadProcessedLedger(uid);
  const known = new Set<string>(ledger.ids);
  for (const [id, count] of Object.entries(ledger.failed)) {
    if (count >= MAX_EXTRACTION_ATTEMPTS) known.add(id);
  }
  for (const rel of existing) {
    for (const ev of rel.evidence) known.add(ev.gmailMessageId);
  }
  const freshIds = messageIds.filter((id) => !known.has(id));
  stats.alreadyProcessed = messageIds.length - freshIds.length;
  if (freshIds.length > MAX_METADATA_FETCHES) stats.capped = true;

  // Step 2: metadata prefilter.
  const metas = (
    await mapConcurrent(freshIds.slice(0, MAX_METADATA_FETCHES), 8, (id) =>
      getMessageMeta(gmail, id),
    )
  ).filter((m): m is NonNullable<typeof m> => m !== undefined);

  const passingMeta = metas.filter((m) =>
    passesMetadataFilter({
      id: m.id,
      from: m.from,
      subject: m.subject,
      internalDate: m.internalDate,
    }),
  );
  stats.emailsExamined = passingMeta.length;

  // Step 3: full fetch + body filter + focus.
  const prepared: Array<{
    meta: (typeof passingMeta)[number];
    focused: string;
  }> = [];
  if (passingMeta.length > MAX_FULL_FETCHES) stats.capped = true;
  const fullFetchList = passingMeta.slice(0, MAX_FULL_FETCHES);
  for (let i = 0; i < fullFetchList.length; i++) {
    const meta = fullFetchList[i]!;
    const full = await getMessageFull(gmail, meta.id);
    if (!full?.payload) continue;
    const text = extractEmailText(full.payload as never);
    if (!passesBodyFilter(text)) continue;
    prepared.push({ meta, focused: focusRelevantContent(text) });
    if (prepared.length >= MAX_GEMINI_EXTRACTIONS) {
      if (i < fullFetchList.length - 1) stats.capped = true;
      break;
    }
  }

  // Step 4: Gemini extraction, bounded concurrency, schema-validated.
  const apiKey = GEMINI_API_KEY.value();
  const model = GEMINI_EXTRACTION_MODEL.value();
  const extractions: ExtractionWithEvidence[] = [];
  // Ids whose extraction RETURNED (even "no subscriptions") — recorded in the
  // ledger so they're never paid for again. Failures get a bounded number of
  // retries across scans, then stop costing money too.
  const judgedIds: string[] = [];
  const failedIds: string[] = [];

  await mapConcurrent(prepared, EXTRACTION_CONCURRENCY, async ({ meta, focused }) => {
    const senderDomain = (meta.from.match(/<([^>]+)>/)?.[1] ?? meta.from).split('@')[1] ?? '';
    const result = await extractSubscriptions({
      apiKey,
      model,
      senderDomain,
      subject: meta.subject,
      date: new Date(meta.internalDate).toISOString().slice(0, 10),
      body: focused,
    });
    if (!result) {
      failedIds.push(meta.id);
      return;
    }
    judgedIds.push(meta.id);
    stats.emailsExtracted += 1;
    const evidence: RelationshipEvidence = {
      gmailMessageId: meta.id,
      snippetHash: sha256(focused),
      subject: meta.subject,
      senderDomain,
      messageDate: meta.internalDate,
      extractedAt: now(),
    };
    for (const extraction of result.subscriptions) {
      extractions.push({ extraction, evidence });
    }
  });

  await recordProcessedIds(uid, judgedIds, failedIds);

  // Steps 5-7: merge, resolve against registry, diff against existing
  // (loaded in step 1.5 — nothing has written relationships since).
  const { orgs, productsByOrg } = await loadRegistry();
  const registry = buildRegistryIndexes(orgs, productsByOrg);
  const candidates = mergeExtractions(extractions, registry, now());
  const decisions = decideCandidates(candidates, existing, now());

  for (const decision of decisions) {
    if (decision.action === 'create') {
      await createRelationship(uid, decision.candidate);
      stats.created += 1;
    } else if (decision.action === 'update_evidence') {
      const ref = db.collection(COL.relationships(uid)).doc(decision.existingId);
      if (decision.patch) {
        // Identity sharpening ("Netflix" → "Netflix Premium") applies only
        // while the doc is still machine-owned — a user approval that landed
        // after our read freezes its identity.
        const { patch, candidate } = decision;
        await db.runTransaction(async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists) return;
          const status = snap.data()?.status as Relationship['status'] | undefined;
          tx.update(ref, {
            ...(candidate.evidence.length > 0
              ? { evidence: FieldValue.arrayUnion(...candidate.evidence) }
              : {}),
            ...(status && isMachineOwned(status) ? patch : {}),
            updatedAt: now(),
          });
        });
      } else {
        await ref
          .update({
            evidence: FieldValue.arrayUnion(...decision.candidate.evidence),
            updatedAt: now(),
          })
          .catch((err: { code?: number }) => {
            if (err.code !== 5) throw err; // 5 = NOT_FOUND (absorbed by a concurrent refine)
          });
      }
      stats.updated += 1;
    } else if (decision.action === 'mark_ended') {
      // Un-reviewed candidate whose combined evidence says the subscription
      // is over — demote quietly. Transactional so a user approval that
      // landed after our read is never overwritten.
      const ref = db.collection(COL.relationships(uid)).doc(decision.existingId);
      const evidence = decision.candidate.evidence;
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const status = snap.data()?.status as string | undefined;
        if (status !== 'likely' && status !== 'needs_review') return;
        tx.update(ref, {
          status: 'ended',
          ...(evidence.length > 0 ? { evidence: FieldValue.arrayUnion(...evidence) } : {}),
          updatedAt: now(),
        });
      });
      stats.updated += 1;
    } else if (decision.action === 'reactivate') {
      // Combined evidence shows activity on an 'ended' relationship —
      // resurface for review (guarded the same way).
      const ref = db.collection(COL.relationships(uid)).doc(decision.existingId);
      const evidence = decision.candidate.evidence;
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (snap.data()?.status !== 'ended') return;
        tx.update(ref, {
          status: 'needs_review',
          ...(evidence.length > 0 ? { evidence: FieldValue.arrayUnion(...evidence) } : {}),
          updatedAt: now(),
        });
      });
      stats.updated += 1;
    } else {
      stats.skipped += 1;
    }
  }

  // Step 8: refine — consolidate stored duplicates, then one curation call
  // over the whole list so what the user sees is "what you're subscribed to
  // right now", not raw extraction output.
  const refined = await refineRelationships(uid);
  stats.consolidated = refined.consolidated;
  stats.curated = refined.curated;

  return stats;
}

/**
 * Absorb a stored duplicate into its canonical twin: union evidence, keep the
 * host's identity, delete the duplicate. Transactional — a user decision on
 * the duplicate that lands after our read aborts the merge. Machine-owned
 * hosts get their lifecycle re-judged over the combined evidence.
 */
async function absorbDuplicate(uid: string, hostId: string, dupId: string): Promise<boolean> {
  const hostRef = db.collection(COL.relationships(uid)).doc(hostId);
  const dupRef = db.collection(COL.relationships(uid)).doc(dupId);
  return db.runTransaction(async (tx) => {
    const [hostSnap, dupSnap] = await tx.getAll(hostRef, dupRef);
    if (!hostSnap?.exists || !dupSnap?.exists) return false;
    const host = RelationshipSchema.safeParse({ ...hostSnap.data(), id: hostId });
    const dup = RelationshipSchema.safeParse({ ...dupSnap.data(), id: dupId });
    if (!host.success || !dup.success) return false;
    if (!isMachineOwned(dup.data.status)) return false; // user claimed it meanwhile

    const evidence = unionEvidence(dup.data.evidence, host.data.evidence);
    const updates: Record<string, unknown> = { evidence, updatedAt: now() };

    if (isMachineOwned(host.data.status)) {
      // Fill gaps from the duplicate and re-judge lifecycle over everything.
      const billingPeriod =
        host.data.billingPeriod !== 'unknown' ? host.data.billingPeriod : dup.data.billingPeriod;
      const renewalDate =
        host.data.renewalDate && dup.data.renewalDate
          ? host.data.renewalDate > dup.data.renewalDate
            ? host.data.renewalDate
            : dup.data.renewalDate
          : (host.data.renewalDate ?? dup.data.renewalDate);
      if (host.data.price === undefined && dup.data.price !== undefined) {
        updates.price = dup.data.price;
      }
      if (billingPeriod !== host.data.billingPeriod) updates.billingPeriod = billingPeriod;
      if (renewalDate && renewalDate !== host.data.renewalDate) updates.renewalDate = renewalDate;
      updates.confidence = Math.max(host.data.confidence, dup.data.confidence);

      const lifecycle = assessLifecycle({
        evidence,
        billingPeriod,
        ...(renewalDate ? { renewalDate } : {}),
        now: now(),
      });
      if (lifecycle.state === 'ended' && host.data.status !== 'ended') {
        updates.status = 'ended';
      } else if (lifecycle.state === 'active' && host.data.status === 'ended') {
        updates.status = 'needs_review';
      }
    }

    tx.update(hostRef, updates);
    tx.delete(dupRef);
    return true;
  });
}

/** Apply one guarded curation change; returns whether anything was written. */
async function applyCurationChange(uid: string, change: CurationChange): Promise<boolean> {
  if (change.kind === 'absorb') {
    return absorbDuplicate(uid, change.hostId, change.dupId);
  }
  const ref = db.collection(COL.relationships(uid)).doc(change.id);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return false;
    const status = snap.data()?.status as Relationship['status'] | undefined;
    if (!status || !isMachineOwned(status)) return false; // user decided meanwhile
    tx.update(ref, {
      ...(change.kind === 'status' ? { status: change.status } : {}),
      curation: change.curation,
      updatedAt: now(),
    });
    return true;
  });
}

/**
 * The refinement stage. Deterministic consolidation always runs; the single
 * Gemini curation call runs only when the list actually changed since the
 * last curation (fingerprint gate), so daily syncs on a quiet inbox cost
 * nothing. Model failure is safe: deterministic statuses simply stand.
 */
export async function refineRelationships(
  uid: string,
): Promise<{ consolidated: number; curated: number }> {
  let consolidated = 0;
  let rels = await loadExistingRelationships(uid);

  for (const merge of consolidateExisting(rels)) {
    if (await absorbDuplicate(uid, merge.hostId, merge.dupId)) consolidated += 1;
  }
  if (consolidated > 0) rels = await loadExistingRelationships(uid);

  const items = buildCurationItems(rels);
  const machineCount = items.filter((i) => !i.userConfirmed).length;
  if (machineCount === 0) return { consolidated, curated: 0 };
  const eligible = rels.filter((r) => r.status !== 'rejected').length;
  if (eligible > MAX_CURATION_ITEMS) {
    log.info('curation list truncated', { uid, eligible, sent: items.length });
  }

  // Time-bucketed fingerprint: an unchanged list still re-curates every two
  // weeks, so a stale 'current' vouch expires (the client trusts it for 30
  // days) instead of shielding a dead subscription forever.
  const bucket = Math.floor(now() / (14 * 24 * 3_600_000));
  const fingerprint = sha256(`${bucket}:${JSON.stringify(items)}`);
  const userSnap = await db.collection(COL.users).doc(uid).get();
  if (userSnap.data()?.gmail?.curationFingerprint === fingerprint) {
    return { consolidated, curated: 0 };
  }

  const result = await curateList({
    apiKey: GEMINI_API_KEY.value(),
    model: GEMINI_EXTRACTION_MODEL.value(),
    items,
    todayIso: new Date(now()).toISOString().slice(0, 10),
  });
  if (!result) {
    // No fingerprint write — the next sync retries the curation.
    log.warn('curation returned no valid result — deterministic statuses stand', { uid });
    return { consolidated, curated: 0 };
  }

  let curated = 0;
  // Status/note changes first, absorbs last: the plan's vetoes were computed
  // against pre-absorb evidence, and absorbDuplicate re-judges lifecycle
  // deterministically after each merge — this order keeps both sound.
  const changes = planCurationChanges(rels, items, result, now()).sort(
    (a, b) => Number(a.kind === 'absorb') - Number(b.kind === 'absorb'),
  );
  for (const change of changes) {
    if (await applyCurationChange(uid, change)) curated += 1;
  }
  await db
    .collection(COL.users)
    .doc(uid)
    .set({ gmail: { curationFingerprint: fingerprint }, updatedAt: now() }, { merge: true });
  return { consolidated, curated };
}

async function createRelationship(uid: string, candidate: RelationshipCandidate): Promise<void> {
  // Deterministic id: same logical relationship never duplicates on retries.
  const id = deterministicId('rel', uid, candidate.orgKey, candidate.productKey, candidate.planKey);
  const t = now();
  const relationship = RelationshipSchema.parse({
    id,
    userId: uid,
    ...(candidate.orgId ? { orgId: candidate.orgId } : {}),
    ...(candidate.productId ? { productId: candidate.productId } : {}),
    orgName: candidate.orgName,
    productName: candidate.productName,
    planName: candidate.planName,
    orgKey: candidate.orgKey,
    productKey: candidate.productKey,
    planKey: candidate.planKey,
    ...(candidate.price !== undefined ? { price: candidate.price } : {}),
    currency: candidate.currency,
    billingPeriod: candidate.billingPeriod,
    ...(candidate.renewalDate ? { renewalDate: candidate.renewalDate } : {}),
    status: candidate.status,
    confidence: candidate.confidence,
    source: 'gmail',
    evidence: candidate.evidence,
    createdAt: t,
    updatedAt: t,
  });
  await db
    .collection(COL.relationships(uid))
    .doc(id)
    .create(relationship)
    .catch((err: { code?: number }) => {
      if (err.code !== 6) throw err; // 6 = ALREADY_EXISTS (idempotent retry)
    });
  await audit('relationship.extracted', {
    userId: uid,
    relationshipId: id,
    org: candidate.orgName,
  });
}

/** Ingestion Worker: full-mailbox discovery scan (initial onboarding). */
export const onGmailScan = onMessagePublished(
  {
    topic: TOPICS.gmailScan,
    region: REGION,
    secrets: [GEMINI_API_KEY, GOOGLE_OAUTH_CLIENT_SECRET, TOKEN_ENCRYPTION_KEY],
    timeoutSeconds: 540,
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
      const gmail = await getGmailForUser(uid, oauthConfig());
      if (!gmail) {
        throw new Error('No Gmail connection for user.');
      }

      await db
        .collection(COL.users)
        .doc(uid)
        .set(
          { gmail: { scanStatus: 'scanning', scanStartedAt: now() }, updatedAt: now() },
          { merge: true },
        );

      // Step 1: targeted searches, deduped.
      const lists = await Promise.all(
        GMAIL_SEARCH_QUERIES.map((q) => listMessageIds(gmail, q, MAX_IDS_PER_QUERY)),
      );
      const messageIds = dedupeMessageIds(lists);

      const stats = await processMessages(uid, gmail, messageIds);

      // Record the history cursor so future syncs are incremental.
      const profile = await gmail.users.getProfile({ userId: 'me' });
      await db
        .collection(COL.users)
        .doc(uid)
        .set(
          {
            gmail: {
              scanStatus: 'done',
              lastScanAt: now(),
              lastSyncAt: now(),
              ...(profile.data.historyId ? { historyId: String(profile.data.historyId) } : {}),
              ...(profile.data.emailAddress ? { emailAddress: profile.data.emailAddress } : {}),
            },
            updatedAt: now(),
          },
          { merge: true },
        );

      await audit('gmail.scan.completed', { userId: uid, ...stats });
      await completeJob(jobId);
      log.info('gmail scan complete', { uid, ...stats });

      // Volume caps truncated this pass — sweep the remainder. The ledger
      // shrinks the fresh set every round, so this always terminates; only
      // continue while rounds are actually making progress.
      if (stats.capped && stats.emailsExtracted > 0) {
        await enqueueScan(uid);
        log.info('gmail scan continuation enqueued', { uid });
      }
    } catch (err) {
      await db
        .collection(COL.users)
        .doc(uid)
        .set(
          {
            gmail: {
              scanStatus: 'error',
              scanError: 'We hit a problem scanning. Try again shortly.',
            },
            updatedAt: now(),
          },
          { merge: true },
        );
      const verdict = await failJob(jobId, err);
      if (verdict === 'retryable') throw err; // let Pub/Sub redeliver
    }
  },
);

/** Manual (re)scan trigger from the app. */
export const startGmailScan = onCall({ region: REGION }, async (request) => {
  const auth = request.auth;
  if (!auth) throw new HttpsError('unauthenticated', 'Sign in first.');

  const user = await db.collection(COL.users).doc(auth.uid).get();
  if (user.data()?.gmail?.connected !== true) {
    throw new HttpsError('failed-precondition', 'Connect Gmail first.');
  }
  // A 'scanning' status older than the worker's own timeout means the worker
  // died mid-scan — treating it as live would lock the user out of scans
  // forever. Docs from before scanStartedAt existed count as stale.
  const gmailState = user.data()?.gmail as { scanStatus?: string; scanStartedAt?: number };
  const scanningFresh =
    gmailState?.scanStatus === 'scanning' &&
    typeof gmailState.scanStartedAt === 'number' &&
    now() - gmailState.scanStartedAt < 30 * 60_000;
  if (scanningFresh) {
    return { started: false, reason: 'already_scanning' };
  }

  await audit('gmail.scan.started', { userId: auth.uid, actor: auth.uid });
  const jobId = await enqueueScan(auth.uid);
  return { started: true, jobId };
});

async function enqueueScan(uid: string): Promise<string> {
  const { enqueueJob } = await import('../lib/jobs');
  return enqueueJob(TOPICS.gmailScan, { uid, mode: 'manual' }, [uid, 'scan', String(now())]);
}
