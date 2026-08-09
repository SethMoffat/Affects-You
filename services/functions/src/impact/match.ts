import {
  annualize,
  formatMoney,
  normalizeKey,
  round2,
  type BillingPeriod,
  type ChangeEvent,
  type PlanPrice,
  type Relationship,
} from '@affects-you/shared';

/**
 * Deterministic Impact matching — the core product logic.
 *
 * Candidates arrive ALREADY narrowed by database queries (orgId/orgKey +
 * active status). This module decides, per relationship, whether the change
 * applies — by rules wherever possible. Only genuinely ambiguous cases are
 * marked for AI resolution; nothing here calls a model.
 */

export interface PlanAliasMap {
  /** normalized plan key -> canonical plan key, from the registry. */
  aliases: Map<string, string>;
}

export type MatchVerdict =
  | { decision: 'applies'; reason: string; confidence: number }
  | { decision: 'not_applicable'; reason: string }
  | { decision: 'ambiguous'; reason: string };

/** Normalize an event's affected-plan names through registry aliases. */
export function normalizedAffectedPlans(event: ChangeEvent, planAliases?: PlanAliasMap): string[] {
  return event.details.affectedPlans
    .map((p) => {
      const key = normalizeKey(p);
      return planAliases?.aliases.get(key) ?? key;
    })
    .filter((k) => k.length > 0);
}

export function matchRelationship(
  event: ChangeEvent,
  relationship: Relationship,
  opts: {
    userCountry?: string;
    planAliases?: PlanAliasMap;
    /** Normalized product key(s) for the event's product, incl. aliases. */
    eventProductKeys?: string[];
  } = {},
): MatchVerdict {
  // Watch state: only confirmed/likely relationships produce impacts.
  if (relationship.status !== 'confirmed' && relationship.status !== 'likely') {
    return { decision: 'not_applicable', reason: 'Relationship is not actively watched.' };
  }

  // Product scope. A product-scoped event applies to relationships on the
  // same product (matched by registry id or normalized name). Relationships
  // that don't record a product are covered for org-wide event types and
  // ambiguous otherwise.
  if (event.productId) {
    const idMatch = relationship.productId === event.productId;
    const keyMatch =
      relationship.productKey.length > 0 &&
      (opts.eventProductKeys ?? []).includes(relationship.productKey);

    if (!idMatch && !keyMatch) {
      if (relationship.productId || relationship.productKey) {
        return {
          decision: 'not_applicable',
          reason: 'The change is for a different product than the one you use.',
        };
      }
      const orgWide = event.eventTypes.every(
        (t) => t === 'TERMS_CHANGE' || t === 'SERVICE_CHANGE' || t === 'BILLING_CHANGE',
      );
      if (!orgWide) {
        return {
          decision: 'ambiguous',
          reason:
            'We know you pay this company, but not which product — the change is product-specific.',
        };
      }
    }
  }

  // Plan scope.
  const affectedPlans = normalizedAffectedPlans(event, opts.planAliases);
  let planConfidence = 1;
  let planReason = '';

  if (affectedPlans.length > 0) {
    const relPlanKey = relationship.planKey
      ? (opts.planAliases?.aliases.get(relationship.planKey) ?? relationship.planKey)
      : '';
    if (!relPlanKey) {
      return {
        decision: 'ambiguous',
        reason: `The change affects specific plans (${event.details.affectedPlans.join(', ')}) and we don't know which plan you're on.`,
      };
    }
    if (!affectedPlans.includes(relPlanKey)) {
      return {
        decision: 'not_applicable',
        reason: `Your plan (${relationship.planName}) is not among the affected plans.`,
      };
    }
    planReason = `your ${relationship.planName} plan is one of the affected plans`;
  } else {
    planReason = 'the change applies to all plans';
  }

  // Geography scope.
  const geo = event.details.geography;
  if (geo.length > 0) {
    const country = relationship.country ?? opts.userCountry;
    if (!country) {
      // Unknown country + geo-limited change: keep the impact (in-app) but
      // depress confidence below the push/email threshold — conservative.
      planConfidence *= 0.55;
      planReason += '; the change is region-specific and we could not confirm your region';
    } else if (!geo.includes(country)) {
      return {
        decision: 'not_applicable',
        reason: `The change applies in ${geo.join(', ')} but your service is in ${country}.`,
      };
    } else {
      planReason += `; it applies in your region (${country})`;
    }
  }

  // Conditions that exclude existing customers: rules can't verify tenure,
  // so route through AI resolution instead of alerting everyone on the plan.
  if (event.details.conditions && EXCLUDES_EXISTING_RE.test(event.details.conditions)) {
    return {
      decision: 'ambiguous',
      reason:
        'The change appears to apply only to new customers — needs a judgment call on whether an existing subscription is affected.',
    };
  }

  return {
    decision: 'applies',
    reason: planReason,
    confidence: round2(planConfidence * event.confidence),
  };
}

/** Condition phrasings that exempt existing subscribers from a change. */
const EXCLUDES_EXISTING_RE =
  /new (customer|subscriber|signup|member|user)s? only|only (for|to|applies to) new|existing (customer|subscriber|member|user)s? (keep|are (not |un)affected|will not|won.?t|retain)/i;

export interface FinancialDelta {
  deltaAmount: number;
  deltaPeriod: Exclude<BillingPeriod, 'unknown'>;
  deltaAnnual?: number;
  currency: string;
}

/** Pick the price entry matching the relationship's plan, or a lone entry. */
function priceFor(
  prices: PlanPrice[],
  planKey: string,
  planAliases?: PlanAliasMap,
): PlanPrice | undefined {
  if (prices.length === 0) return undefined;
  const resolve = (k: string): string => planAliases?.aliases.get(k) ?? k;
  const byPlan = prices.find(
    (p) => resolve(normalizeKey(p.plan)) === planKey && p.price !== undefined,
  );
  if (byPlan) return byPlan;
  const priced = prices.filter((p) => p.price !== undefined);
  // A single UNATTRIBUTED price entry applies when the event isn't split
  // across plans. A price named for a different plan never does.
  if (priced.length === 1 && normalizeKey(priced[0]!.plan) === '') {
    return priced[0];
  }
  return undefined;
}

/**
 * Compute the user's expected money delta, when calculable.
 * Falls back to the relationship's own recorded price as the "old" price.
 * Plan names are resolved through registry aliases on BOTH sides — a user on
 * "Premium" must match a price sheet that says "Premium Individual".
 */
export function computeDelta(
  event: ChangeEvent,
  relationship: Relationship,
  planAliases?: PlanAliasMap,
): FinancialDelta | undefined {
  const planKey = planAliases?.aliases.get(relationship.planKey) ?? relationship.planKey;
  let newPrice = priceFor(event.details.newPrices, planKey, planAliases);
  // Variant fallback: the user's "Premium" against a sheet that lists
  // "Premium Individual"/"Premium Duo"/… — pick the sheet row whose OLD
  // price equals what the user actually pays, when exactly one does.
  if ((!newPrice || newPrice.price === undefined) && planKey && relationship.price !== undefined) {
    const candidates = event.details.newPrices.filter((p) => {
      const entryKey = normalizeKey(p.plan);
      if (p.price === undefined || !entryKey) return false;
      const compatible =
        entryKey.includes(planKey) &&
        planKey.split(' ').every((w) => entryKey.split(' ').includes(w));
      if (!compatible) return false;
      const oldTwin = event.details.oldPrices.find((o) => normalizeKey(o.plan) === entryKey);
      return oldTwin?.price === relationship.price;
    });
    if (candidates.length === 1) newPrice = candidates[0];
  }
  if (!newPrice || newPrice.price === undefined) return undefined;

  const newEntryKey = normalizeKey(newPrice.plan) || planKey;
  const oldEntry =
    priceFor(event.details.oldPrices, newEntryKey, planAliases) ??
    priceFor(event.details.oldPrices, planKey, planAliases);
  const period: Exclude<BillingPeriod, 'unknown'> =
    newPrice.billingPeriod ??
    (relationship.billingPeriod !== 'unknown' ? relationship.billingPeriod : 'monthly');

  let oldAmount: number | undefined = oldEntry?.price;
  const currency = newPrice.currency ?? relationship.currency;

  if (oldAmount === undefined) {
    // Fall back to what the user currently pays, if periods line up.
    if (
      relationship.price !== undefined &&
      (relationship.billingPeriod === period || relationship.billingPeriod === 'unknown') &&
      relationship.currency === currency
    ) {
      oldAmount = relationship.price;
    }
  }
  if (oldAmount === undefined) return undefined;

  const deltaAmount = round2(newPrice.price - oldAmount);
  if (deltaAmount === 0) return undefined;

  const annual = annualize(deltaAmount, period);
  return {
    deltaAmount,
    deltaPeriod: period,
    ...(annual !== undefined ? { deltaAnnual: annual } : {}),
    currency,
  };
}

const PERIOD_WORD: Record<string, string> = {
  weekly: 'week',
  monthly: 'month',
  quarterly: 'quarter',
  yearly: 'year',
  one_time: 'one-time',
};

/** Compose the user-facing reason + consequence copy. */
export function composeImpactCopy(
  event: ChangeEvent,
  relationship: Relationship,
  verdict: { reason: string },
  delta?: FinancialDelta,
): { reason: string; consequence: string } {
  const what = [relationship.productName || relationship.orgName, relationship.planName]
    .filter(Boolean)
    .join(' ');

  const renewsAfter =
    relationship.renewalDate &&
    event.details.effectiveDate &&
    relationship.renewalDate >= event.details.effectiveDate;

  const reasonParts = [`You subscribe to ${what}`];
  if (verdict.reason) reasonParts.push(verdict.reason);
  if (renewsAfter) {
    reasonParts.push(
      `your subscription appears to renew after the change takes effect on ${event.details.effectiveDate}`,
    );
  }
  const reason = `${reasonParts.join('; ')}.`;

  let consequence: string;
  if (delta) {
    const direction = delta.deltaAmount > 0 ? 'increases' : 'decreases';
    const perPeriod = `${formatMoney(Math.abs(delta.deltaAmount), delta.currency)}/${PERIOD_WORD[delta.deltaPeriod] ?? delta.deltaPeriod}`;
    consequence =
      delta.deltaAnnual !== undefined && delta.deltaPeriod !== 'yearly'
        ? `Your expected cost ${direction} about ${perPeriod} (${formatMoney(Math.abs(delta.deltaAnnual), delta.currency)}/year).`
        : `Your expected cost ${direction} about ${perPeriod}.`;
  } else if (event.eventTypes.includes('CANCELLATION_CHANGE')) {
    consequence =
      'How you can cancel this service is changing — worth a look before your next renewal.';
  } else if (event.eventTypes.includes('TERMS_CHANGE')) {
    consequence = 'The terms that govern your service are changing.';
  } else if (event.eventTypes.includes('FEATURE_REMOVED')) {
    consequence = 'Something included in your plan is being removed or reduced.';
  } else if (event.eventTypes.includes('FEATURE_ADDED')) {
    consequence = 'Your plan is gaining something new — no action needed.';
  } else {
    consequence = 'This change affects the service you pay for.';
  }

  return { reason, consequence };
}
