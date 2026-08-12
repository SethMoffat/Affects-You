import { z } from 'zod';
import { Millis, NonEmptyString } from './common';
import { PolicyKind } from './service';

export const TrackedPolicyStatus = z.enum([
  'active',
  /** Too many consecutive provider failures — needs attention; never alerts users. */
  'failing',
]);
export type TrackedPolicyStatus = z.infer<typeof TrackedPolicyStatus>;

/**
 * Tracking state for one policy document of one service
 * (`services/{serviceId}/policies/{policySlug}`).
 *
 * This is the provider-agnostic cursor: the poller compares the provider's
 * latest version against `lastVersionId` and advances it only after a version
 * has been fully processed (diffed, analyzed, change event written). A
 * provider or analysis failure deliberately leaves the cursor unmoved so the
 * next cycle retries — a failure is an operational event, never a change.
 */
export const TrackedPolicySchema = z.object({
  /** Doc id — the policy kind slug ('terms' | 'privacy'). */
  id: NonEmptyString,
  serviceId: NonEmptyString,
  kind: PolicyKind,
  /** Last fully processed provider version id. Absent until the baseline run. */
  lastVersionId: z.string().optional(),
  /** Provider fetch date of the last processed version. */
  lastVersionAt: Millis.optional(),
  /** GCS object path of the last processed version's text. */
  lastContentPath: z.string().optional(),
  /** Live URL of the policy on the service's own site (from the provider). */
  sourceUrl: z.string().url().optional(),
  /** Scheduling cursor: the poller claims policies where nextCheckAt <= now. */
  nextCheckAt: Millis.default(0),
  lastCheckedAt: Millis.optional(),
  lastChangeAt: Millis.optional(),
  /** Consecutive provider failures. Reset on success. */
  failureCount: z.number().int().nonnegative().default(0),
  lastError: z.string().optional(),
  status: TrackedPolicyStatus.default('active'),
  createdAt: Millis,
  updatedAt: Millis,
});
export type TrackedPolicy = z.infer<typeof TrackedPolicySchema>;
