import type { PolicyChange } from '@affects-you/shared';

const DAY_MS = 86_400_000;

/** "Today" / "Yesterday" / "August 3" (with the year when it differs). */
export function dayLabel(millis: number, now: number): string {
  const day = new Date(millis);
  const today = new Date(now);
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const daysAgo = Math.round((startOfDay(today) - startOfDay(day)) / DAY_MS);
  if (daysAgo <= 0) return 'Today';
  if (daysAgo === 1) return 'Yesterday';
  return day.toLocaleDateString(
    undefined,
    day.getFullYear() === today.getFullYear()
      ? { month: 'long', day: 'numeric' }
      : { month: 'long', day: 'numeric', year: 'numeric' },
  );
}

/** Group an already-sorted (newest first) list into per-day sections. */
export function groupByDay(
  changes: PolicyChange[],
  now: number,
): { label: string; items: PolicyChange[] }[] {
  const groups: { label: string; items: PolicyChange[] }[] = [];
  for (const change of changes) {
    const label = dayLabel(change.detectedAt, now);
    const last = groups[groups.length - 1];
    if (last && last.label === label) {
      last.items.push(change);
    } else {
      groups.push({ label, items: [change] });
    }
  }
  return groups;
}
