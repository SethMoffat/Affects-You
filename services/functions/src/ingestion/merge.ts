import {
  assessLifecycle,
  buildAliasIndex,
  normalizeKey,
  type AliasEntry,
  type ExtractedSubscription,
  type Organization,
  type Product,
  type Relationship,
  type RelationshipEvidence,
} from '@affects-you/shared';

/**
 * Pure merge/dedupe core for Gmail extraction results.
 * Turns per-email extractions into relationship candidates, resolves them
 * against the Organization Registry, and diffs against existing relationships
 * so duplicates (including rejected tombstones) never resurface.
 */

export interface ExtractionWithEvidence {
  extraction: ExtractedSubscription;
  evidence: RelationshipEvidence;
}

export interface RelationshipCandidate {
  orgId?: string;
  productId?: string;
  orgName: string;
  productName: string;
  planName: string;
  orgKey: string;
  productKey: string;
  planKey: string;
  price?: number;
  currency: string;
  billingPeriod: ExtractedSubscription['billingPeriod'];
  renewalDate?: string;
  confidence: number;
  status: 'likely' | 'needs_review' | 'ended';
  evidence: RelationshipEvidence[];
}

export interface RegistryIndexes {
  orgIndex: Map<string, AliasEntry>;
  /** productKey lookups scoped by orgId: `${orgId}:${productKey}` -> product. */
  productByOrgAndKey: Map<string, { id: string; name: string }>;
}

export function buildRegistryIndexes(
  orgs: Organization[],
  productsByOrg: Map<string, Product[]>,
): RegistryIndexes {
  const orgIndex = buildAliasIndex(
    orgs.map((o) => ({ id: o.id, canonicalName: o.name, keys: [o.name, ...o.aliases] })),
  );
  const productByOrgAndKey = new Map<string, { id: string; name: string }>();
  for (const [orgId, products] of productsByOrg) {
    for (const p of products) {
      for (const key of [p.name, ...p.aliases]) {
        const k = `${orgId}:${normalizeKey(key)}`;
        if (!productByOrgAndKey.has(k)) productByOrgAndKey.set(k, { id: p.id, name: p.name });
      }
    }
  }
  return { orgIndex, productByOrgAndKey };
}

/** Confidence ≥ this → 'likely'; below → 'needs_review'. */
export const LIKELY_CONFIDENCE = 0.85;

/**
 * Group extractions by logical identity (org+product+plan) and merge:
 * newest renewal date, most-supported price, max confidence, all evidence.
 */
export function mergeExtractions(
  items: ExtractionWithEvidence[],
  registry: RegistryIndexes,
  /** Clock injection — lifecycle staleness is judged against this. */
  nowMs: number,
): RelationshipCandidate[] {
  const groups = new Map<string, ExtractionWithEvidence[]>();

  for (const item of items) {
    const orgKeyRaw = normalizeKey(item.extraction.organization);
    if (!orgKeyRaw) continue;
    const resolvedOrg = registry.orgIndex.get(orgKeyRaw);
    const orgKey = resolvedOrg ? normalizeKey(resolvedOrg.canonicalName) : orgKeyRaw;
    const productKey = normalizeKey(item.extraction.product);
    const planKey = normalizeKey(item.extraction.plan);
    const groupKey = `${orgKey}|${productKey}|${planKey}`;
    const list = groups.get(groupKey) ?? [];
    list.push(item);
    groups.set(groupKey, list);
  }

  const candidates: RelationshipCandidate[] = [];

  for (const group of groups.values()) {
    // Sort newest-first so display fields prefer the freshest email.
    const sorted = [...group].sort(
      (a, b) => (b.evidence.messageDate ?? 0) - (a.evidence.messageDate ?? 0),
    );
    const newest = sorted[0]!;
    const ex = newest.extraction;

    const resolvedOrg = registry.orgIndex.get(normalizeKey(ex.organization));
    const orgName = resolvedOrg?.canonicalName ?? ex.organization;
    const orgKey = normalizeKey(orgName);
    const productKey = normalizeKey(ex.product);
    const resolvedProduct = resolvedOrg
      ? registry.productByOrgAndKey.get(`${resolvedOrg.id}:${productKey}`)
      : undefined;

    const prices = sorted
      .map((i) => i.extraction.price)
      .filter((p): p is number => typeof p === 'number');
    const price = prices.length > 0 ? prices[0] : undefined;

    const renewalDates = sorted
      .map((i) => i.extraction.renewalDate)
      .filter((d): d is string => typeof d === 'string')
      .sort();
    const renewalDate = renewalDates.length > 0 ? renewalDates[renewalDates.length - 1] : undefined;

    const confidence = Math.max(...sorted.map((i) => i.extraction.confidence));
    // Multiple independent emails supporting the same relationship raise trust.
    const boosted = Math.min(1, confidence + (sorted.length > 1 ? 0.05 : 0));

    const billingPeriods = sorted
      .map((i) => i.extraction.billingPeriod)
      .filter((b) => b !== 'unknown');
    const billingPeriod = billingPeriods[0] ?? 'unknown';

    // Evidence carries the email kind so lifecycle stays derivable later.
    const evidence = sorted.map((i) => ({ ...i.evidence, kind: i.extraction.emailType }));

    // Lifecycle: a cancellation newer than all activity, or evidence far
    // staler than the billing cadence, means this subscription is over.
    const lifecycle = assessLifecycle({
      evidence,
      billingPeriod,
      ...(renewalDate ? { renewalDate } : {}),
      now: nowMs,
    });

    candidates.push({
      orgId: resolvedOrg?.id,
      productId: resolvedProduct?.id,
      orgName,
      productName: resolvedProduct?.name ?? ex.product,
      planName: ex.plan,
      orgKey,
      productKey: normalizeKey(resolvedProduct?.name ?? ex.product),
      planKey: normalizeKey(ex.plan),
      ...(price !== undefined ? { price } : {}),
      currency: ex.currency ?? 'USD',
      billingPeriod,
      ...(renewalDate ? { renewalDate } : {}),
      confidence: boosted,
      status:
        lifecycle.state === 'ended'
          ? 'ended'
          : boosted >= LIKELY_CONFIDENCE
            ? 'likely'
            : 'needs_review',
      evidence,
    });
  }

  return candidates;
}

export type CandidateDecision =
  | { action: 'create'; candidate: RelationshipCandidate }
  | { action: 'update_evidence'; existingId: string; candidate: RelationshipCandidate }
  | { action: 'skip'; reason: 'duplicate' | 'rejected_tombstone'; existingId: string }
  /** Existing likely/needs_review candidate now looks ended — quiet demotion. */
  | { action: 'mark_ended'; existingId: string; candidate: RelationshipCandidate }
  /** Existing 'ended' relationship has fresh activity — resurface for review. */
  | { action: 'reactivate'; existingId: string; candidate: RelationshipCandidate };

/**
 * Diff candidates against the user's existing relationships.
 * - Same identity + existing rejected → skip (tombstone honored).
 * - Lifecycle transitions: un-reviewed candidates that now look ended are
 *   demoted; ended ones with fresh activity come back as needs_review.
 *   User-decided states (confirmed/paused) are never auto-changed.
 * - Same identity otherwise → merge new evidence only.
 * - New identity → create.
 */
export function decideCandidates(
  candidates: RelationshipCandidate[],
  existing: Relationship[],
): CandidateDecision[] {
  const byIdentity = new Map<string, Relationship>();
  for (const rel of existing) {
    byIdentity.set(`${rel.orgKey}|${rel.productKey}|${rel.planKey}`, rel);
  }

  return candidates.map((candidate) => {
    const identity = `${candidate.orgKey}|${candidate.productKey}|${candidate.planKey}`;
    const match = byIdentity.get(identity);
    if (!match) return { action: 'create', candidate };
    if (match.status === 'rejected') {
      return { action: 'skip', reason: 'rejected_tombstone', existingId: match.id };
    }

    const knownMessageIds = new Set(match.evidence.map((e) => e.gmailMessageId));
    const newEvidence = candidate.evidence.filter((e) => !knownMessageIds.has(e.gmailMessageId));

    // Lifecycle transitions beat plain evidence merging.
    const awaitingReview = match.status === 'likely' || match.status === 'needs_review';
    if (awaitingReview && candidate.status === 'ended') {
      return { action: 'mark_ended', existingId: match.id, candidate };
    }
    if (match.status === 'ended' && candidate.status !== 'ended' && newEvidence.length > 0) {
      return {
        action: 'reactivate',
        existingId: match.id,
        candidate: { ...candidate, evidence: newEvidence },
      };
    }

    if (newEvidence.length === 0) {
      return { action: 'skip', reason: 'duplicate', existingId: match.id };
    }
    return {
      action: 'update_evidence',
      existingId: match.id,
      candidate: { ...candidate, evidence: newEvidence },
    };
  });
}
