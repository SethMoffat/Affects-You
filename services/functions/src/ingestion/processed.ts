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
