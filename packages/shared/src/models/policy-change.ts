import { z } from 'zod';
import { Millis, NonEmptyString } from './common';
import { PolicyKind } from './service';

export const PolicyChangeStatus = z.enum([
  /** Meaningful change — visible in the app, watchers notified. */
  'published',
  /** Real text change judged not meaningful — stored for audit, never shown. */
  'suppressed',
  /** Analysis failed or returned invalid output — stored, never shown, retried. */
  'unclassified',
]);
export type PolicyChangeStatus = z.infer<typeof PolicyChangeStatus>;

/** One before/after excerpt pair illustrating a change. Kept short by design. */
export const ChangeExcerptSchema = z.object({
  /** Text as it was, '' when the passage is entirely new. */
  before: z.string().max(600),
  /** Text as it is now, '' when the passage was removed. */
  after: z.string().max(600),
});
export type ChangeExcerpt = z.infer<typeof ChangeExcerptSchema>;

/**
 * A detected policy change (`policyChanges/{id}`). Global and world-readable
 * to signed-in users; the app queries by watched serviceIds. Doc id is
 * deterministic over (service, policy, prevVersion, newVersion) so provider
 * redeliveries and worker retries collapse into one event.
 */
export const PolicyChangeSchema = z.object({
  id: NonEmptyString,
  serviceId: NonEmptyString,
  /** Denormalized so lists and notifications need no catalog read. */
  serviceName: NonEmptyString,
  policyKind: PolicyKind,
  detectedAt: Millis,
  /** One sentence, plain English: what actually changed. */
  whatChanged: NonEmptyString.and(z.string().max(280)),
  /** One or two sentences: why a normal user might care. */
  whyItMatters: z.string().max(500),
  /** Up to 3 before/after passages, already trimmed for display. */
  excerpts: z.array(ChangeExcerptSchema).max(3).default([]),
  diffStats: z.object({
    addedLines: z.number().int().nonnegative(),
    removedLines: z.number().int().nonnegative(),
  }),
  prevVersionId: z.string().optional(),
  newVersionId: NonEmptyString,
  /** Live policy page on the service's own site. */
  sourceUrl: z.string().url().optional(),
  /** Provider's archived copy of the new version (e.g. OTA version link). */
  providerUrl: z.string().url().optional(),
  status: PolicyChangeStatus,
  /** Model that produced the summary; '' for deterministic suppressions. */
  model: z.string().default(''),
  /** Set once watcher fan-out for this change has completed. */
  notifiedAt: Millis.optional(),
  createdAt: Millis,
  updatedAt: Millis,
});
export type PolicyChange = z.infer<typeof PolicyChangeSchema>;

/**
 * Per-user delivery record for one change
 * (`users/{uid}/deliveries/{changeId}`). Written by the notify worker
 * (create-only, so fan-out retries never double-notify); the client may only
 * flip `read`.
 */
export const DeliveryChannelState = z.enum(['sent', 'failed', 'skipped']);
export const DeliverySchema = z.object({
  /** Mirrors the doc id. */
  changeId: NonEmptyString,
  userId: NonEmptyString,
  serviceId: NonEmptyString,
  channels: z.object({
    push: DeliveryChannelState,
    email: DeliveryChannelState,
  }),
  read: z.boolean().default(false),
  createdAt: Millis,
  updatedAt: Millis,
});
export type Delivery = z.infer<typeof DeliverySchema>;
