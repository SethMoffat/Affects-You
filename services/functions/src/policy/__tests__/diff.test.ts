import { diffPolicy, normalizePolicyText } from '../diff';

const BASE = `# Terms of Service

Welcome to Example. By using our service you agree to these terms.

## Payments

Subscriptions renew monthly. You can cancel at any time.

## Data

We collect your email address to operate your account.
`;

describe('normalizePolicyText', () => {
  it('is stable across whitespace and line-ending churn', () => {
    const a = normalizePolicyText('Hello   world\r\nSecond  line\n\n\n\nThird');
    const b = normalizePolicyText('Hello world\nSecond line\n\nThird');
    expect(a).toBe(b);
  });
});

describe('diffPolicy', () => {
  it('reports no change for identical documents', () => {
    const diff = diffPolicy(BASE, BASE);
    expect(diff.changed).toBe(false);
    expect(diff.excerpt).toBe('');
  });

  it('reports no change when only whitespace differs', () => {
    const diff = diffPolicy(BASE, BASE.replace(/monthly\./, 'monthly.').replace(/\n\n/g, '\n\n\n'));
    expect(diff.changed).toBe(false);
  });

  it('classifies a date-stamp-only change as trivial', () => {
    const prev = `Last updated: January 5, 2025\n\n${BASE}`;
    const next = `Last updated: August 12, 2026\n\n${BASE}`;
    const diff = diffPolicy(prev, next);
    expect(diff.changed).toBe(true);
    expect(diff.trivialOnly).toBe(true);
  });

  it('classifies pure Markdown reformatting as trivial', () => {
    const next = BASE.replace('## Payments', '### Payments').replace(
      'Subscriptions renew monthly. You can cancel at any time.',
      'Subscriptions  renew monthly. You can cancel at any time.',
    );
    const diff = diffPolicy(BASE, next);
    expect(diff.trivialOnly).toBe(true);
  });

  it('flags a substantive change and builds a marked excerpt', () => {
    const next = BASE.replace(
      'We collect your email address to operate your account.',
      'We collect your email address and location data, and may share them with partners.',
    );
    const diff = diffPolicy(BASE, next);
    expect(diff.changed).toBe(true);
    expect(diff.trivialOnly).toBe(false);
    expect(diff.excerpt).toContain('[-] We collect your email address to operate your account.');
    expect(diff.excerpt).toContain('[+] We collect your email address and location data');
    expect(diff.addedLines).toBeGreaterThan(0);
    expect(diff.removedLines).toBeGreaterThan(0);
  });

  it('pairs removed and added passages into before/after hunks', () => {
    const next = BASE.replace(
      'Subscriptions renew monthly. You can cancel at any time.',
      'Subscriptions renew monthly and cancellations take effect at the end of the billing year.',
    );
    const diff = diffPolicy(BASE, next);
    expect(diff.hunkPairs.length).toBeGreaterThan(0);
    expect(diff.hunkPairs[0]!.before).toContain('cancel at any time');
    expect(diff.hunkPairs[0]!.after).toContain('end of the billing year');
  });

  it('represents a pure addition with an empty before', () => {
    const next = `${BASE}\n## Arbitration\n\nDisputes are resolved by binding arbitration.\n`;
    const diff = diffPolicy(BASE, next);
    expect(diff.trivialOnly).toBe(false);
    const addition = diff.hunkPairs.find((h) => h.after.includes('binding arbitration'));
    expect(addition).toBeDefined();
    expect(addition!.before).toBe('');
  });

  it('caps the excerpt length', () => {
    const bigPrev = Array.from({ length: 600 }, (_, i) => `Clause ${i} says one thing.`).join('\n');
    const bigNext = Array.from({ length: 600 }, (_, i) => `Clause ${i} says another thing.`).join(
      '\n',
    );
    const diff = diffPolicy(bigPrev, bigNext);
    expect(diff.excerpt.length).toBeLessThanOrEqual(8000);
  });
});
