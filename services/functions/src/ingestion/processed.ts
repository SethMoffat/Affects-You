/**
 * Ledger of Gmail message ids that have already been through Gemini
 * extraction, so rescans and the cursor-expired sync fallback never pay for
 * the same email twice. Only ids whose extraction RETURNED (including "no
 * subscriptions here") are recorded — transport failures stay retryable, and
 * emails that merely failed the cheap deterministic filters are NOT recorded,
 * so future funnel improvements can still pick them up.
 */

/** Newest ids kept per user (~16 chars each — well under doc limits). */
export const PROCESSED_IDS_CAP = 2000;

/** After this many failed extraction attempts an email is never retried. */
export const MAX_EXTRACTION_ATTEMPTS = 3;

/** Bound on the failure-count map. */
export const FAILED_IDS_CAP = 600;

/**
 * Merge newly failed extraction ids into the per-id attempt counts. Without
 * this, an email whose content permanently confuses the model would be
 * re-paid on EVERY scan and sync, forever.
 */
export function mergeFailedCounts(
  existing: Record<string, number>,
  failed: string[],
  cap: number = FAILED_IDS_CAP,
): Record<string, number> {
  const merged: Record<string, number> = { ...existing };
  for (const id of failed) {
    merged[id] = (merged[id] ?? 0) + 1;
  }
  const entries = Object.entries(merged);
  if (entries.length <= cap) return merged;
  // Keep permanently-failed ids (they gate future spend) and the newest rest.
  entries.sort((a, b) => b[1] - a[1]);
  return Object.fromEntries(entries.slice(0, cap));
}

/**
 * Merge newly processed ids into the ledger, deduped, keeping the most
 * recently seen ids when the cap trims.
 */
export function mergeProcessedIds(
  existing: string[],
  added: string[],
  cap: number = PROCESSED_IDS_CAP,
): string[] {
  const merged = new Set(existing);
  for (const id of added) {
    // Re-adding moves an id to the "newest" end so active mail survives trims.
    merged.delete(id);
    merged.add(id);
  }
  const all = [...merged];
  return all.length > cap ? all.slice(all.length - cap) : all;
}
