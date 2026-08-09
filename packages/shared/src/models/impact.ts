import { z } from 'zod';
import { Confidence, IsoDate, Millis } from './common';

export const ImpactStatus = z.enum([
  'active',
  /** User tapped "Not relevant" / feedback said it doesn't apply. */
  'dismissed',
  /** Change date passed or user acknowledged. Shown in History. */
  'resolved',
]);
export type ImpactStatus = z.infer<typeof ImpactStatus>;

export const ImpactFeedback = z.enum([
  'correct',
  'not_relevant',
  'wrong_plan',
  'wrong_company',
  'info_incorrect',
]);
export type ImpactFeedback = z.infer<typeof ImpactFeedback>;

/**
 * An Impact links one ChangeEvent to one affected user (via a Relationship)
 * and explains why. Stored at users/{uid}/impacts/{id}.
 */
export const ImpactSchema = z.object({
  id: z.string(),
  userId: z.string(),
  changeEventId: z.string(),
  relationshipId: z.string(),
  orgId: z.string(),
  productId: z.string().optional(),
  /** Denormalized for display without extra reads. */
  orgName: z.string(),
  productName: z.string().default(''),
  planName: z.string().default(''),
  /** Why this user is affected — plain language, references their own plan. */
  reason: z.string(),
  /** What it means for them, e.g. "Your expected cost increases about $120/year." */
  consequence: z.string(),
  /** Signed money delta per billing period, when calculable. */
  deltaAmount: z.number().optional(),
  deltaPeriod: z.enum(['weekly', 'monthly', 'quarterly', 'yearly', 'one_time']).optional(),
  /** Signed annualized delta, when calculable. */
  deltaAnnual: z.number().optional(),
  currency: z.string().optional(),
  effectiveDate: IsoDate.optional(),
  confidence: Confidence,
  /** 'deterministic' = pure rules; 'ai' = Gemini resolved an ambiguity. */
  matchMethod: z.enum(['deterministic', 'ai']),
  status: ImpactStatus.default('active'),
  feedback: ImpactFeedback.optional(),
  feedbackNote: z.string().optional(),
  feedbackAt: Millis.optional(),
  createdAt: Millis,
  updatedAt: Millis,
});
export type Impact = z.infer<typeof ImpactSchema>;
