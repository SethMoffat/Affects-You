import { z } from 'zod';
import { Confidence, IsoDate } from '../models/common';

/**
 * Schema for Gemini's Gmail extraction output. One email in, at most a few
 * of these out. LLM output is NEVER trusted until it passes safeParse here;
 * failures are logged and dropped, not stored.
 */
export const ExtractedSubscriptionSchema = z.object({
  organization: z.string().trim().min(1),
  product: z.string().trim().default(''),
  plan: z.string().trim().default(''),
  price: z.number().nonnegative().nullish(),
  currency: z
    .string()
    .regex(/^[A-Za-z]{3}$/)
    .transform((s) => s.toUpperCase())
    .nullish(),
  billingPeriod: z
    .enum(['weekly', 'monthly', 'quarterly', 'yearly', 'one_time', 'unknown'])
    .default('unknown'),
  renewalDate: IsoDate.nullish(),
  /** What kind of email this was, so we can weight confidence and lifecycle. */
  emailType: z
    .enum([
      'receipt',
      'renewal_notice',
      'plan_confirmation',
      'price_change',
      'trial',
      'cancellation',
      'other',
    ])
    .default('other'),
  confidence: Confidence,
});
export type ExtractedSubscription = z.infer<typeof ExtractedSubscriptionSchema>;

export const ExtractionResultSchema = z.object({
  /** Empty array = the email is not about a paid consumer service. */
  subscriptions: z.array(ExtractedSubscriptionSchema).max(5),
});
export type ExtractionResult = z.infer<typeof ExtractionResultSchema>;

/**
 * Schema for Gemini's radar (change analysis) output. Mirrors ChangeDetails
 * plus event classification. Validated with safeParse; invalid output routes
 * the raw diff to admin review instead of creating a ChangeEvent.
 */
export const RadarAnalysisSchema = z.object({
  /** False when the diff is cosmetic/noise — nothing user-material changed. */
  isMaterial: z.boolean(),
  eventTypes: z
    .array(
      z.enum([
        'PRICE_CHANGE',
        'PLAN_CHANGE',
        'BILLING_CHANGE',
        'CANCELLATION_CHANGE',
        'FEATURE_ADDED',
        'FEATURE_REMOVED',
        'TERMS_CHANGE',
        'SERVICE_CHANGE',
      ]),
    )
    .default([]),
  summary: z.string().default(''),
  affectedPlans: z.array(z.string()).default([]),
  oldState: z.string().default(''),
  newState: z.string().default(''),
  oldPrices: z
    .array(
      z.object({
        plan: z.string(),
        price: z.number().nonnegative().nullish(),
        currency: z.string().nullish(),
        billingPeriod: z.enum(['weekly', 'monthly', 'quarterly', 'yearly', 'one_time']).nullish(),
      }),
    )
    .default([]),
  newPrices: z
    .array(
      z.object({
        plan: z.string(),
        price: z.number().nonnegative().nullish(),
        currency: z.string().nullish(),
        billingPeriod: z.enum(['weekly', 'monthly', 'quarterly', 'yearly', 'one_time']).nullish(),
      }),
    )
    .default([]),
  effectiveDate: IsoDate.nullish(),
  geography: z.array(z.string().length(2)).default([]),
  conditions: z.string().default(''),
  confidence: Confidence,
});
export type RadarAnalysis = z.infer<typeof RadarAnalysisSchema>;

/**
 * Schema for Gemini's impact-ambiguity resolution (used only when deterministic
 * matching cannot decide whether a change applies to a user's plan).
 */
export const ImpactResolutionSchema = z.object({
  applies: z.boolean(),
  reason: z.string().min(1),
  confidence: Confidence,
});
export type ImpactResolution = z.infer<typeof ImpactResolutionSchema>;

/**
 * Extract the first JSON object from raw model text (models sometimes wrap
 * JSON in markdown fences). Returns undefined rather than throwing.
 */
export function extractJson(raw: string): unknown | undefined {
  const trimmed = raw.trim();
  const unfenced = trimmed.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    return JSON.parse(unfenced);
  } catch {
    // Fall back to outermost-braces scan.
    const start = unfenced.indexOf('{');
    const end = unfenced.lastIndexOf('}');
    if (start === -1 || end <= start) return undefined;
    try {
      return JSON.parse(unfenced.slice(start, end + 1));
    } catch {
      return undefined;
    }
  }
}
