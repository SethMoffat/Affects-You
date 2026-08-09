import type { Relationship } from '@affects-you/shared';
import {
  buildRegistryIndexes,
  decideCandidates,
  mergeExtractions,
  type ExtractionWithEvidence,
} from '../merge';

const registry = buildRegistryIndexes(
  [
    {
      id: 'org_adobe',
      name: 'Adobe',
      aliases: ['adobe inc', 'adobe systems'],
      domains: ['adobe.com'],
      countries: [],
      status: 'active',
      createdAt: 1,
      updatedAt: 1,
    },
    {
      id: 'org_github',
      name: 'GitHub',
      aliases: [],
      domains: ['github.com'],
      countries: [],
      status: 'active',
      createdAt: 1,
      updatedAt: 1,
    },
  ],
  new Map([
    [
      'org_adobe',
      [
        {
          id: 'prod_cc',
          orgId: 'org_adobe',
          name: 'Creative Cloud',
          aliases: ['creative cloud all apps'],
          plans: [],
          status: 'active' as const,
          createdAt: 1,
          updatedAt: 1,
        },
      ],
    ],
  ]),
);

const TEST_NOW = 10_000;

const item = (
  overrides: Partial<ExtractionWithEvidence['extraction']>,
  messageId = 'msg1',
  messageDate = 1000,
): ExtractionWithEvidence => ({
  extraction: {
    organization: 'Adobe',
    product: 'Creative Cloud',
    plan: 'Individual',
    billingPeriod: 'monthly',
    emailType: 'receipt',
    confidence: 0.9,
    ...overrides,
  } as ExtractionWithEvidence['extraction'],
  evidence: {
    gmailMessageId: messageId,
    snippetHash: `hash-${messageId}`,
    extractedAt: 1,
    messageDate,
  },
});

describe('mergeExtractions', () => {
  it('groups duplicate emails into one candidate with merged evidence', () => {
    const merged = mergeExtractions(
      [item({}, 'a', 1000), item({}, 'b', 2000), item({}, 'c', 3000)],
      registry,
      TEST_NOW,
    );
    expect(merged).toHaveLength(1);
    expect(merged[0]!.evidence).toHaveLength(3);
  });

  it('resolves aliases to canonical registry entries', () => {
    const merged = mergeExtractions([item({ organization: 'Adobe Systems' })], registry, TEST_NOW);
    expect(merged[0]!.orgId).toBe('org_adobe');
    expect(merged[0]!.orgName).toBe('Adobe');
    expect(merged[0]!.productId).toBe('prod_cc');
  });

  it('resolves product aliases within the org', () => {
    const merged = mergeExtractions(
      [item({ product: 'Creative Cloud All Apps' })],
      registry,
      TEST_NOW,
    );
    expect(merged[0]!.productId).toBe('prod_cc');
    expect(merged[0]!.productName).toBe('Creative Cloud');
  });

  it('keeps unknown organizations unresolved but usable', () => {
    const merged = mergeExtractions([item({ organization: 'Mystery SaaS' })], registry, TEST_NOW);
    expect(merged[0]!.orgId).toBeUndefined();
    expect(merged[0]!.orgName).toBe('Mystery SaaS');
    expect(merged[0]!.orgKey).toBe('mystery saas');
  });

  it('separates different plans into different candidates', () => {
    const merged = mergeExtractions(
      [item({ plan: 'Individual' }, 'a'), item({ plan: 'Teams' }, 'b')],
      registry,
      TEST_NOW,
    );
    expect(merged).toHaveLength(2);
  });

  it('prefers the freshest email for prices and the latest renewal date', () => {
    const merged = mergeExtractions(
      [
        item({ price: 54.99, renewalDate: '2025-01-12' }, 'old', 1000),
        item({ price: 59.99, renewalDate: '2025-11-12' }, 'new', 5000),
      ],
      registry,
      TEST_NOW,
    );
    expect(merged[0]!.price).toBe(59.99);
    expect(merged[0]!.renewalDate).toBe('2025-11-12');
  });

  it('assigns needs_review below the confidence bar and likely above', () => {
    expect(mergeExtractions([item({ confidence: 0.6 })], registry, TEST_NOW)[0]!.status).toBe(
      'needs_review',
    );
    expect(mergeExtractions([item({ confidence: 0.95 })], registry, TEST_NOW)[0]!.status).toBe(
      'likely',
    );
  });

  it('boosts confidence when multiple independent emails agree', () => {
    const single = mergeExtractions([item({ confidence: 0.82 }, 'a')], registry, TEST_NOW)[0]!;
    const multi = mergeExtractions(
      [item({ confidence: 0.82 }, 'a'), item({ confidence: 0.82 }, 'b')],
      registry,
      TEST_NOW,
    )[0]!;
    expect(single.status).toBe('needs_review');
    expect(multi.confidence).toBeGreaterThan(single.confidence);
    expect(multi.status).toBe('likely');
  });

  it('drops extractions with empty organizations', () => {
    expect(mergeExtractions([item({ organization: '   ' })], registry, TEST_NOW)).toHaveLength(0);
  });
});

const existingRelFactory = (overrides: Partial<Relationship>): Relationship =>
  ({
    id: 'rel1',
    userId: 'u1',
    orgName: 'Adobe',
    productName: 'Creative Cloud',
    planName: 'Individual',
    orgKey: 'adobe',
    productKey: 'creative cloud',
    planKey: 'individual',
    currency: 'USD',
    billingPeriod: 'monthly',
    status: 'confirmed',
    confidence: 1,
    source: 'gmail',
    evidence: [{ gmailMessageId: 'a', snippetHash: 'h', extractedAt: 1 }],
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  }) as Relationship;

describe('decideCandidates', () => {
  const existingRel = existingRelFactory;

  it('creates new relationships for unseen identities', () => {
    const [candidate] = mergeExtractions([item({}, 'x')], registry, TEST_NOW);
    const decisions = decideCandidates([candidate!], [], TEST_NOW);
    expect(decisions[0]!.action).toBe('create');
  });

  it('skips exact duplicates (same evidence already recorded)', () => {
    const [candidate] = mergeExtractions([item({}, 'a')], registry, TEST_NOW);
    const decisions = decideCandidates([candidate!], [existingRel({})], TEST_NOW);
    expect(decisions[0]).toMatchObject({ action: 'skip', reason: 'duplicate' });
  });

  it('adds only new evidence to an existing relationship', () => {
    const [candidate] = mergeExtractions([item({}, 'a'), item({}, 'b')], registry, TEST_NOW);
    const decisions = decideCandidates([candidate!], [existingRel({})], TEST_NOW);
    expect(decisions[0]!.action).toBe('update_evidence');
    if (decisions[0]!.action === 'update_evidence') {
      expect(decisions[0]!.candidate.evidence.map((e) => e.gmailMessageId)).toEqual(['b']);
    }
  });

  it('honors rejected tombstones — rescans never resurrect them', () => {
    const [candidate] = mergeExtractions([item({}, 'zzz')], registry, TEST_NOW);
    const decisions = decideCandidates(
      [candidate!],
      [existingRel({ status: 'rejected' })],
      TEST_NOW,
    );
    expect(decisions[0]).toMatchObject({ action: 'skip', reason: 'rejected_tombstone' });
  });
});

describe('lifecycle-aware merging', () => {
  const DAY = 24 * 3_600_000;
  const NOW = Date.parse('2026-08-09T00:00:00Z');
  const days = (n: number) => NOW - n * DAY;

  it('a cancellation email newer than receipts makes the candidate ended', () => {
    const merged = mergeExtractions(
      [
        item({ emailType: 'cancellation' }, 'c1', days(10)),
        item({}, 'r1', days(40)),
        item({}, 'r2', days(70)),
      ],
      registry,
      NOW,
    );
    expect(merged[0]!.status).toBe('ended');
  });

  it('stale monthly evidence makes the candidate ended', () => {
    const merged = mergeExtractions(
      [item({}, 'r1', days(200)), item({}, 'r2', days(230))],
      registry,
      NOW,
    );
    expect(merged[0]!.status).toBe('ended');
  });

  it('fresh evidence keeps candidates likely as before', () => {
    const merged = mergeExtractions([item({ confidence: 0.95 }, 'r1', days(5))], registry, NOW);
    expect(merged[0]!.status).toBe('likely');
  });

  it('evidence carries the email kind for later reassessment', () => {
    const merged = mergeExtractions(
      [item({ emailType: 'cancellation' }, 'c1', days(1))],
      registry,
      NOW,
    );
    expect(merged[0]!.evidence[0]!.kind).toBe('cancellation');
  });

  it('demotes an un-reviewed existing candidate that now looks ended', () => {
    const [candidate] = mergeExtractions(
      [item({ emailType: 'cancellation' }, 'newmsg', days(2))],
      registry,
      NOW,
    );
    const decisions = decideCandidates(
      [candidate!],
      [existingRelFactory({ status: 'likely' })],
      NOW,
    );
    expect(decisions[0]).toMatchObject({ action: 'mark_ended' });
  });

  it('reactivates an ended relationship when fresh receipts arrive', () => {
    const [candidate] = mergeExtractions([item({}, 'fresh', days(3))], registry, NOW);
    const decisions = decideCandidates(
      [candidate!],
      [existingRelFactory({ status: 'ended' })],
      NOW,
    );
    expect(decisions[0]).toMatchObject({ action: 'reactivate' });
  });

  it('never auto-changes user-confirmed relationships, even when ended-looking', () => {
    const [candidate] = mergeExtractions(
      [item({ emailType: 'cancellation' }, 'newmsg', days(2))],
      registry,
      NOW,
    );
    const decisions = decideCandidates(
      [candidate!],
      [existingRelFactory({ status: 'confirmed' })],
      NOW,
    );
    expect(decisions[0]!.action).toBe('update_evidence');
  });
});

describe('lifecycle regressions (adversarial review findings)', () => {
  const DAY = 24 * 3_600_000;
  const NOW = Date.parse('2026-08-09T00:00:00Z');
  const days = (n: number) => NOW - n * DAY;

  it('fresh STORED evidence protects against a stale partial-rescan batch', () => {
    // The rescan batch only re-found a 200-day-old receipt (caps/misses),
    // but the doc itself holds a 5-day-old receipt. Union wins: no demotion.
    const [candidate] = mergeExtractions([item({}, 'old-receipt', days(200))], registry, NOW);
    const match = existingRelFactory({
      status: 'likely',
      evidence: [
        {
          gmailMessageId: 'old-receipt',
          snippetHash: 'h1',
          extractedAt: 1,
          messageDate: days(200),
        },
        { gmailMessageId: 'fresh', snippetHash: 'h2', extractedAt: 1, messageDate: days(5) },
      ],
    });
    const decisions = decideCandidates([candidate!], [match], NOW);
    expect(decisions[0]!.action).not.toBe('mark_ended');
  });

  it('reactivates a falsely-ended doc even when its fresh receipt is already stored', () => {
    const [candidate] = mergeExtractions([item({}, 'fresh', days(5))], registry, NOW);
    const match = existingRelFactory({
      status: 'ended',
      evidence: [
        { gmailMessageId: 'fresh', snippetHash: 'h', extractedAt: 1, messageDate: days(5) },
      ],
    });
    const decisions = decideCandidates([candidate!], [match], NOW);
    expect(decisions[0]!.action).toBe('reactivate');
  });

  it('mark_ended carries only NEW evidence — no duplicate arrayUnion entries', () => {
    const [candidate] = mergeExtractions(
      [item({ emailType: 'cancellation' }, 'cancel-msg', days(2)), item({}, 'known', days(120))],
      registry,
      NOW,
    );
    const match = existingRelFactory({
      status: 'likely',
      evidence: [
        { gmailMessageId: 'known', snippetHash: 'h', extractedAt: 1, messageDate: days(120) },
      ],
    });
    const decisions = decideCandidates([candidate!], [match], NOW);
    expect(decisions[0]!.action).toBe('mark_ended');
    if (decisions[0]!.action === 'mark_ended') {
      expect(decisions[0]!.candidate.evidence.map((e) => e.gmailMessageId)).toEqual(['cancel-msg']);
    }
  });

  it('plan-less cancellation emails fold into their sibling group', () => {
    // Receipt group: Adobe|creative cloud|individual. Cancellation email has
    // no plan — must END that group, not spawn a parallel "ended" twin.
    const merged = mergeExtractions(
      [item({}, 'r1', days(40)), item({ plan: '', emailType: 'cancellation' }, 'c1', days(3))],
      registry,
      NOW,
    );
    expect(merged).toHaveLength(1);
    expect(merged[0]!.planKey).toBe('individual');
    expect(merged[0]!.status).toBe('ended');
  });

  it('a lone cancellation with no sibling still stands as its own ended candidate', () => {
    const merged = mergeExtractions(
      [
        item(
          { organization: 'OldCo', product: '', plan: '', emailType: 'cancellation' },
          'c1',
          days(3),
        ),
      ],
      registry,
      NOW,
    );
    expect(merged).toHaveLength(1);
    expect(merged[0]!.status).toBe('ended');
  });
});
