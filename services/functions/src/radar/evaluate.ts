import { diffSnapshots, isCosmeticOnly, type DiffResult } from './diff';

/**
 * Pure post-fetch decision: what does this new snapshot mean?
 * Ordering is the cost ladder — hash equality stops everything, cosmetic
 * diffs stop before AI, and only real changes proceed to analysis.
 */
export type FetchEvaluation =
  | { kind: 'baseline' } // first observation (or lost history) — record, never alert
  | { kind: 'unchanged' } // identical content hash — stop
  | { kind: 'cosmetic'; diff: DiffResult } // changed, but deterministically noise
  | { kind: 'analyze'; diff: DiffResult }; // real change — model judges materiality

export function evaluateSnapshot(args: {
  prevHash?: string;
  prevText?: string;
  newHash: string;
  newText: string;
}): FetchEvaluation {
  const { prevHash, prevText, newHash } = args;

  if (!prevHash || prevText === undefined) {
    return { kind: 'baseline' };
  }
  if (prevHash === newHash) {
    return { kind: 'unchanged' };
  }

  const diff = diffSnapshots(prevText, args.newText);
  if (!diff.changed) {
    // Hash differs but the line diff sees nothing — shouldn't happen after
    // normalization, but belt-and-braces.
    return { kind: 'cosmetic', diff };
  }
  if (isCosmeticOnly(diff)) {
    return { kind: 'cosmetic', diff };
  }
  return { kind: 'analyze', diff };
}
