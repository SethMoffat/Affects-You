import { sha256 } from '../../lib/ids';
import { evaluateSnapshot } from '../evaluate';

const TEXT_A = 'Plan A\nUS$10/mo\nAll features';
const TEXT_B = 'Plan A\nUS$12/mo\nAll features';
const COSMETIC_B = 'Plan A\nUS$10/mo\nAll features\n© 2026 Corp';
const COSMETIC_A = 'Plan A\nUS$10/mo\nAll features\n© 2025 Corp';

describe('evaluateSnapshot', () => {
  it('treats first observation as baseline — never an alert', () => {
    expect(evaluateSnapshot({ newHash: sha256(TEXT_A), newText: TEXT_A }).kind).toBe('baseline');
  });

  it('treats lost history as baseline (missing storage text)', () => {
    expect(
      evaluateSnapshot({ prevHash: 'old-hash', newHash: sha256(TEXT_A), newText: TEXT_A }).kind,
    ).toBe('baseline');
  });

  it('stops on identical hash without diffing', () => {
    const hash = sha256(TEXT_A);
    expect(
      evaluateSnapshot({ prevHash: hash, prevText: TEXT_A, newHash: hash, newText: TEXT_A }).kind,
    ).toBe('unchanged');
  });

  it('routes cosmetic-only changes away from AI', () => {
    const result = evaluateSnapshot({
      prevHash: sha256(COSMETIC_A),
      prevText: COSMETIC_A,
      newHash: sha256(COSMETIC_B),
      newText: COSMETIC_B,
    });
    expect(result.kind).toBe('cosmetic');
  });

  it('routes real changes to analysis with a diff excerpt', () => {
    const result = evaluateSnapshot({
      prevHash: sha256(TEXT_A),
      prevText: TEXT_A,
      newHash: sha256(TEXT_B),
      newText: TEXT_B,
    });
    expect(result.kind).toBe('analyze');
    if (result.kind === 'analyze') {
      expect(result.diff.excerpt).toContain('[-] US$10/mo');
      expect(result.diff.excerpt).toContain('[+] US$12/mo');
    }
  });
});
