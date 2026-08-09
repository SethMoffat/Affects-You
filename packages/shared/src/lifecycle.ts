import type { BillingPeriod } from './models/common';
import type { RelationshipEvidence } from './models/relationship';

/**
 * Subscription lifecycle assessment — the single source of truth for
 * "is this service still active, or did it end?"
 *
 * Used by the backend when merging freshly extracted candidates AND by the
 * app to classify already-stored relationships, so both always agree.
 *
 * Signals, strongest first:
 *   1. A cancellation/expiry email newer than every receipt → ended.
 *   2. A renewal date still in the future → active.
 *   3. Evidence much older than the billing cadence allows → ended (stale).
 * Defaults are conservative: when unsure, call it active.
 */

export type LifecycleState = 'active' | 'ended';

export interface LifecycleAssessment {
  state: LifecycleState;
  /** Present when state === 'ended'. */
  reason?: 'cancellation_email' | 'stale_evidence';
  /** Newest evidence timestamp (millis), when any evidence exists. */
  lastSeen?: number;
}

/**
 * How long after the last expected charge we allow silence before calling a
 * subscription lapsed. Deliberately generous — flagging a live service as
 * ended is worse than showing a dead one.
 */
const STALE_AFTER_MS: Record<BillingPeriod, number | undefined> = {
  weekly: 35 * 24 * 3_600_000, // ~5 missed cycles
  monthly: 90 * 24 * 3_600_000, // ~3 missed cycles
  quarterly: 200 * 24 * 3_600_000, // ~2 missed cycles
  yearly: undefined, // a 1-year scan window can't prove a yearly sub lapsed
  one_time: undefined, // purchases don't recur; never "stale"
  unknown: 120 * 24 * 3_600_000, // assume roughly monthly-ish, extra slack
};

const CANCELLATION_SUBJECT_RE =
  /cancel(l)?(ed|ation)|has (been )?ended|membership (has )?ended|subscription (has )?expired|sorry to see you go|we.?re sorry to see|goodbye|final invoice|your plan (has )?ended|closed your account/i;

/** Does one piece of evidence look like a cancellation confirmation? */
export function isCancellationEvidence(ev: RelationshipEvidence): boolean {
  if (ev.kind === 'cancellation') return true;
  if (ev.kind) return false; // extraction already classified it as something else
  // Fallback for evidence stored before `kind` existed: subject heuristic.
  // "Your trial has ended" usually means the PAID subscription just started —
  // never treat trial-related subjects as cancellations.
  if (ev.subject && /trial/i.test(ev.subject)) return false;
  return Boolean(ev.subject && CANCELLATION_SUBJECT_RE.test(ev.subject));
}

/**
 * Merge two evidence sets by gmailMessageId (stored + freshly extracted).
 * Fresh entries win on conflict — they carry the extracted `kind`.
 */
export function unionEvidence(
  stored: RelationshipEvidence[],
  fresh: RelationshipEvidence[],
): RelationshipEvidence[] {
  const byId = new Map<string, RelationshipEvidence>();
  for (const ev of stored) byId.set(ev.gmailMessageId, ev);
  for (const ev of fresh) byId.set(ev.gmailMessageId, ev);
  return [...byId.values()];
}

/**
 * How long an AI curation 'current' vouch is trusted before the deterministic
 * staleness heuristics take over again. The backend re-curates on a shorter
 * cadence, so a genuinely current subscription keeps a fresh vouch; a dead
 * one quietly loses it.
 */
export const CURATION_TRUST_MS = 30 * 24 * 3_600_000;

/** Evidence kinds that indicate money is actually moving. */
const BILLING_KINDS = new Set(['receipt', 'renewal_notice', 'price_change']);

/**
 * Did any billing email (receipt/renewal/price change) arrive within the
 * window? Used to veto AI "ended" verdicts — a model's judgment never beats a
 * receipt from three weeks ago.
 */
export function hasRecentBillingActivity(
  evidence: RelationshipEvidence[],
  now: number,
  windowMs: number,
): boolean {
  return evidence.some(
    (e) =>
      typeof e.messageDate === 'number' &&
      now - e.messageDate <= windowMs &&
      (e.kind ? BILLING_KINDS.has(e.kind) : !isCancellationEvidence(e)),
  );
}

export function assessLifecycle(args: {
  evidence: RelationshipEvidence[];
  billingPeriod: BillingPeriod;
  /** ISO date YYYY-MM-DD, when known. */
  renewalDate?: string;
  /** Clock injection for tests and purity. */
  now: number;
}): LifecycleAssessment {
  const { evidence, billingPeriod, renewalDate, now } = args;

  const dated = evidence.filter((e) => typeof e.messageDate === 'number');
  const lastSeen =
    dated.length > 0 ? Math.max(...dated.map((e) => e.messageDate as number)) : undefined;

  // Signal 1: newest cancellation beats older activity.
  const cancellations = dated.filter(isCancellationEvidence);
  if (cancellations.length > 0) {
    const newestCancellation = Math.max(...cancellations.map((e) => e.messageDate as number));
    const newestActivity = dated
      .filter((e) => !isCancellationEvidence(e))
      .map((e) => e.messageDate as number)
      .reduce((a, b) => Math.max(a, b), 0);
    if (newestCancellation >= newestActivity) {
      return { state: 'ended', reason: 'cancellation_email', ...(lastSeen ? { lastSeen } : {}) };
    }
    // Activity after the cancellation = resubscribed; fall through.
  }

  // Signal 2: a future renewal date means it's alive regardless of quiet inboxes.
  if (renewalDate) {
    const renewal = Date.parse(`${renewalDate}T00:00:00Z`);
    if (Number.isFinite(renewal) && renewal >= now) {
      return { state: 'active', ...(lastSeen ? { lastSeen } : {}) };
    }
  }

  // Signal 3: silence longer than the cadence allows.
  const staleAfter = STALE_AFTER_MS[billingPeriod];
  if (staleAfter !== undefined && lastSeen !== undefined && now - lastSeen > staleAfter) {
    return { state: 'ended', reason: 'stale_evidence', lastSeen };
  }

  return { state: 'active', ...(lastSeen !== undefined ? { lastSeen } : {}) };
}

/** Human copy for why something is shown as ended. */
export function lifecycleReasonLabel(assessment: LifecycleAssessment): string | undefined {
  if (assessment.state !== 'ended') return undefined;
  if (assessment.reason === 'cancellation_email') return 'Cancellation email found';
  if (assessment.lastSeen !== undefined) {
    const date = new Date(assessment.lastSeen);
    return `No billing emails since ${date.toLocaleDateString(undefined, {
      month: 'long',
      year: 'numeric',
    })}`;
  }
  return 'No recent billing activity';
}
