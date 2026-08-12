import { z } from 'zod';

/**
 * Schema for the model's judgment of a policy diff. Following the house rule
 * — LLM output is untrusted input — every response is validated against this
 * schema; anything invalid becomes `undefined` at the call site and the
 * change is stored as 'unclassified', never shown to users.
 *
 * String caps use transforms (truncate) rather than refinements so a model
 * that rambles slightly degrades gracefully instead of failing validation.
 */
const capped = (max: number) => z.string().transform((s) => s.trim().slice(0, max));

export const PolicyAnalysisSchema = z.object({
  /**
   * true only when the change could plausibly matter to an ordinary user of
   * the service: rights, data collection/sharing, pricing hooks, arbitration,
   * account termination, content ownership. Formatting, typos, contact
   * details, and restructuring-without-substance are NOT meaningful.
   */
  meaningful: z.boolean(),
  /** One plain-English sentence: what changed. Written for a general audience. */
  whatChanged: capped(280),
  /** One or two sentences: why a normal user might care. '' when not meaningful. */
  whyItMatters: capped(500),
  /**
   * Up to 3 short before/after passages copied from the diff (verbatim,
   * lightly trimmed). 'before' empty for additions, 'after' empty for removals.
   */
  excerpts: z
    .array(
      z.object({
        before: capped(600),
        after: capped(600),
      }),
    )
    .max(3)
    .default([]),
  /** Model's own confidence in the meaningfulness judgment, 0..1. */
  confidence: z.number().min(0).max(1),
});
export type PolicyAnalysis = z.infer<typeof PolicyAnalysisSchema>;
