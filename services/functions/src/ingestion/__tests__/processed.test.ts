import { mergeProcessedIds, PROCESSED_IDS_CAP } from '../processed';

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
