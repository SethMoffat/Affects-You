import { z } from 'zod';
import { Confidence, CountryCode, IsoDate, Millis } from './common';

export const ChangeEventType = z.enum([
  'PRICE_CHANGE',
  'PLAN_CHANGE',
  'BILLING_CHANGE',
  'CANCELLATION_CHANGE',
  'FEATURE_ADDED',
  'FEATURE_REMOVED',
  'TERMS_CHANGE',
  'SERVICE_CHANGE',
]);
export type ChangeEventType = z.infer<typeof ChangeEventType>;

/** A price point attached to a specific plan, before or after the change. */
export const PlanPriceSchema = z.object({
  plan: z.string(),
  price: z.number().nonnegative().optional(),
  currency: z.string().optional(),
  billingPeriod: z.enum(['weekly', 'monthly', 'quarterly', 'yearly', 'one_time']).optional(),
});
export type PlanPrice = z.infer<typeof PlanPriceSchema>;

/**
 * The structured description of what changed. This is the schema Gemini's
 * radar analysis must satisfy — anything that fails validation is discarded
 * and routed to admin review, never trusted.
 */
export const ChangeDetailsSchema = z.object({
  /** Plan names affected; empty = applies to all plans / not plan-specific. */
  affectedPlans: z.array(z.string()).default([]),
  /** Prose description of the previous state. */
  oldState: z.string().default(''),
  /** Prose description of the new state. */
  newState: z.string().default(''),
  /** Structured prices when the change is a price change. */
  oldPrices: z.array(PlanPriceSchema).default([]),
  newPrices: z.array(PlanPriceSchema).default([]),
  effectiveDate: IsoDate.optional(),
  /** Countries the change applies to; empty = global. */
  geography: z.array(CountryCode).default([]),
  /** Conditions/caveats, e.g. "existing subscribers only after renewal". */
  conditions: z.string().default(''),
});
export type ChangeDetails = z.infer<typeof ChangeDetailsSchema>;

export const ChangeEventStatus = z.enum([
  /** Confidence below auto-threshold — held for admin review, no user impact yet. */
  'pending_review',
  /** High confidence, or admin approved — flows into the Impact Engine. */
  'confirmed',
  /** Admin rejected (false positive). */
  'rejected',
]);
export type ChangeEventStatus = z.infer<typeof ChangeEventStatus>;

export const ChangeEventSchema = z.object({
  id: z.string(),
  sourceId: z.string(),
  orgId: z.string(),
  productId: z.string().optional(),
  detectedAt: Millis,
  eventTypes: z.array(ChangeEventType).min(1),
  /** One-sentence plain-language summary. */
  summary: z.string(),
  details: ChangeDetailsSchema,
  confidence: Confidence,
  status: ChangeEventStatus,
  /** Snapshot lineage for auditability. */
  prevSnapshotId: z.string().optional(),
  newSnapshotId: z.string(),
  /** The changed-sections text that was sent to the model (small, for audit). */
  diffExcerpt: z.string().default(''),
  /** Model identifier used for analysis, e.g. "gemini-2.5-flash". */
  model: z.string().default(''),
  /** Set once the Impact Engine has fanned this event out. Idempotency guard. */
  impactsProcessedAt: Millis.optional(),
  createdAt: Millis,
  updatedAt: Millis,
});
export type ChangeEvent = z.infer<typeof ChangeEventSchema>;
