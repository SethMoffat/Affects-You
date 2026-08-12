import { z } from 'zod';
import { Millis, NonEmptyString } from './common';

/**
 * One watched service (`users/{uid}/watches/{serviceId}`).
 *
 * Watches are written ONLY through the `setWatchedServices` callable, which
 * enforces the free-tier limit (MAX_WATCHED_SERVICES) transactionally and
 * validates membership in the catalog. Clients read them live; rules deny
 * direct client writes so the limit cannot be bypassed.
 *
 * The doc id is the serviceId, so "is this service watched" is a direct get
 * and the change fan-out is a collection-group query on `serviceId`.
 */
export const WatchSchema = z.object({
  /** Mirrors the doc id — required for collection-group queries. */
  serviceId: NonEmptyString,
  /** Owner uid, mirrored for collection-group fan-out lookups. */
  userId: NonEmptyString,
  /** Denormalized for notification copy without a catalog read. */
  serviceName: NonEmptyString,
  addedAt: Millis,
});
export type Watch = z.infer<typeof WatchSchema>;

/**
 * A service Gmail detection believes the user uses, stored on the user doc
 * (users/{uid}.gmail.detected). Only supported (catalog) services ever appear
 * here — unsupported senders are dropped at detection time.
 */
export const DetectedServiceSchema = z.object({
  serviceId: NonEmptyString,
  serviceName: NonEmptyString,
  /** Ranking score: evidence count weighted by recency and email kind. */
  score: z.number().nonnegative(),
  /** How many matching emails supported the detection. */
  evidenceCount: z.number().int().positive(),
  lastSeenAt: Millis,
});
export type DetectedService = z.infer<typeof DetectedServiceSchema>;
