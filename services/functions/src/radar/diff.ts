import { diffLines } from 'diff';

/**
 * Traditional diffing between two normalized snapshots.
 * Output: only the changed sections (with context) — this is ALL that is
 * ever sent to Gemini, never whole pages.
 */

export interface DiffResult {
  /** True when any non-identical hunk exists. */
  changed: boolean;
  /** Count of added/removed lines. */
  addedLines: number;
  removedLines: number;
  /** Human/model-readable excerpt: context + [-removed] / [+added] markers. */
  excerpt: string;
}

const CONTEXT_LINES = 2;
const MAX_EXCERPT_CHARS = 8000;

export function diffSnapshots(oldText: string, newText: string): DiffResult {
  // Without trailing newlines, jsdiff treats an appended line as a rewrite of
  // the previous last line — normalize so appends diff as pure additions.
  const withEol = (s: string) => (s.endsWith('\n') || s === '' ? s : `${s}\n`);
  const parts = diffLines(withEol(oldText), withEol(newText));

  let addedLines = 0;
  let removedLines = 0;
  const excerptParts: string[] = [];

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!;
    const lines = part.value.split('\n').filter((l) => l.length > 0);

    if (part.added) {
      addedLines += lines.length;
      excerptParts.push(...lines.map((l) => `[+] ${l}`));
    } else if (part.removed) {
      removedLines += lines.length;
      excerptParts.push(...lines.map((l) => `[-] ${l}`));
    } else {
      // Unchanged block: keep only context around adjacent changes.
      const prevChanged = i > 0 && (parts[i - 1]!.added || parts[i - 1]!.removed);
      const nextChanged = i < parts.length - 1 && (parts[i + 1]!.added || parts[i + 1]!.removed);
      if (!prevChanged && !nextChanged) continue;

      if (lines.length <= CONTEXT_LINES * 2 + 1) {
        excerptParts.push(...lines.map((l) => `    ${l}`));
      } else {
        if (prevChanged) {
          excerptParts.push(...lines.slice(0, CONTEXT_LINES).map((l) => `    ${l}`));
        }
        excerptParts.push('    …');
        if (nextChanged) {
          excerptParts.push(...lines.slice(-CONTEXT_LINES).map((l) => `    ${l}`));
        }
      }
    }
  }

  const excerpt = excerptParts.join('\n').slice(0, MAX_EXCERPT_CHARS);
  return {
    changed: addedLines > 0 || removedLines > 0,
    addedLines,
    removedLines,
    excerpt,
  };
}

/**
 * Cheap deterministic pre-filter: is every changed line obviously cosmetic?
 * Conservative by design — when in doubt, return false and let the model
 * judge materiality. Never the other way around.
 */
const COSMETIC_LINE_PATTERNS: RegExp[] = [
  /^©?\s?(copyright\s*)?\d{4}(\s*[-–]\s*\d{4})?/i, // copyright years
  /^(last\s+)?(updated|modified|revised)[:\s]/i, // "Last updated:" stamps
  /^\d{1,2}[:.]\d{2}\s?(am|pm)?$/i, // bare times
  /^v?\d+(\.\d+){1,3}$/, // version numbers
  /^page \d+( of \d+)?$/i,
  /^\d+ (views|reviews|ratings|customers|downloads)/i,
];

export function isCosmeticOnly(diff: DiffResult): boolean {
  if (!diff.changed) return true;
  const changedLines = diff.excerpt
    .split('\n')
    .filter((l) => l.startsWith('[+] ') || l.startsWith('[-] '))
    .map((l) => l.slice(4).trim());

  if (changedLines.length === 0) return true;
  return changedLines.every((line) => COSMETIC_LINE_PATTERNS.some((re) => re.test(line)));
}
