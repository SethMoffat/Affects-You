import type { PolicyChange } from '@affects-you/shared';

import { dayLabel, groupByDay } from '../date-grouping';

/** Local noon on a given date — immune to timezone-of-runner day flips. */
function at(year: number, month: number, day: number, hour = 12): number {
  return new Date(year, month - 1, day, hour).getTime();
}

/** Minimal change fixture — grouping only reads `detectedAt` (and `id` as key). */
function change(id: string, detectedAt: number): PolicyChange {
  return { id, detectedAt } as PolicyChange;
}

const NOW = at(2026, 8, 12); // Wednesday, August 12 2026, local noon

describe('dayLabel', () => {
  it('labels any time today as Today', () => {
    expect(dayLabel(at(2026, 8, 12, 0), NOW)).toBe('Today');
    expect(dayLabel(at(2026, 8, 12, 23), NOW)).toBe('Today');
  });

  it('labels the previous calendar day as Yesterday', () => {
    expect(dayLabel(at(2026, 8, 11, 23), NOW)).toBe('Yesterday');
    expect(dayLabel(at(2026, 8, 11, 0), NOW)).toBe('Yesterday');
  });

  it('labels older same-year days with month + day but no year', () => {
    const label = dayLabel(at(2026, 8, 3), NOW);
    expect(label).toContain('3');
    expect(label).not.toContain('2026');
    expect(label).not.toBe('Today');
    expect(label).not.toBe('Yesterday');
  });

  it('adds the year when it differs from the current year', () => {
    expect(dayLabel(at(2025, 12, 30), NOW)).toContain('2025');
  });

  it('treats future timestamps (clock skew) as Today rather than crashing', () => {
    expect(dayLabel(NOW + 3 * 3_600_000, NOW)).toBe('Today');
  });
});

describe('groupByDay', () => {
  it('returns no groups for an empty list', () => {
    expect(groupByDay([], NOW)).toEqual([]);
  });

  it('keeps newest-first order and buckets consecutive same-day changes together', () => {
    const groups = groupByDay(
      [
        change('a', at(2026, 8, 12, 9)),
        change('b', at(2026, 8, 12, 8)),
        change('c', at(2026, 8, 11, 20)),
        change('d', at(2026, 8, 3)),
        change('e', at(2025, 12, 30)),
      ],
      NOW,
    );

    expect(groups.map((g) => g.items.map((i) => i.id))).toEqual([['a', 'b'], ['c'], ['d'], ['e']]);
    expect(groups[0].label).toBe('Today');
    expect(groups[1].label).toBe('Yesterday');
    expect(groups[2].label).not.toContain('2026');
    expect(groups[3].label).toContain('2025');
  });

  it('splits day boundaries even one millisecond apart', () => {
    const midnight = new Date(2026, 7, 12).getTime(); // local midnight Aug 12
    const groups = groupByDay([change('a', midnight), change('b', midnight - 1)], NOW);
    expect(groups).toHaveLength(2);
    expect(groups[0].label).toBe('Today');
    expect(groups[1].label).toBe('Yesterday');
  });
});
