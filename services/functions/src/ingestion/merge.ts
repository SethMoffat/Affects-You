import {
  assessLifecycle,
  buildAliasIndex,
  domainKey,
  keySubsetOf,
  keysCompatible,
  normalizeKey,
  unionEvidence,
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
 *
 * Dedupe philosophy: the same real subscription arrives at many levels of
 * detail — "Netflix", "Netflix / Premium", "Netflix / Netflix / Premium".
 * Identity groups that are COMPATIBLE (same org; product/plan equal, empty,
 * or word-subset of each other) describe one subscription and are folded
 * together, with the most-supported group as canonical.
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
  /** Registrable official sender domains per orgId — cancellation trust anchor. */
  domainsByOrgId: Map<string, Set<string>>;
}

export function buildRegistryIndexes(
  orgs: Organization[],
  productsByOrg: Map<string, Product[]>,
): RegistryIndexes {
  const orgIndex = buildAliasIndex(
    orgs.map((o) => ({ id: o.id, canonicalName: o.name, keys: [o.name, ...o.aliases] })),
  );
  const domainsByOrgId = new Map<string, Set<string>>();
  for (const org of orgs) {
    domainsByOrgId.set(org.id, new Set((org.domains ?? []).map((d) => domainKey(d))));
  }
  const productByOrgAndKey = new Map<string, { id: string; name: string }>();
  for (const [orgId, products] of productsByOrg) {
    for (const p of products) {
      for (const key of [p.name, ...p.aliases]) {
        const k = `${orgId}:${normalizeKey(key)}`;
        if (!productByOrgAndKey.has(k)) productByOrgAndKey.set(k, { id: p.id, name: p.name });
      }
    }
  }
  return { orgIndex, productByOrgAndKey, domainsByOrgId };
}

/** Confidence ≥ this → 'likely'; below → 'needs_review'. */
export const LIKELY_CONFIDENCE = 0.85;

/** Non-empty identity segments beyond the org — how "specific" a name is. */
function specificity(productKey: string, planKey: string): number {
  return (productKey ? 1 : 0) + (planKey ? 1 : 0);
}

interface Group {
  orgKey: string;
  productKey: string;
  planKey: string;
  items: ExtractionWithEvidence[];
}

function groupIsCancellationOnly(g: Group): boolean {
  return g.items.every((i) => i.extraction.emailType === 'cancellation');
}

function newestDate(g: Group): number {
  return g.items.reduce((max, i) => Math.max(max, i.evidence.messageDate ?? 0), 0);
}

function groupPrices(g: Group): Set<number> {
  return new Set(
    g.items
      .map((i) => i.extraction.price)
      .filter((p): p is number => typeof p === 'number'),
  );
}

function pricesIntersect(a: Set<number>, b: Set<number>): boolean {
  return [...a].some((p) => b.has(p));
}

/** Resolve one extraction to normalized identity keys (org alias-resolved). */
function identityKeys(
  ex: ExtractedSubscription,
  registry: RegistryIndexes,
): { orgKey: string; productKey: string; planKey: string } | undefined {
  const orgKeyRaw = normalizeKey(ex.organization);
  if (!orgKeyRaw) return undefined;
  const resolvedOrg = registry.orgIndex.get(orgKeyRaw);
  const orgKey = resolvedOrg ? normalizeKey(resolvedOrg.canonicalName) : orgKeyRaw;
  let productKey = normalizeKey(ex.product);
  // Canonicalize product aliases so "CC All Apps" and "Creative Cloud" land
  // in the same identity group.
  if (resolvedOrg && productKey) {
    const resolvedProduct = registry.productByOrgAndKey.get(`${resolvedOrg.id}:${productKey}`);
    if (resolvedProduct) productKey = normalizeKey(resolvedProduct.name);
  }
  // "Netflix / Netflix" — a product that just repeats the company adds no
  // information and splinters identity. Treat it as absent.
  if (productKey === orgKey) productKey = '';
  const planKey = normalizeKey(ex.plan);
  return { orgKey, productKey, planKey };
}

/**
 * Directional: group `g` may fold into host `h` only when EVERY identity
 * slot of `g` is equal to, empty, or a word-subset of the same slot in `h`.
 * Folding never loses name information, and a slot with content the host
 * lacks ("kindle unlimited" product vs "audible premium plus" plan) blocks
 * the fold entirely.
 */
function groupFoldsInto(g: Group, h: Group): boolean {
  return (
    g.orgKey === h.orgKey &&
    keySubsetOf(g.productKey, h.productKey) &&
    keySubsetOf(g.planKey, h.planKey)
  );
}

/** Detail order: more identity words = processed (and hosted) first. */
function detail(g: Group): number {
  return (
    specificity(g.productKey, g.planKey) * 100 +
    g.productKey.split(' ').filter(Boolean).length +
    g.planKey.split(' ').filter(Boolean).length
  );
}

/**
 * Fold name-variant groups together so one real subscription yields one
 * candidate. Strictly upward (generic → detailed) and only when the target
 * is UNAMBIGUOUS: a generic group with two mutually-incompatible detailed
 * siblings (org receipts vs "Game Pass Ultimate" + "Live Gold") stands
 * alone rather than guessing — the curation pass can merge it later with
 * full context, but a wrong deterministic merge could never be unmade.
 */
function consolidateGroups(groups: Group[]): Group[] {
  const remaining = [...groups];
  let folded = true;
  while (folded) {
    folded = false;
    // Most-detailed first so chains resolve bottom-up ("Premium" folds into
    // "Premium Duo" before the generic group looks for its single host).
    const order = [...remaining].sort((a, b) => detail(b) - detail(a));
    for (const group of order) {
      if (!remaining.includes(group)) continue; // already folded away
      const hosts = remaining.filter(
        (other) =>
          other !== group &&
          // Never fold real activity INTO a cancellation-only group.
          !groupIsCancellationOnly(other) &&
          groupFoldsInto(group, other),
      );
      if (hosts.length === 0) continue;
      const myPrices = groupPrices(group);
      let target: Group | undefined;
      if (hosts.length === 1) {
        target = hosts[0];
        // Price veto: a strictly-subset PLAN name with a completely different
        // price is a different plan, not a name variant — "Standard" at
        // $15.49 must not fold into "Standard with ads" at $6.99.
        if (
          target &&
          group.planKey !== '' &&
          group.planKey !== target.planKey &&
          myPrices.size > 0
        ) {
          const hostPrices = groupPrices(target);
          if (hostPrices.size > 0 && !pricesIntersect(myPrices, hostPrices)) {
            target = undefined;
          }
        }
      } else {
        // Several eligible hosts are fine when they all fold into one of
        // them anyway (name variants of one subscription)…
        const terminals = hosts.filter((h) =>
          hosts.every((o) => o === h || groupFoldsInto(o, h)),
        );
        target = terminals.sort(
          (a, b) => b.items.length - a.items.length || newestDate(b) - newestDate(a),
        )[0];
        // …or when the group's own PRICE names exactly one of them:
        // "Premium" receipts at $11.99 belong to Premium Individual ($11.99),
        // not Premium Duo ($16.99).
        if (!target && myPrices.size > 0) {
          const byPrice = hosts.filter((h) => pricesIntersect(myPrices, groupPrices(h)));
          if (byPrice.length === 1) target = byPrice[0];
        }
      }
      if (!target) continue;
      target.items.push(...group.items);
      remaining.splice(remaining.indexOf(group), 1);
      folded = true;
    }
  }
  return remaining;
}

/**
 * P1-5 guard: a cancellation is lifecycle evidence with the power to silence
 * a user's monitoring — so its SENDER must actually be the organization it
 * claims to cancel. Registry orgs: strict registrable-domain match against
 * official domains. Unregistered orgs: the sender domain must name the org
 * ("fastmail.com" for Fastmail). Anything else — including a missing sender
 * domain — is treated as an ordinary email, never as a cancellation.
 */
function cancellationSenderTrusted(
  item: ExtractionWithEvidence,
  registry: RegistryIndexes,
): boolean {
  const sender = item.evidence.senderDomain;
  if (!sender) return false;
  const senderKey = domainKey(sender);
  const resolvedOrg = registry.orgIndex.get(normalizeKey(item.extraction.organization));
  if (resolvedOrg) {
    const domains = registry.domainsByOrgId.get(resolvedOrg.id);
    if (domains && domains.size > 0) return domains.has(senderKey);
  }
  const orgKey = resolvedOrg
    ? normalizeKey(resolvedOrg.canonicalName)
    : normalizeKey(item.extraction.organization);
  const root = senderKey.split('.')[0] ?? '';
  if (!root || !orgKey) return false;
  const squashed = orgKey.replace(/\s/g, '');
  return orgKey.split(' ').includes(root) || squashed.includes(root) || root.includes(squashed);
}

/**
 * Group extractions by logical identity (org+product+plan), fold compatible
 * groups, and merge each into one candidate: newest renewal date,
 * most-supported price, max confidence, deduped evidence.
 */
export function mergeExtractions(
  rawItems: ExtractionWithEvidence[],
  registry: RegistryIndexes,
  /** Clock injection — lifecycle staleness is judged against this. */
  nowMs: number,
): RelationshipCandidate[] {
  // Untrusted-sender cancellations are demoted to 'other' BEFORE any
  // grouping/folding/lifecycle logic sees them, so a forged email can
  // never end a real subscription (P1-5).
  const items = rawItems.map((item) =>
    item.extraction.emailType === 'cancellation' && !cancellationSenderTrusted(item, registry)
      ? { ...item, extraction: { ...item.extraction, emailType: 'other' as const } }
      : item,
  );

  const groupsByKey = new Map<string, Group>();

  for (const item of items) {
    const keys = identityKeys(item.extraction, registry);
    if (!keys) continue;
    const groupKey = `${keys.orgKey}|${keys.productKey}|${keys.planKey}`;
    const group = groupsByKey.get(groupKey) ?? { ...keys, items: [] };
    group.items.push(item);
    groupsByKey.set(groupKey, group);
  }

  const groups = consolidateGroups([...groupsByKey.values()]);
  const candidates: RelationshipCandidate[] = [];

  for (const group of groups) {
    // Sort newest-first so display fields prefer the freshest email — but
    // never let a folded-in cancellation (often missing plan/product names)
    // define the candidate's identity or display fields.
    const sorted = [...group.items].sort(
      (a, b) => (b.evidence.messageDate ?? 0) - (a.evidence.messageDate ?? 0),
    );
    // Display names come from the freshest item that carries the group's own
    // identity — folded-in generic receipts must not blank out the plan name.
    const matchesGroupIdentity = (i: ExtractionWithEvidence): boolean => {
      const keys = identityKeys(i.extraction, registry);
      return (
        keys !== undefined && keys.productKey === group.productKey && keys.planKey === group.planKey
      );
    };
    const newest =
      sorted.find((i) => i.extraction.emailType !== 'cancellation' && matchesGroupIdentity(i)) ??
      sorted.find((i) => i.extraction.emailType !== 'cancellation') ??
      sorted[0]!;
    const ex = newest.extraction;

    const resolvedOrg = registry.orgIndex.get(normalizeKey(ex.organization));
    const orgName = resolvedOrg?.canonicalName ?? ex.organization;
    const resolvedProduct = resolvedOrg
      ? registry.productByOrgAndKey.get(`${resolvedOrg.id}:${group.productKey}`)
      : undefined;
    const productName = group.productKey ? (resolvedProduct?.name ?? ex.product) : '';
    const planName = group.planKey ? ex.plan : '';

    // Price and currency must come from the SAME email — the freshest one
    // that quotes an amount — or a EUR price ends up labeled USD.
    const priced = sorted.find((i) => typeof i.extraction.price === 'number');
    const price = priced?.extraction.price ?? undefined;
    const currency = priced?.extraction.currency ?? ex.currency ?? 'USD';

    const renewalDates = sorted
      .map((i) => i.extraction.renewalDate)
      .filter((d): d is string => typeof d === 'string')
      .sort();
    const renewalDate = renewalDates.length > 0 ? renewalDates[renewalDates.length - 1] : undefined;

    // Evidence carries the email kind so lifecycle stays derivable later.
    // Deduped by message id — one email extracting two name variants of the
    // same subscription must not count as two pieces of evidence.
    const evidenceById = new Map<string, RelationshipEvidence>();
    for (const i of sorted) {
      if (!evidenceById.has(i.evidence.gmailMessageId)) {
        evidenceById.set(i.evidence.gmailMessageId, {
          ...i.evidence,
          kind: i.extraction.emailType,
        });
      }
    }
    const evidence = [...evidenceById.values()];

    const confidence = Math.max(...sorted.map((i) => i.extraction.confidence));
    // Multiple independent EMAILS supporting the same relationship raise
    // trust — several extractions from one email do not.
    const boosted = Math.min(1, confidence + (evidence.length > 1 ? 0.05 : 0));

    const billingPeriods = sorted
      .map((i) => i.extraction.billingPeriod)
      .filter((b) => b !== 'unknown');
    const billingPeriod = billingPeriods[0] ?? 'unknown';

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
      productName,
      planName,
      orgKey: group.orgKey,
      productKey: group.productKey,
      planKey: group.planKey,
      ...(price !== undefined ? { price } : {}),
      currency,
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

/** Fields a fresh, more specific candidate may upgrade on a machine-owned doc. */
export interface IdentityPatch {
  productName?: string;
  planName?: string;
  productKey?: string;
  planKey?: string;
  price?: number;
  billingPeriod?: ExtractedSubscription['billingPeriod'];
  renewalDate?: string;
}

export type CandidateDecision =
  | { action: 'create'; candidate: RelationshipCandidate }
  | {
      action: 'update_evidence';
      existingId: string;
      candidate: RelationshipCandidate;
      /** Present when the candidate sharpens a machine-owned doc's identity. */
      patch?: IdentityPatch;
    }
  | { action: 'skip'; reason: 'duplicate' | 'rejected_tombstone'; existingId: string }
  /** Existing likely/needs_review candidate now looks ended — quiet demotion. */
  | { action: 'mark_ended'; existingId: string; candidate: RelationshipCandidate }
  /** Existing 'ended' relationship has fresh activity — resurface for review. */
  | { action: 'reactivate'; existingId: string; candidate: RelationshipCandidate };

const MACHINE_STATUSES = new Set(['likely', 'needs_review', 'ended']);

/** Statuses the pipeline may restructure; user-decided ones it may not. */
export function isMachineOwned(status: Relationship['status']): boolean {
  return MACHINE_STATUSES.has(status);
}

/**
 * Docs written by the pre-consolidation algorithm may carry a product that
 * just repeats the org ("Netflix / Netflix"); compare them as if it were
 * empty so they still match and consolidate with their clean siblings.
 */
function relProductKey(rel: Relationship): string {
  return rel.productKey === rel.orgKey ? '' : rel.productKey;
}

function relCompatibleWith(rel: Relationship, candidate: RelationshipCandidate): boolean {
  return (
    rel.orgKey === candidate.orgKey &&
    keysCompatible(relProductKey(rel), candidate.productKey) &&
    keysCompatible(rel.planKey, candidate.planKey)
  );
}

/** Are two stored docs name-variants of the same subscription (either direction)? */
function relsMutuallyCompatible(a: Relationship, b: Relationship): boolean {
  return (
    a.orgKey === b.orgKey &&
    keysCompatible(relProductKey(a), relProductKey(b)) &&
    keysCompatible(a.planKey, b.planKey)
  );
}

/** Build the identity-sharpening patch a candidate offers a machine doc. */
function buildIdentityPatch(
  match: Relationship,
  candidate: RelationshipCandidate,
): IdentityPatch | undefined {
  if (!isMachineOwned(match.status)) return undefined;
  const patch: IdentityPatch = {};
  if (
    specificity(candidate.productKey, candidate.planKey) >
    specificity(relProductKey(match), match.planKey)
  ) {
    patch.productName = candidate.productName;
    patch.planName = candidate.planName;
    patch.productKey = candidate.productKey;
    patch.planKey = candidate.planKey;
  }
  if (candidate.price !== undefined && candidate.price !== match.price) {
    patch.price = candidate.price;
  }
  if (candidate.billingPeriod !== 'unknown' && match.billingPeriod === 'unknown') {
    patch.billingPeriod = candidate.billingPeriod;
  }
  if (candidate.renewalDate && (!match.renewalDate || candidate.renewalDate > match.renewalDate)) {
    patch.renewalDate = candidate.renewalDate;
  }
  return Object.keys(patch).length > 0 ? patch : undefined;
}

/**
 * Diff candidates against the user's existing relationships.
 * - Matching is compatibility-based, not exact: a "Netflix / Premium"
 *   candidate updates a stored generic "Netflix" doc instead of creating a
 *   double. Exact identity still wins over merely-compatible matches.
 * - Same identity + existing rejected → skip (tombstone honored; a rejected
 *   specific variant also tombstones its generic twin).
 * - Lifecycle transitions are judged over the UNION of stored + fresh
 *   evidence, never over one scan batch alone. User-decided states
 *   (confirmed/paused) are never auto-changed.
 * - New identity → create.
 */
export function decideCandidates(
  candidates: RelationshipCandidate[],
  existing: Relationship[],
  /** Clock injection — lifecycle over union evidence is judged against this. */
  nowMs: number,
): CandidateDecision[] {
  // A stored doc can host at most one non-exact candidate per scan — two
  // genuinely different plans must not both rewrite the same generic doc.
  const claimed = new Set<string>();

  return candidates.map((candidate) => {
    const identity = `${candidate.orgKey}|${candidate.productKey}|${candidate.planKey}`;
    const matches = existing.filter((rel) => relCompatibleWith(rel, candidate));
    const statusRank = (rel: Relationship): number =>
      rel.status === 'confirmed' || rel.status === 'paused' ? 2 : rel.status === 'rejected' ? 0 : 1;
    const isExact = (rel: Relationship): boolean =>
      `${rel.orgKey}|${relProductKey(rel)}|${rel.planKey}` === identity;
    const eligible = matches.filter((rel) => isExact(rel) || !claimed.has(rel.id));

    // Ambiguity guard: a generic candidate (e.g. an org-level cancellation)
    // that compatibly matches SEVERAL stored docs which are NOT name-variants
    // of each other must not pick one and mutate it — it stands alone.
    const nonExact = eligible.filter((rel) => !isExact(rel));
    const ambiguous =
      !eligible.some(isExact) &&
      nonExact.length > 1 &&
      nonExact.some((a) => nonExact.some((b) => a !== b && !relsMutuallyCompatible(a, b)));
    if (ambiguous) return { action: 'create', candidate };

    const match = eligible.sort(
      (a, b) =>
        statusRank(b) - statusRank(a) ||
        Number(isExact(b)) - Number(isExact(a)) ||
        specificity(relProductKey(b), b.planKey) - specificity(relProductKey(a), a.planKey) ||
        b.updatedAt - a.updatedAt,
    )[0];

    if (!match) return { action: 'create', candidate };
    if (match.status === 'rejected') {
      // Tombstones host any number of candidates — never "claimed", or a
      // second compatible candidate would resurrect the rejected identity.
      return { action: 'skip', reason: 'rejected_tombstone', existingId: match.id };
    }
    if (!isExact(match)) claimed.add(match.id);

    const knownMessageIds = new Set(match.evidence.map((e) => e.gmailMessageId));
    const newEvidence = candidate.evidence.filter((e) => !knownMessageIds.has(e.gmailMessageId));

    // Lifecycle over EVERYTHING we know, not just this batch. The stored
    // doc's accumulated knowledge wins ties: a partial-rescan candidate built
    // from old emails must not shadow the doc's cadence or newer renewal
    // date and trigger a wrongful demotion.
    const renewalDates = [candidate.renewalDate, match.renewalDate].filter(
      (d): d is string => typeof d === 'string',
    );
    const latestRenewal = renewalDates.sort()[renewalDates.length - 1];
    const combined = assessLifecycle({
      evidence: unionEvidence(match.evidence, candidate.evidence),
      billingPeriod:
        match.billingPeriod !== 'unknown' ? match.billingPeriod : candidate.billingPeriod,
      ...(latestRenewal ? { renewalDate: latestRenewal } : {}),
      now: nowMs,
    });

    const awaitingReview = match.status === 'likely' || match.status === 'needs_review';
    if (awaitingReview && combined.state === 'ended') {
      return {
        action: 'mark_ended',
        existingId: match.id,
        candidate: { ...candidate, evidence: newEvidence },
      };
    }
    if (match.status === 'ended' && combined.state === 'active') {
      return {
        action: 'reactivate',
        existingId: match.id,
        candidate: { ...candidate, evidence: newEvidence },
      };
    }

    const patch = buildIdentityPatch(match, candidate);
    if (newEvidence.length === 0 && !patch) {
      return { action: 'skip', reason: 'duplicate', existingId: match.id };
    }
    return {
      action: 'update_evidence',
      existingId: match.id,
      candidate: { ...candidate, evidence: newEvidence },
      ...(patch ? { patch } : {}),
    };
  });
}

/**
 * One stored duplicate to absorb into a compatible stored host.
 * Evidence is unioned from the LIVE docs at apply time (transactionally),
 * so these instructions stay valid even when applied in sequence.
 */
export interface ExistingMerge {
  hostId: string;
  dupId: string;
}

/**
 * Find stored relationships that are duplicates of each other — the same
 * org with compatible product/plan at different levels of detail — and plan
 * their consolidation. Only machine-owned docs (likely/needs_review/ended)
 * are ever absorbed; user-decided docs can only RECEIVE evidence. A machine
 * duplicate of a rejected doc is absorbed into the tombstone (i.e. it
 * disappears, honoring the user's "not mine").
 */
export function consolidateExisting(existing: Relationship[]): ExistingMerge[] {
  const merges: ExistingMerge[] = [];
  const absorbed = new Set<string>();

  // Directional, like group folding: the duplicate's name must carry no
  // information the host's lacks. A doc whose product just repeats the org
  // (legacy naming) is compared as if the product were empty, so it can
  // fold into its clean twin.
  const foldsInto = (dup: Relationship, host: Relationship): boolean =>
    dup.orgKey === host.orgKey &&
    keySubsetOf(relProductKey(dup), relProductKey(host)) &&
    keySubsetOf(dup.planKey, host.planKey);

  const machineDocs = existing
    .filter((r) => isMachineOwned(r.status))
    .sort(
      (a, b) =>
        specificity(relProductKey(a), a.planKey) - specificity(relProductKey(b), b.planKey) ||
        a.evidence.length - b.evidence.length ||
        a.updatedAt - b.updatedAt,
    );

  for (const dup of machineDocs) {
    if (absorbed.has(dup.id)) continue;
    const hosts = existing.filter(
      (host) => host.id !== dup.id && !absorbed.has(host.id) && foldsInto(dup, host),
    );
    if (hosts.length === 0) continue;

    // Ambiguous destination (two mutually-incompatible more-detailed
    // siblings) → leave the doc alone; merging into the wrong one deletes
    // real data. Several hosts are fine when they're name-variants of each
    // other anyway, or when the duplicate's own PRICE names exactly one.
    let host: Relationship | undefined;
    if (hosts.length === 1) {
      host = hosts[0];
    } else {
      const mutuallyVariant = hosts.every((a) =>
        hosts.every((b) => a === b || relsMutuallyCompatible(a, b)),
      );
      if (mutuallyVariant) {
        const rank = (r: Relationship): number =>
          r.status === 'confirmed' || r.status === 'paused' ? 2 : isMachineOwned(r.status) ? 1 : 0;
        host = hosts.sort(
          (a, b) =>
            rank(b) - rank(a) ||
            specificity(relProductKey(b), b.planKey) - specificity(relProductKey(a), a.planKey) ||
            b.evidence.length - a.evidence.length ||
            b.updatedAt - a.updatedAt,
        )[0];
      } else if (dup.price !== undefined) {
        const byPrice = hosts.filter((h) => h.price === dup.price);
        if (byPrice.length === 1) host = byPrice[0];
      }
    }
    if (!host) continue;

    merges.push({ hostId: host.id, dupId: dup.id });
    absorbed.add(dup.id);
  }

  return merges;
}
