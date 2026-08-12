/**
 * Deterministic normalization used everywhere two names must be compared:
 * Gmail extraction dedupe, registry alias resolution, and Impact matching.
 * Keep this dependency-free and stable — keys are persisted.
 */

const NOISE_WORDS = new Set([
  'inc',
  'inc.',
  'llc',
  'ltd',
  'ltd.',
  'co',
  'co.',
  'corp',
  'corp.',
  'corporation',
  'company',
  'gmbh',
  'the',
]);

/**
 * Canonical match key: lowercase, strip diacritics/punctuation, drop corporate
 * suffixes, collapse whitespace. "Adobe Inc." -> "adobe", "Café Pro+" -> "cafe pro".
 */
export function normalizeKey(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 0 && !NOISE_WORDS.has(w))
    .join(' ');
}

/**
 * Are two normalized keys describing the same thing at different levels of
 * detail? True when equal, when either is empty (generic vs specific), or
 * when one's words are a subset of the other's ("premium" ⊆ "premium
 * individual", but "tier 1" vs "tier 12" stay distinct). Symmetric — use for
 * MATCHING. For merge direction use keySubsetOf.
 */
export function keysCompatible(a: string, b: string): boolean {
  return keySubsetOf(a, b) || keySubsetOf(b, a);
}

/**
 * Directional: does key `a` carry no information beyond key `b`? True when
 * equal, when `a` is empty, or when every word of `a` appears in `b`.
 * "xbox" ⊑ "xbox game pass ultimate" but NOT the reverse — merging must only
 * ever fold the less-detailed name into the more-detailed one, never lose
 * words.
 */
export function keySubsetOf(a: string, b: string): boolean {
  if (a === b || a === '') return true;
  if (b === '') return false;
  const bw = new Set(b.split(' '));
  return a.split(' ').every((w) => bw.has(w));
}

/**
 * Multi-label public suffixes where "last two labels" is NOT a registrable
 * domain ('amazon.co.uk' must key as amazon.co.uk, never co.uk — a two-label
 * key there would match EVERY .co.uk sender). Covers the ccTLD families that
 * appear in consumer sender domains; not a full public-suffix list by design.
 */
const MULTI_LABEL_SUFFIXES = new Set([
  'co.uk',
  'org.uk',
  'ac.uk',
  'gov.uk',
  'me.uk',
  'com.au',
  'net.au',
  'org.au',
  'co.nz',
  'co.jp',
  'ne.jp',
  'or.jp',
  'co.kr',
  'co.in',
  'com.br',
  'com.mx',
  'com.ar',
  'com.tr',
  'com.sg',
  'com.hk',
  'com.tw',
  'co.za',
  'com.cn',
]);

/** Extract the registrable domain key from an email address or hostname. */
export function domainKey(emailOrHost: string): string {
  const host = emailOrHost.includes('@') ? emailOrHost.split('@')[1]! : emailOrHost;
  const clean = host
    .toLowerCase()
    .replace(/^www\./, '')
    .trim();
  const labels = clean.split('.');
  if (labels.length <= 2) return clean;
  const lastTwo = labels.slice(-2).join('.');
  // mail.amazon.co.uk -> amazon.co.uk; mail.adobe.com -> adobe.com
  return MULTI_LABEL_SUFFIXES.has(lastTwo) ? labels.slice(-3).join('.') : lastTwo;
}

export interface AliasEntry {
  /** Canonical id this alias resolves to. */
  id: string;
  canonicalName: string;
  /** Pre-normalized alias keys (including the canonical name's own key). */
  keys: string[];
}

/**
 * Build a lookup from normalized alias key -> entry. Later entries never
 * overwrite earlier ones (registry order = priority order).
 */
export function buildAliasIndex(entries: AliasEntry[]): Map<string, AliasEntry> {
  const index = new Map<string, AliasEntry>();
  for (const entry of entries) {
    for (const key of entry.keys) {
      const k = normalizeKey(key);
      if (k && !index.has(k)) index.set(k, entry);
    }
  }
  return index;
}

/** Resolve a free-form name against an alias index; falls back to undefined. */
export function resolveAlias(index: Map<string, AliasEntry>, name: string): AliasEntry | undefined {
  return index.get(normalizeKey(name));
}
