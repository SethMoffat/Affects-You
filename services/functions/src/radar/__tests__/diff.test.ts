import { diffSnapshots, isCosmeticOnly } from '../diff';

const OLD = ['Creative Cloud plans', 'Individual', 'US$59.99/mo', 'All apps included'].join('\n');

describe('diffSnapshots', () => {
  it('reports no change for identical text', () => {
    const diff = diffSnapshots(OLD, OLD);
    expect(diff.changed).toBe(false);
    expect(diff.excerpt).toBe('');
  });

  it('extracts only the changed section with context', () => {
    const updated = OLD.replace('US$59.99/mo', 'US$69.99/mo');
    const diff = diffSnapshots(OLD, updated);
    expect(diff.changed).toBe(true);
    expect(diff.excerpt).toContain('[-] US$59.99/mo');
    expect(diff.excerpt).toContain('[+] US$69.99/mo');
    // Context lines are present but not the whole document duplicated.
    expect(diff.excerpt).toContain('Individual');
  });

  it('handles additions and removals', () => {
    const updated = `${OLD}\nNew: Student plan US$19.99/mo`;
    const diff = diffSnapshots(OLD, updated);
    expect(diff.addedLines).toBe(1);
    expect(diff.removedLines).toBe(0);
  });

  it('caps excerpt size', () => {
    const big = Array.from({ length: 5000 }, (_, i) => `line ${i} changed content`).join('\n');
    const diff = diffSnapshots('completely different', big);
    expect(diff.excerpt.length).toBeLessThanOrEqual(8000);
  });
});

describe('isCosmeticOnly', () => {
  it('flags copyright-year and timestamp churn as cosmetic', () => {
    const diff = diffSnapshots(
      'Real content\n© 2025 Example Corp\nLast updated: January 2025',
      'Real content\n© 2026 Example Corp\nLast updated: February 2026',
    );
    expect(diff.changed).toBe(true);
    expect(isCosmeticOnly(diff)).toBe(true);
  });

  it('does NOT flag price changes as cosmetic', () => {
    const diff = diffSnapshots('Plan: US$59.99/mo', 'Plan: US$69.99/mo');
    expect(isCosmeticOnly(diff)).toBe(false);
  });

  it('does NOT flag policy wording changes as cosmetic', () => {
    const diff = diffSnapshots(
      'You may cancel at any time for a full refund.',
      'Cancellations must be made 30 days before renewal.',
    );
    expect(isCosmeticOnly(diff)).toBe(false);
  });

  it('is conservative on mixed diffs (one real line = not cosmetic)', () => {
    const diff = diffSnapshots('© 2025 Corp\nPrice: $10', '© 2026 Corp\nPrice: $12');
    expect(isCosmeticOnly(diff)).toBe(false);
  });
});
