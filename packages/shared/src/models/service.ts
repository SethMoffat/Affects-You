import { z } from 'zod';
import { Millis, NonEmptyString } from './common';

/**
 * The policy documents Affects You watches. Values mirror Open Terms Archive
 * terms types exactly (they are sent verbatim to the provider), but the
 * enum is ours: adding a provider later must not change this vocabulary.
 */
export const PolicyKind = z.enum(['Terms of Service', 'Privacy Policy']);
export type PolicyKind = z.infer<typeof PolicyKind>;

/** Short, URL-safe identifiers for each policy kind (doc ids, deep links). */
export const POLICY_KIND_SLUGS: Record<PolicyKind, string> = {
  'Terms of Service': 'terms',
  'Privacy Policy': 'privacy',
};
export function policyKindFromSlug(slug: string): PolicyKind | undefined {
  const entry = Object.entries(POLICY_KIND_SLUGS).find(([, s]) => s === slug);
  return entry ? (entry[0] as PolicyKind) : undefined;
}

/** Human phrasing for notifications and UI ("changed its Privacy Policy"). */
export const POLICY_KIND_LABELS: Record<PolicyKind, string> = {
  'Terms of Service': 'Terms of Service',
  'Privacy Policy': 'Privacy Policy',
};

export const ServiceCategory = z.enum([
  'streaming',
  'music',
  'social',
  'shopping',
  'productivity',
  'gaming',
  'finance',
  'travel',
  'food',
  'ai',
  'other',
]);
export type ServiceCategory = z.infer<typeof ServiceCategory>;

/**
 * One entry in the supported-services catalog (`services/{id}`).
 * World-readable; written only by the seed script / backend.
 *
 * A service is "supported" iff a change-data provider tracks at least one of
 * its policies. `provider` + `providerServiceId` bind the catalog entry to
 * that provider; new providers plug in without touching this schema's
 * consumer-facing fields.
 */
export const ServiceSchema = z.object({
  /** Stable slug, e.g. 'spotify'. Used as doc id, watch id, and in deep links. */
  id: NonEmptyString,
  name: NonEmptyString,
  category: ServiceCategory.default('other'),
  /** Brand hex color for the monogram logo chip, e.g. '#1DB954'. */
  brandColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  /**
   * Registrable email/sender domains used by Gmail detection,
   * e.g. ['spotify.com']. Lowercase, no scheme.
   */
  domains: z.array(NonEmptyString).default([]),
  /** Extra names Gmail detection may see ("Spotify AB"). Lowercase. */
  aliases: z.array(NonEmptyString).default([]),
  /** Which change-data provider tracks this service. */
  provider: z.enum(['ota']).default('ota'),
  /** The provider's exact identifier for this service (OTA is case-sensitive). */
  providerServiceId: NonEmptyString,
  /** Which policies the provider tracks for this service. */
  policies: z.array(PolicyKind).min(1),
  /** Hidden services stay in the catalog but never show in pickers. */
  status: z.enum(['active', 'hidden']).default('active'),
  createdAt: Millis,
  updatedAt: Millis,
});
export type Service = z.infer<typeof ServiceSchema>;

/** Free tier: how many services one user may watch. */
export const MAX_WATCHED_SERVICES = 3;
