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
    );
    expect(merged).toHaveLength(1);
    expect(merged[0]!.evidence).toHaveLength(3);
  });

  it('resolves aliases to canonical registry entries', () => {
    const merged = mergeExtractions([item({ organization: 'Adobe Systems' })], registry);
    expect(merged[0]!.orgId).toBe('org_adobe');
    expect(merged[0]!.orgName).toBe('Adobe');
    expect(merged[0]!.productId).toBe('prod_cc');
  });

  it('resolves product aliases within the org', () => {
    const merged = mergeExtractions([item({ product: 'Creative Cloud All Apps' })], registry);
    expect(merged[0]!.productId).toBe('prod_cc');
    expect(merged[0]!.productName).toBe('Creative Cloud');
  });

  it('keeps unknown organizations unresolved but usable', () => {
    const merged = mergeExtractions([item({ organization: 'Mystery SaaS' })], registry);
    expect(merged[0]!.orgId).toBeUndefined();
    expect(merged[0]!.orgName).toBe('Mystery SaaS');
    expect(merged[0]!.orgKey).toBe('mystery saas');
  });

  it('separates different plans into different candidates', () => {
    const merged = mergeExtractions(
      [item({ plan: 'Individual' }, 'a'), item({ plan: 'Teams' }, 'b')],
      registry,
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
    );
    expect(merged[0]!.price).toBe(59.99);
    expect(merged[0]!.renewalDate).toBe('2025-11-12');
  });

  it('assigns needs_review below the confidence bar and likely above', () => {
    expect(mergeExtractions([item({ confidence: 0.6 })], registry)[0]!.status).toBe('needs_review');
    expect(mergeExtractions([item({ confidence: 0.95 })], registry)[0]!.status).toBe('likely');
  });

  it('boosts confidence when multiple independent emails agree', () => {
    const single = mergeExtractions([item({ confidence: 0.82 }, 'a')], registry)[0]!;
    const multi = mergeExtractions(
      [item({ confidence: 0.82 }, 'a'), item({ confidence: 0.82 }, 'b')],
      registry,
    )[0]!;
    expect(single.status).toBe('needs_review');
    expect(multi.confidence).toBeGreaterThan(single.confidence);
    expect(multi.status).toBe('likely');
  });

  it('drops extractions with empty organizations', () => {
    expect(mergeExtractions([item({ organization: '   ' })], registry)).toHaveLength(0);
  });
});

describe('decideCandidates', () => {
  const existingRel = (overrides: Partial<Relationship>): Relationship =>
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

  it('creates new relationships for unseen identities', () => {
    const [candidate] = mergeExtractions([item({}, 'x')], registry);
    const decisions = decideCandidates([candidate!], []);
    expect(decisions[0]!.action).toBe('create');
  });

  it('skips exact duplicates (same evidence already recorded)', () => {
    const [candidate] = mergeExtractions([item({}, 'a')], registry);
    const decisions = decideCandidates([candidate!], [existingRel({})]);
    expect(decisions[0]).toMatchObject({ action: 'skip', reason: 'duplicate' });
  });

  it('adds only new evidence to an existing relationship', () => {
    const [candidate] = mergeExtractions([item({}, 'a'), item({}, 'b')], registry);
    const decisions = decideCandidates([candidate!], [existingRel({})]);
    expect(decisions[0]!.action).toBe('update_evidence');
    if (decisions[0]!.action === 'update_evidence') {
      expect(decisions[0]!.candidate.evidence.map((e) => e.gmailMessageId)).toEqual(['b']);
    }
  });

  it('honors rejected tombstones — rescans never resurrect them', () => {
    const [candidate] = mergeExtractions([item({}, 'zzz')], registry);
    const decisions = decideCandidates([candidate!], [existingRel({ status: 'rejected' })]);
    expect(decisions[0]).toMatchObject({ action: 'skip', reason: 'rejected_tombstone' });
  });
});
