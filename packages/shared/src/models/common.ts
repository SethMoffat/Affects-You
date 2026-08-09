import { z } from 'zod';

/**
 * All timestamps in the shared model are epoch milliseconds (UTC).
 * Firestore Timestamp <-> millis conversion happens at the persistence edge.
 */
export const Millis = z.number().int().nonnegative();
export type Millis = z.infer<typeof Millis>;

/** ISO 3166-1 alpha-2 country code, uppercased. */
export const CountryCode = z
  .string()
  .length(2)
  .transform((s) => s.toUpperCase());

export const Currency = z
  .string()
  .length(3)
  .transform((s) => s.toUpperCase());

export const BillingPeriod = z.enum([
  'weekly',
  'monthly',
  'quarterly',
  'yearly',
  'one_time',
  'unknown',
]);
export type BillingPeriod = z.infer<typeof BillingPeriod>;

/** A confidence score in [0, 1]. */
export const Confidence = z.number().min(0).max(1);

/** ISO date (YYYY-MM-DD) — used for effective/renewal dates where time-of-day is unknown. */
export const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const NonEmptyString = z.string().trim().min(1);
