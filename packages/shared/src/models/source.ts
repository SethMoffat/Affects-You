import { z } from 'zod';
import { Millis, NonEmptyString } from './common';

export const SourceKind = z.enum([
  'pricing',
  'terms',
  'cancellation',
  'billing',
  'features',
  'plans',
  'other',
]);
export type SourceKind = z.infer<typeof SourceKind>;

export const SourceStatus = z.enum([
  'active',
  /** Admin paused — skip in scan loop. */
  'paused',
  /** Too many consecutive failures — needs admin attention; never alerts users. */
  'failing',
]);
export type SourceStatus = z.infer<typeof SourceStatus>;

/**
 * An official page we monitor for one organization/product.
 * Each Source is fetched ONCE globally per cycle regardless of user count.
 */
export const SourceSchema = z.object({
  id: z.string(),
  orgId: z.string(),
  productId: z.string().optional(),
  url: z.string().url(),
  kind: SourceKind,
  label: NonEmptyString,
  status: SourceStatus.default('active'),
  /** Hours between scans. Pricing pages daily; terms can be slower. */
  fetchIntervalHours: z.number().int().positive().default(24),
  /** Scheduling cursor: worker claims sources where nextFetchAt <= now. */
  nextFetchAt: Millis.default(0),
  lastFetchAt: Millis.optional(),
  lastSuccessAt: Millis.optional(),
  lastChangeAt: Millis.optional(),
  /** Hash of the last normalized content — the cheap "did anything change" gate. */
  lastHash: z.string().optional(),
  lastSnapshotId: z.string().optional(),
  /** Consecutive fetch failures. Reset on success. */
  failureCount: z.number().int().nonnegative().default(0),
  lastError: z.string().optional(),
  /** Optional CSS selector to scope extraction to the meaningful region. */
  contentSelector: z.string().optional(),
  createdAt: Millis,
  updatedAt: Millis,
});
export type Source = z.infer<typeof SourceSchema>;

/**
 * Snapshot metadata lives in Firestore (sources/{id}/snapshots/{snapId});
 * the normalized text itself lives in Cloud Storage at `storagePath` —
 * large documents never bloat Firestore.
 */
export const SourceSnapshotSchema = z.object({
  id: z.string(),
  sourceId: z.string(),
  fetchedAt: Millis,
  contentHash: z.string(),
  /** GCS object path holding the normalized text, e.g. snapshots/{sourceId}/{hash}.txt */
  storagePath: z.string(),
  httpStatus: z.number().int(),
  contentLength: z.number().int().nonnegative(),
});
export type SourceSnapshot = z.infer<typeof SourceSnapshotSchema>;
