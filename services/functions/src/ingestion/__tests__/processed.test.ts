import {
  FAILED_IDS_CAP,
  MAX_EXTRACTION_ATTEMPTS,
  mergeFailedCounts,
  mergeProcessedIds,
  PROCESSED_IDS_CAP,
} from '../processed';

describe('mergeProcessedIds', () => {
  it('appends new ids and dedupes', () => {
    expect(mergeProcessedIds(['a', 'b'], ['b', 'c'])).toEqual(['a', 'b', 'c']);
  });

  it('re-seen ids move to the newest end so they survive trims', () => {
    expect(mergeProcessedIds(['a', 'b', 'c'], ['a'])).toEqual(['b', 'c', 'a']);
  });

  it('trims to the cap, dropping the OLDEST ids', () => {
    const existing = Array.from({ length: PROCESSED_IDS_CAP }, (_, i) => `old-${i}`);
    const merged = mergeProcessedIds(existing, ['new-1', 'new-2']);
    expect(merged).toHaveLength(PROCESSED_IDS_CAP);
    expect(merged).not.toContain('old-0');
    expect(merged).not.toContain('old-1');
    expect(merged[merged.length - 1]).toBe('new-2');
    expect(merged).toContain(`old-${PROCESSED_IDS_CAP - 1}`);
  });

  it('empty additions leave the ledger unchanged', () => {
    expect(mergeProcessedIds(['a'], [])).toEqual(['a']);
  });
});

describe('mergeFailedCounts', () => {
  it('increments per-id attempt counts', () => {
    expect(mergeFailedCounts({ a: 1 }, ['a', 'b'])).toEqual({ a: 2, b: 1 });
  });

  it('reaches the never-retry threshold after repeated failures', () => {
    let failed: Record<string, number> = {};
    for (let i = 0; i < MAX_EXTRACTION_ATTEMPTS; i++) {
      failed = mergeFailedCounts(failed, ['stubborn']);
    }
    expect(failed.stubborn).toBe(MAX_EXTRACTION_ATTEMPTS);
  });

  it('caps the map, preferring high-count (spend-gating) entries', () => {
    const existing: Record<string, number> = {};
    for (let i = 0; i < FAILED_IDS_CAP; i++) existing[`low-${i}`] = 1;
    existing['gate'] = MAX_EXTRACTION_ATTEMPTS;
    const merged = mergeFailedCounts(existing, ['new-1']);
    expect(Object.keys(merged).length).toBeLessThanOrEqual(FAILED_IDS_CAP);
    expect(merged['gate']).toBe(MAX_EXTRACTION_ATTEMPTS);
  });
});
