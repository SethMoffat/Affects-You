import { onMessagePublished } from 'firebase-functions/v2/pubsub';
import {
  assessLifecycle,
  CURATION_TRUST_MS,
  ChangeEventSchema,
  ImpactSchema,
  RelationshipSchema,
  normalizeKey,
  type ChangeEvent,
  type Impact,
  type Relationship,
} from '@affects-you/shared';
import { GEMINI_API_KEY, GEMINI_RADAR_MODEL, REGION } from '../config';
import { audit } from '../lib/audit';
import { COL, db, now } from '../lib/firestore';
import { deterministicId } from '../lib/ids';
import { claimJob, completeJob, enqueueJob, failJob, TOPICS } from '../lib/jobs';
import { log } from '../lib/logger';
import { composeImpactCopy, computeDelta, matchRelationship, type PlanAliasMap } from './match';
import { resolveAmbiguousImpact } from './resolve';

/**
 * Impact Engine worker.
 *
 * One ChangeEvent in → impacts for ONLY the affected users out.
 * Narrowing is done with indexed queries (orgId / orgKey), never by scanning
 * users, and never by asking a model "who is affected".
 */

async function loadCandidates(event: ChangeEvent): Promise<Relationship[]> {
  const org = await db.collection(COL.organizations).doc(event.orgId).get();
  const orgName = (org.data()?.name as string | undefined) ?? '';
  const orgKey = normalizeKey(orgName);

  const statuses = ['confirmed', 'likely'];
  const queries = [
    db
      .collectionGroup('relationships')
      .where('orgId', '==', event.orgId)
      .where('status', 'in', statuses)
      .get(),
  ];
  if (orgKey) {
    queries.push(
      db
        .collectionGroup('relationships')
        .where('orgKey', '==', orgKey)
        .where('status', 'in', statuses)
        .get(),
    );
  }

  const results = await Promise.all(queries);
  const byPath = new Map<string, Relationship>();
  for (const snap of results) {
    for (const doc of snap.docs) {
      const parsed = RelationshipSchema.safeParse({ ...doc.data(), id: doc.id });
      if (parsed.success) byPath.set(doc.ref.path, parsed.data);
    }
  }
  return [...byPath.values()];
}

/** Registry plan aliases + product aliases for matching. */
async function loadEventProductContext(event: ChangeEvent): Promise<{
  planAliases: PlanAliasMap;
  eventProductKeys: string[];
}> {
  const aliases = new Map<string, string>();
  const productKeys: string[] = [];

  if (event.productId) {
    const product = await db.collection(COL.products(event.orgId)).doc(event.productId).get();
    const data = product.data();
    if (data) {
      const name = data.name as string;
      productKeys.push(normalizeKey(name));
      for (const alias of (data.aliases ?? []) as string[]) {
        productKeys.push(normalizeKey(alias));
      }
      for (const plan of (data.plans ?? []) as { name: string; aliases?: string[] }[]) {
        const canonical = normalizeKey(plan.name);
        aliases.set(canonical, canonical);
        for (const alias of plan.aliases ?? []) {
          aliases.set(normalizeKey(alias), canonical);
        }
      }
    }
  }
  return { planAliases: { aliases }, eventProductKeys: productKeys };
}

export const onImpactMatch = onMessagePublished(
  {
    topic: TOPICS.impactMatch,
    region: REGION,
    secrets: [GEMINI_API_KEY],
    timeoutSeconds: 300,
    memory: '512MiB',
    retry: false,
  },
  async (event) => {
    const { jobId, changeEventId } = event.data.message.json as {
      jobId: string;
      changeEventId: string;
    };
    if (!jobId || !changeEventId) return;
    if (!(await claimJob(jobId))) return;

    try {
      const created = await processChangeEvent(changeEventId);
      log.info('impact matching complete', { changeEventId, impactsCreated: created });
      await completeJob(jobId);
    } catch (err) {
      const verdict = await failJob(jobId, err);
      if (verdict === 'retryable') throw err;
    }
  },
);

export async function processChangeEvent(changeEventId: string): Promise<number> {
  const eventRef = db.collection(COL.changeEvents).doc(changeEventId);
  const eventSnap = await eventRef.get();
  if (!eventSnap.exists) {
    log.warn('change event missing for impact matching', { changeEventId });
    return 0;
  }
  const parsed = ChangeEventSchema.safeParse({ ...eventSnap.data(), id: changeEventId });
  if (!parsed.success) {
    log.error('change event failed validation', { changeEventId });
    return 0;
  }
  const changeEvent = parsed.data;

  if (changeEvent.status !== 'confirmed') {
    log.info('skipping impact matching for non-confirmed event', {
      changeEventId,
      status: changeEvent.status,
    });
    return 0;
  }
  // Idempotency: fan out exactly once even under redelivery.
  if (changeEvent.impactsProcessedAt) {
    log.info('impacts already processed', { changeEventId });
    return 0;
  }

  const [candidates, context] = await Promise.all([
    loadCandidates(changeEvent),
    loadEventProductContext(changeEvent),
  ]);

  log.info('impact candidates narrowed by query', {
    changeEventId,
    candidates: candidates.length,
  });

  let created = 0;

  for (const relationship of candidates) {
    // Lifecycle gate: 'likely' is a machine-assigned status the user never
    // reviewed. If its own evidence says the subscription is over (stale or
    // canceled), do not alert — even if the stored status hasn't converged
    // to 'ended' yet. User-confirmed relationships are never gated.
    if (relationship.status === 'likely') {
      const verdict = relationship.curation?.verdict;
      if (verdict === 'ended' || verdict === 'not_subscription') {
        log.info('skipping curation-flagged unreviewed relationship', {
          relationshipId: relationship.id,
          verdict,
        });
        continue;
      }
      // A FRESH curation vouch makes it alertable; a stale one (or none)
      // falls back to the deterministic lifecycle heuristic.
      const freshVouch =
        verdict === 'current' &&
        relationship.curation !== undefined &&
        now() - relationship.curation.at < CURATION_TRUST_MS;
      if (!freshVouch) {
        const lifecycle = assessLifecycle({
          evidence: relationship.evidence,
          billingPeriod: relationship.billingPeriod,
          ...(relationship.renewalDate ? { renewalDate: relationship.renewalDate } : {}),
          now: now(),
        });
        if (lifecycle.state === 'ended') {
          log.info('skipping ended-looking unreviewed relationship', {
            relationshipId: relationship.id,
            reason: lifecycle.reason,
          });
          continue;
        }
      }
    }

    // Country preference: relationship first, then the user profile.
    let userCountry: string | undefined;
    if (!relationship.country && changeEvent.details.geography.length > 0) {
      const userSnap = await db.collection(COL.users).doc(relationship.userId).get();
      userCountry = userSnap.data()?.country as string | undefined;
    }

    const verdict = matchRelationship(changeEvent, relationship, {
      ...(userCountry ? { userCountry } : {}),
      planAliases: context.planAliases,
      eventProductKeys: context.eventProductKeys,
    });

    if (verdict.decision === 'not_applicable') continue;

    let reason: string;
    let confidence: number;
    let matchMethod: 'deterministic' | 'ai';

    if (verdict.decision === 'applies') {
      reason = verdict.reason;
      confidence = verdict.confidence;
      matchMethod = 'deterministic';
    } else {
      // Genuinely ambiguous — the ONLY place AI joins impact matching.
      const resolution = await resolveAmbiguousImpact({
        apiKey: GEMINI_API_KEY.value(),
        model: GEMINI_RADAR_MODEL.value(),
        event: changeEvent,
        relationship,
        ambiguityReason: verdict.reason,
      });
      if (!resolution || !resolution.applies) {
        // Conservative: no valid "yes" means no impact.
        continue;
      }
      reason = resolution.reason;
      confidence = Math.min(resolution.confidence, changeEvent.confidence);
      matchMethod = 'ai';
    }

    const delta = computeDelta(changeEvent, relationship, context.planAliases);
    const copy = composeImpactCopy(changeEvent, relationship, { reason }, delta);

    const impactId = deterministicId('imp', relationship.userId, changeEvent.id, relationship.id);
    const t = now();
    const impact: Impact = ImpactSchema.parse({
      id: impactId,
      userId: relationship.userId,
      changeEventId: changeEvent.id,
      relationshipId: relationship.id,
      orgId: changeEvent.orgId,
      ...(changeEvent.productId ? { productId: changeEvent.productId } : {}),
      orgName: relationship.orgName,
      productName: relationship.productName,
      planName: relationship.planName,
      reason: copy.reason,
      consequence: copy.consequence,
      ...(delta
        ? {
            deltaAmount: delta.deltaAmount,
            deltaPeriod: delta.deltaPeriod,
            ...(delta.deltaAnnual !== undefined ? { deltaAnnual: delta.deltaAnnual } : {}),
            currency: delta.currency,
          }
        : {}),
      ...(changeEvent.details.effectiveDate
        ? { effectiveDate: changeEvent.details.effectiveDate }
        : {}),
      confidence,
      matchMethod,
      status: 'active',
      createdAt: t,
      updatedAt: t,
    });

    const wasCreated = await db
      .collection(COL.impacts(relationship.userId))
      .doc(impactId)
      .create(impact)
      .then(() => true)
      .catch((err: { code?: number }) => {
        if (err.code === 6) return false;
        throw err;
      });

    if (wasCreated) {
      created += 1;
      await audit('impact.created', {
        userId: relationship.userId,
        impactId,
        changeEventId: changeEvent.id,
        matchMethod,
        confidence,
      });
      await enqueueJob(TOPICS.alertNotify, { userId: relationship.userId, impactId }, [
        relationship.userId,
        impactId,
      ]);
    }
  }

  await eventRef.update({ impactsProcessedAt: now(), updatedAt: now() });
  return created;
}
