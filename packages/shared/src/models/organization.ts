import { z } from 'zod';
import { CountryCode, Millis, NonEmptyString } from './common';

/**
 * Organization Registry: a curated set of companies whose consumer services we monitor.
 * Admin-managed. Not auto-discovered from the open internet.
 */
export const OrganizationSchema = z.object({
  id: z.string(),
  /** Canonical display name, e.g. "Adobe". */
  name: NonEmptyString,
  /** Lowercased alternate names seen in emails/pages, e.g. ["adobe inc", "adobe systems"]. */
  aliases: z.array(z.string()).default([]),
  /** Domains owned by the organization, e.g. ["adobe.com", "adobe.io"]. */
  domains: z.array(z.string()).default([]),
  /** Countries where we track distinct variants; empty = global. */
  countries: z.array(CountryCode).default([]),
  status: z.enum(['active', 'archived']).default('active'),
  createdAt: Millis,
  updatedAt: Millis,
});
export type Organization = z.infer<typeof OrganizationSchema>;

export const PlanSchema = z.object({
  id: z.string(),
  /** Canonical plan name, e.g. "Individual", "Premium", "Pro". */
  name: NonEmptyString,
  aliases: z.array(z.string()).default([]),
  /** Reference price if known (for sanity checks, not billing truth). */
  price: z.number().nonnegative().optional(),
  currency: z.string().optional(),
  billingPeriod: z.enum(['weekly', 'monthly', 'quarterly', 'yearly', 'one_time']).optional(),
});
export type Plan = z.infer<typeof PlanSchema>;

/** Stored as subcollection organizations/{orgId}/products/{productId}. */
export const ProductSchema = z.object({
  id: z.string(),
  orgId: z.string(),
  /** Canonical product name, e.g. "Creative Cloud". */
  name: NonEmptyString,
  aliases: z.array(z.string()).default([]),
  plans: z.array(PlanSchema).default([]),
  status: z.enum(['active', 'archived']).default('active'),
  createdAt: Millis,
  updatedAt: Millis,
});
export type Product = z.infer<typeof ProductSchema>;
