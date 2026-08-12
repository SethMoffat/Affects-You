import { diffLines } from 'diff';

/**
 * Deterministic policy diffing — the cheap gate that runs BEFORE any model
 * call. Hash-equal stops upstream; this module decides whether surviving
 * changes are trivial (formatting/typo/date-stamp churn) and builds the
 * bounded excerpt that is the ONLY thing the model ever sees.
 */

const CONTEXT_LINES = 2;
const MAX_EXCERPT_CHARS = 8000;
const MAX_HUNK_PAIRS = 3;
const MAX_HUNK_CHARS = 600;

export interface PolicyDiff {
  changed: boolean;
  /** Every changed line is trivial — never worth a model call or an event. */
  trivialOnly: boolean;
  addedLines: number;
  removedLines: number;
  /** [-]/[+] marked lines with context, capped at MAX_EXCERPT_CHARS. */
  excerpt: string;
  /** Paired removed/added passages for deterministic before/after fallbacks. */
  hunkPairs: Array<{ before: string; after: string }>;
}

/**
 * Normalize provider Markdown into stable comparison text: whitespace
 * collapsed per line, blank runs squeezed, zero-width characters dropped.
 * Deliberately light — OTA versions are already noise-filtered Markdown.
 */
export function normalizePolicyText(text: string): string {
  return (
    text
      .replace(/[​-‍﻿]/g, '')
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .map((line) => line.replace(/\s+/g, ' ').trimEnd())
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim() + '\n'
  );
}

/** Strip Markdown syntax for comparing the words themselves. */
function contentKey(line: string): string {
  return line
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1') // links/images -> text
    .replace(/[#>*_`~|\-+=]/g, ' ')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Patterns for lines whose changes never mean anything to a user. */
const TRIVIAL_LINE_PATTERNS: RegExp[] = [
  /^\s*$/,
  /^(last (updated|modified|revised)|effective( date)?|updated( on)?|revision date)[:\s].{0,40}$/i,
  /^\s*(©|\(c\)|copyright)\s.{0,60}$/i,
  /^\s*version\s+[\d.]+\s*$/i,
  /^\s*\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4}\s*$/,
  /^\s*(january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2},?\s+\d{4}\s*$/i,
  /^\s*page \d+( of \d+)?\s*$/i,
];

function isTrivialLine(line: string): boolean {
  const stripped = line.replace(/^[\s#>*_`~|-]+/, '').trim();
  return TRIVIAL_LINE_PATTERNS.some((p) => p.test(stripped));
}

/**
 * A changed line is trivial when it matches a trivial pattern, or when a
 * counterpart on the other side has identical content after Markdown/
 * punctuation/case stripping (pure reformatting).
 */
function classifyTrivial(removed: string[], added: string[]): boolean {
  const addedKeys = new Set(added.map(contentKey));
  const removedKeys = new Set(removed.map(contentKey));
  const realRemoved = removed.filter((l) => !isTrivialLine(l) && !addedKeys.has(contentKey(l)));
  const realAdded = added.filter((l) => !isTrivialLine(l) && !removedKeys.has(contentKey(l)));
  return realRemoved.length === 0 && realAdded.length === 0;
}

export function diffPolicy(prevText: string, newText: string): PolicyDiff {
  const prev = normalizePolicyText(prevText);
  const next = normalizePolicyText(newText);

  if (prev === next) {
    return {
      changed: false,
      trivialOnly: true,
      addedLines: 0,
      removedLines: 0,
      excerpt: '',
      hunkPairs: [],
    };
  }

  const parts = diffLines(prev, next);
  const removed: string[] = [];
  const added: string[] = [];
  const excerptLines: string[] = [];
  const hunkPairs: Array<{ before: string; after: string }> = [];
  let pendingBefore = '';

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!;
    const lines = part.value.split('\n').filter((l, idx, arr) => idx < arr.length - 1 || l !== '');

    if (part.removed) {
      removed.push(...lines);
      for (const l of lines) excerptLines.push(`[-] ${l}`);
      pendingBefore = lines.join('\n').slice(0, MAX_HUNK_CHARS);
      // A removal not followed by an addition is a pure deletion hunk.
      const nextPart = parts[i + 1];
      if (!nextPart?.added && hunkPairs.length < MAX_HUNK_PAIRS && pendingBefore.trim()) {
        hunkPairs.push({ before: pendingBefore, after: '' });
        pendingBefore = '';
      }
    } else if (part.added) {
      added.push(...lines);
      for (const l of lines) excerptLines.push(`[+] ${l}`);
      if (hunkPairs.length < MAX_HUNK_PAIRS) {
        const after = lines.join('\n').slice(0, MAX_HUNK_CHARS);
        if (after.trim() || pendingBefore.trim()) {
          hunkPairs.push({ before: pendingBefore, after });
        }
      }
      pendingBefore = '';
    } else {
      // Context: keep the trailing edge before a change and the leading edge after.
      const prevChanged = i > 0 && (parts[i - 1]!.added || parts[i - 1]!.removed);
      const nextChanged = i + 1 < parts.length;
      const head = prevChanged ? lines.slice(0, CONTEXT_LINES) : [];
      const tail = nextChanged ? lines.slice(-CONTEXT_LINES) : [];
      const context = lines.length <= CONTEXT_LINES * 2 ? lines : [...head, '    …', ...tail];
      for (const l of context) excerptLines.push(`    ${l}`);
    }
  }

  return {
    changed: true,
    trivialOnly: classifyTrivial(removed, added),
    addedLines: added.length,
    removedLines: removed.length,
    excerpt: excerptLines.join('\n').slice(0, MAX_EXCERPT_CHARS),
    hunkPairs,
  };
}
