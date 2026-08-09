import { z } from 'zod';
import { BillingPeriod, Confidence, CountryCode, IsoDate, Millis, NonEmptyString } from './common';

export const RelationshipStatus = z.enum([
  /** User approved, or extraction confidence was high and user confirmed. */
  'confirmed',
  /** High-confidence extraction awaiting user approval. */
  'likely',
  /** Low-confidence extraction; user should review before we alert on it. */
  'needs_review',
  /** User paused monitoring; keep data, produce no impacts. */
  'paused',
  /** User rejected; kept (tombstoned) so re-scans do not resurrect it. */
  'rejected',
  /**
   * The subscription appears to be over (cancellation email, or evidence far
   * staler than the billing cadence). Never watched, never alerted; shown
   * under "Past services" and one tap away from reactivation.
   */
  'ended',
]);
export type RelationshipStatus = z.infer<typeof RelationshipStatus>;

/**
 * Pointer to the email(s) a relationship was extracted from.
 * We keep ids and hashes — not raw bodies — so users can audit provenance
 * without us warehousing their mail.
 */
export const RelationshipEvidenceSchema = z.object({
  gmailMessageId: z.string(),
  /** SHA-256 of the normalized extracted snippet, for dedupe. */
  snippetHash: z.string(),
  /** Subject line only (safe, useful for "where did this come from"). */
  subject: z.string().optional(),
  senderDomain: z.string().optional(),
  messageDate: Millis.optional(),
  /** What kind of email this was (mirrors extraction emailType). */
  kind: z
    .enum([
      'receipt',
      'renewal_notice',
      'plan_confirmation',
      'price_change',
      'trial',
      'cancellation',
      'other',
    ])
    .optional(),
  extractedAt: Millis,
});
export type RelationshipEvidence = z.infer<typeof RelationshipEvidenceSchema>;

/**
 * Result of the AI list-curation pass, stored on the relationship so every
 * surface (results list, impact gating, convergence) can honor the same
 * judgment without re-asking the model.
 */
export const RelationshipCurationSchema = z.object({
  verdict: z.enum(['current', 'ended', 'not_subscription', 'unclear']),
  /** Short human-readable justification from the curation pass. */
  reason: z.string().optional(),
  at: Millis,
});
export type RelationshipCuration = z.infer<typeof RelationshipCurationSchema>;

/**
 * A Relationship is "this user pays for / uses this service".
 * Stored at users/{uid}/relationships/{id}. Matching against ChangeEvents
 * uses the normalized keys via a collectionGroup query.
 */
export const RelationshipSchema = z.object({
  id: z.string(),
  userId: z.string(),
  /** Resolved registry references, when we could link them. */
  orgId: z.string().optional(),
  productId: z.string().optional(),
  /** Display values (always present, even when unlinked). */
  orgName: NonEmptyString,
  productName: z.string().default(''),
  planName: z.string().default(''),
  /** Deterministic match keys (lowercased, alias-resolved). */
  orgKey: NonEmptyString,
  productKey: z.string().default(''),
  planKey: z.string().default(''),
  price: z.number().nonnegative().optional(),
  currency: z.string().default('USD'),
  billingPeriod: BillingPeriod.default('unknown'),
  renewalDate: IsoDate.optional(),
  country: CountryCode.optional(),
  status: RelationshipStatus,
  confidence: Confidence,
  source: z.enum(['gmail', 'manual']),
  curation: RelationshipCurationSchema.optional(),
  evidence: z.array(RelationshipEvidenceSchema).default([]),
  createdAt: Millis,
  updatedAt: Millis,
});
export type Relationship = z.infer<typeof RelationshipSchema>;
