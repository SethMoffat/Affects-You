import { z } from 'zod';

/**
 * Schema for Gemini's list-curation output — the final refinement pass that
 * turns raw per-email candidates into "the subscriptions this user most
 * likely has right now". One call per scan over a compact summary of the
 * whole list (never email bodies); output is validated with safeParse and
 * applied only through deterministic guards.
 */

export const CurationVerdict = z.enum([
  /** Very likely an active subscription right now (paid or free). */
  'current',
  /** Canceled, lapsed, or expired. */
  'ended',
  /** A one-off purchase, marketing artifact, or not a subscription at all. */
  'not_subscription',
  /** Genuinely can't tell from the evidence. */
  'unclear',
]);
export type CurationVerdict = z.infer<typeof CurationVerdict>;

export const CurationItemSchema = z.object({
  /** Index into the submitted list. */
  index: z.number().int().nonnegative(),
  verdict: CurationVerdict,
  /**
   * When this entry is the same real-world subscription as another entry,
   * the index of the entry to KEEP (this one merges into it). Null otherwise.
   */
  duplicateOf: z.number().int().nonnegative().nullish(),
  /** Short human-readable justification, shown to the user. */
  reason: z.string().max(200).nullish(),
});
export type CurationItem = z.infer<typeof CurationItemSchema>;

export const CurationResultSchema = z.object({
  items: z.array(CurationItemSchema).max(100),
});
export type CurationResult = z.infer<typeof CurationResultSchema>;
