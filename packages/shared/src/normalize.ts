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

/** Extract the registrable domain-ish key from an email address or hostname. */
export function domainKey(emailOrHost: string): string {
  const host = emailOrHost.includes('@') ? emailOrHost.split('@')[1]! : emailOrHost;
  const clean = host
    .toLowerCase()
    .replace(/^www\./, '')
    .trim();
  // Keep last two labels (adobe.com from mail.adobe.com). Good enough for
  // registry domains, which are stored in registrable form.
  const labels = clean.split('.');
  return labels.length <= 2 ? clean : labels.slice(-2).join('.');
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
