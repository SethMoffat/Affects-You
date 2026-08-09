import type { Relationship } from '@affects-you/shared';
import {
  buildRegistryIndexes,
  consolidateExisting,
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
): ExtractionWithEvidence => {
  const organization = (overrides.organization as string | undefined) ?? 'Adobe';
  return {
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
      // Sender matches the claimed org (the honest case) — forged-sender
      // tests override this explicitly.
      senderDomain: `${organization.trim().toLowerCase().split(/\s+/)[0]}.com`,
    },
  };
};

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

describe('forged-sender cancellation guard (P1-5)', () => {
  const DAY = 24 * 3_600_000;
  const NOW = Date.parse('2026-08-09T00:00:00Z');
  const days = (n: number) => NOW - n * DAY;

  const forge = (org: string, sender: string, messageId: string, daysAgo: number) => {
    const forged = item({ organization: org, emailType: 'cancellation' }, messageId, days(daysAgo));
    forged.evidence.senderDomain = sender;
    return forged;
  };

  it('a cancellation from an unrelated domain cannot end a registry org subscription', () => {
    const merged = mergeExtractions(
      [item({}, 'r1', days(10)), forge('Adobe', 'evil-corp.com', 'atk', 2)],
      registry,
      NOW,
    );
    expect(merged).toHaveLength(1);
    expect(merged[0]!.status).not.toBe('ended');
    // The forged email is demoted to ordinary evidence, never 'cancellation'.
    expect(merged[0]!.evidence.find((e) => e.gmailMessageId === 'atk')?.kind).toBe('other');
  });

  it('a genuine cancellation from an official registry domain still ends it', () => {
    const legit = item({ emailType: 'cancellation' }, 'c1', days(2));
    legit.evidence.senderDomain = 'mail.adobe.com'; // subdomain of the official domain
    const merged = mergeExtractions([item({}, 'r1', days(10)), legit], registry, NOW);
    expect(merged[0]!.status).toBe('ended');
  });

  it('unregistered orgs: the sender must NAME the org', () => {
    const good = mergeExtractions(
      [forge('Fastmail', 'fastmail.com', 'g1', 2)],
      registry,
      NOW,
    );
    expect(good[0]!.status).toBe('ended');

    const bad = mergeExtractions(
      [
        item({ organization: 'Fastmail' }, 'r1', days(10)),
        forge('Fastmail', 'totally-legit-billing.com', 'b1', 2),
      ],
      registry,
      NOW,
    );
    expect(bad[0]!.status).not.toBe('ended');
  });

  it('a cancellation with no sender domain at all is never trusted', () => {
    const anon = item({ emailType: 'cancellation' }, 'c1', days(2));
    delete (anon.evidence as { senderDomain?: string }).senderDomain;
    const merged = mergeExtractions([item({}, 'r1', days(10)), anon], registry, NOW);
    expect(merged[0]!.status).not.toBe('ended');
  });
});

describe('duplicate folding (refined delivery)', () => {
  const DAY = 24 * 3_600_000;
  const NOW = Date.parse('2026-08-09T00:00:00Z');
  const days = (n: number) => NOW - n * DAY;

  it('folds generic receipts into their specific sibling — one candidate, specific identity', () => {
    const merged = mergeExtractions(
      [
        item({ organization: 'Netflix', product: '', plan: '' }, 'g1', days(10)),
        item({ organization: 'Netflix', product: '', plan: 'Premium' }, 's1', days(40)),
      ],
      registry,
      NOW,
    );
    expect(merged).toHaveLength(1);
    expect(merged[0]!.planKey).toBe('premium');
    expect(merged[0]!.planName).toBe('Premium');
    expect(merged[0]!.evidence).toHaveLength(2);
  });

  it('a product that just repeats the company name does not splinter identity', () => {
    const merged = mergeExtractions(
      [
        item({ organization: 'Netflix', product: 'Netflix', plan: 'Premium' }, 'a', days(5)),
        item({ organization: 'Netflix', product: '', plan: 'Premium' }, 'b', days(10)),
      ],
      registry,
      NOW,
    );
    expect(merged).toHaveLength(1);
    expect(merged[0]!.productKey).toBe('');
  });

  it('word-subset plan variants merge ("Premium" ⊆ "Premium Individual")', () => {
    const merged = mergeExtractions(
      [
        item({ organization: 'Spotify', product: '', plan: 'Premium' }, 'a', days(5)),
        item({ organization: 'Spotify', product: '', plan: 'Premium Individual' }, 'b', days(10)),
        item({ organization: 'Spotify', product: '', plan: 'Premium Individual' }, 'c', days(40)),
      ],
      registry,
      NOW,
    );
    expect(merged).toHaveLength(1);
    expect(merged[0]!.planKey).toBe('premium individual');
    expect(merged[0]!.evidence).toHaveLength(3);
  });

  it('one email extracted under two name variants counts once', () => {
    const merged = mergeExtractions(
      [
        item({ organization: 'Netflix', product: '', plan: '' }, 'same', days(5)),
        item({ organization: 'Netflix', product: 'Netflix', plan: 'Premium' }, 'same', days(5)),
      ],
      registry,
      NOW,
    );
    expect(merged).toHaveLength(1);
    expect(merged[0]!.evidence).toHaveLength(1);
  });

  it('with several INCOMPATIBLE plans, the generic group stands alone (no guessing)', () => {
    // Merging the generic receipts into either plan could contaminate the
    // wrong one — deterministic code refuses; curation may merge later.
    const merged = mergeExtractions(
      [
        item({ organization: 'Netflix', product: '', plan: '' }, 'g', days(3)),
        item({ organization: 'Netflix', product: '', plan: 'Premium' }, 'p1', days(20)),
        item({ organization: 'Netflix', product: '', plan: 'Basic' }, 'b1', days(300)),
      ],
      registry,
      NOW,
    );
    expect(merged).toHaveLength(3);
  });

  it('never merges sibling products that only share a brand word (Xbox case)', () => {
    // 'xbox' ⊑ 'xbox game pass ultimate' AND 'xbox' ⊑ 'xbox live gold', but
    // GPU and Live Gold are two REAL subscriptions — none of the three may
    // swallow the others.
    const merged = mergeExtractions(
      [
        item({ organization: 'Microsoft', product: 'Xbox', plan: '' }, 'x1', days(5)),
        item({ organization: 'Microsoft', product: 'Xbox', plan: '' }, 'x2', days(35)),
        item({ organization: 'Microsoft', product: 'Xbox', plan: '' }, 'x3', days(65)),
        item(
          { organization: 'Microsoft', product: 'Xbox Game Pass Ultimate', plan: '' },
          'gpu',
          days(10),
        ),
        item({ organization: 'Microsoft', product: 'Xbox Live Gold', plan: '' }, 'gold', days(12)),
      ],
      registry,
      NOW,
    );
    expect(merged).toHaveLength(3);
    expect(merged.find((m) => m.productKey === 'xbox game pass ultimate')?.evidence).toHaveLength(1);
    expect(merged.find((m) => m.productKey === 'xbox live gold')?.evidence).toHaveLength(1);
  });

  it('product-slot and plan-slot groups never cross-merge (Kindle/Audible case)', () => {
    const merged = mergeExtractions(
      [
        item({ organization: 'Amazon', product: 'Kindle Unlimited', plan: '' }, 'k1', days(10)),
        item({ organization: 'Amazon', product: 'Kindle Unlimited', plan: '' }, 'k2', days(40)),
        item(
          {
            organization: 'Amazon',
            product: '',
            plan: 'Audible Premium Plus',
            price: 14.95,
          },
          'a1',
          days(5),
        ),
      ],
      registry,
      NOW,
    );
    expect(merged).toHaveLength(2);
    const kindle = merged.find((m) => m.productKey === 'kindle unlimited');
    expect(kindle?.evidence).toHaveLength(2);
    expect(kindle?.price).toBeUndefined(); // Audible's price stays with Audible
  });

  it('an ambiguous org-level cancellation stands alone instead of killing a sibling', () => {
    const merged = mergeExtractions(
      [
        item({ organization: 'Amazon', product: 'Audible', plan: '' }, 'au1', days(30)),
        item({ organization: 'Amazon', product: 'Audible', plan: '' }, 'au2', days(60)),
        item({ organization: 'Amazon', product: 'Kindle Unlimited', plan: '' }, 'k1', days(40)),
        item(
          { organization: 'Amazon', product: '', plan: '', emailType: 'cancellation' },
          'c1',
          days(1),
        ),
      ],
      registry,
      NOW,
    );
    expect(merged).toHaveLength(3);
    expect(merged.find((m) => m.productKey === 'audible')?.status).not.toBe('ended');
    expect(merged.find((m) => m.productKey === '')?.status).toBe('ended');
  });

  it('price and currency always come from the same email', () => {
    const merged = mergeExtractions(
      [
        item({ price: 9.99, currency: 'EUR' }, 'eur', days(2)),
        item({ currency: 'USD' }, 'usd', days(1)),
      ],
      registry,
      NOW,
    );
    expect(merged[0]!.price).toBe(9.99);
    expect(merged[0]!.currency).toBe('EUR');
  });

  it('two extractions from ONE email never earn the multi-email confidence boost', () => {
    const merged = mergeExtractions(
      [
        item({ confidence: 0.82, plan: '' }, 'same', days(2)),
        item({ confidence: 0.82, plan: 'Individual' }, 'same', days(2)),
      ],
      registry,
      NOW,
    );
    expect(merged).toHaveLength(1);
    expect(merged[0]!.status).toBe('needs_review'); // 0.82, no boost
  });

  it('price veto: a subset-named plan at a different price never folds (QA sim finding)', () => {
    const merged = mergeExtractions(
      [
        item({ organization: 'Netflix', product: '', plan: 'Standard', price: 15.49 }, 'a', days(200)),
        item(
          { organization: 'Netflix', product: '', plan: 'Standard with ads', price: 6.99 },
          'b',
          days(5),
        ),
        item(
          { organization: 'Netflix', product: '', plan: 'Standard with ads', price: 6.99 },
          'c',
          days(35),
        ),
      ],
      registry,
      NOW,
    );
    expect(merged).toHaveLength(2);
    expect(merged.find((m) => m.planKey === 'standard')?.status).toBe('ended'); // stale
  });

  it('price tiebreak: variant receipts join the sibling with the SAME price (QA sim finding)', () => {
    const merged = mergeExtractions(
      [
        item({ organization: 'Spotify', product: '', plan: 'Premium', price: 11.99 }, 'v1', days(4)),
        item(
          { organization: 'Spotify', product: '', plan: 'Premium Individual', price: 11.99 },
          'i1',
          days(35),
        ),
        item({ organization: 'Spotify', product: '', plan: 'Premium Duo', price: 16.99 }, 'd1', days(10)),
        item({ organization: 'Spotify', product: '', plan: 'Premium Duo', price: 16.99 }, 'd2', days(40)),
      ],
      registry,
      NOW,
    );
    expect(merged).toHaveLength(2);
    const individual = merged.find((m) => m.planKey === 'premium individual');
    expect(individual?.evidence).toHaveLength(2); // variant receipt joined here
  });

  it('numeric tiers never merge by containment ("tier 1" vs "tier 12")', () => {
    const merged = mergeExtractions(
      [
        item({ organization: 'CloudCo', product: '', plan: 'Tier 1' }, 'a', days(5)),
        item({ organization: 'CloudCo', product: '', plan: 'Tier 12' }, 'b', days(5)),
      ],
      registry,
      NOW,
    );
    expect(merged).toHaveLength(2);
  });
});

describe('compatible matching against stored docs (refined delivery)', () => {
  const DAY = 24 * 3_600_000;
  const NOW = Date.parse('2026-08-09T00:00:00Z');
  const days = (n: number) => NOW - n * DAY;

  const netflixItem = (plan: string, msgId: string, date: number) =>
    item({ organization: 'Netflix', product: '', plan, price: 22.99 }, msgId, date);

  const genericStored = (overrides: Partial<Relationship> = {}) =>
    existingRelFactory({
      id: 'gen',
      orgName: 'Netflix',
      orgKey: 'netflix',
      productName: '',
      productKey: '',
      planName: '',
      planKey: '',
      status: 'likely',
      evidence: [
        { gmailMessageId: 'old', snippetHash: 'h', extractedAt: 1, messageDate: days(30) },
      ],
      ...overrides,
    });

  it('a specific candidate updates the stored generic doc instead of creating a double', () => {
    const [candidate] = mergeExtractions([netflixItem('Premium', 'n1', days(5))], registry, NOW);
    const decisions = decideCandidates([candidate!], [genericStored()], NOW);
    expect(decisions[0]!.action).toBe('update_evidence');
    if (decisions[0]!.action === 'update_evidence') {
      expect(decisions[0]!.patch).toMatchObject({ planKey: 'premium', planName: 'Premium' });
    }
  });

  it('never sharpens the identity of user-confirmed docs', () => {
    const [candidate] = mergeExtractions([netflixItem('Premium', 'n1', days(5))], registry, NOW);
    const decisions = decideCandidates(
      [candidate!],
      [genericStored({ status: 'confirmed' })],
      NOW,
    );
    expect(decisions[0]!.action).toBe('update_evidence');
    if (decisions[0]!.action === 'update_evidence') {
      expect(decisions[0]!.patch).toBeUndefined();
    }
  });

  it('a rejected specific variant tombstones its generic candidate', () => {
    const [candidate] = mergeExtractions([netflixItem('', 'n1', days(5))], registry, NOW);
    const decisions = decideCandidates(
      [candidate!],
      [genericStored({ planKey: 'premium', planName: 'Premium', status: 'rejected' })],
      NOW,
    );
    expect(decisions[0]).toMatchObject({ action: 'skip', reason: 'rejected_tombstone' });
  });

  it('two different plans never both rewrite the same generic doc', () => {
    const candidates = mergeExtractions(
      [netflixItem('Premium', 'p', days(5)), netflixItem('Basic', 'b', days(5))],
      registry,
      NOW,
    );
    expect(candidates).toHaveLength(2);
    const decisions = decideCandidates(candidates, [genericStored()], NOW);
    const actions = decisions.map((d) => d.action).sort();
    expect(actions).toEqual(['create', 'update_evidence']);
  });

  it('a generic candidate facing two incompatible stored docs stands alone (no wrong-kill)', () => {
    // Org-level cancellation candidate; stored Premium AND Basic docs. It
    // must not pick one and mark_ended it — it creates its own entry.
    const [candidate] = mergeExtractions(
      [
        item(
          { organization: 'Netflix', product: '', plan: '', emailType: 'cancellation' },
          'c1',
          days(1),
        ),
      ],
      registry,
      NOW,
    );
    const premium = genericStored({ id: 'p', planKey: 'premium', planName: 'Premium' });
    const basic = genericStored({ id: 'b', planKey: 'basic', planName: 'Basic' });
    const decisions = decideCandidates([candidate!], [premium, basic], NOW);
    expect(decisions[0]!.action).toBe('create');
  });

  it('legacy docs whose product repeats the org still match their clean twin', () => {
    // Old algorithm wrote productKey === orgKey ('Netflix / Netflix').
    const legacy = genericStored({
      id: 'legacy',
      productKey: 'netflix',
      productName: 'Netflix',
      planKey: 'premium',
      planName: 'Premium',
    });
    const [candidate] = mergeExtractions([netflixItem('Premium', 'n1', days(5))], registry, NOW);
    const decisions = decideCandidates([candidate!], [legacy], NOW);
    expect(decisions[0]!.action).toBe('update_evidence');
  });

  it('a tombstone absorbs ANY number of compatible candidates without being claimed', () => {
    // Rejected generic "Netflix" tombstone; Premium and Basic candidates
    // both hit it. The second must NOT slip past a "claimed" tombstone and
    // resurrect the identity.
    const rejected = genericStored({ id: 'tomb', status: 'rejected' });
    const candidates = mergeExtractions(
      [netflixItem('Premium', 'p1', days(5)), netflixItem('Basic', 'b1', days(6))],
      registry,
      NOW,
    );
    expect(candidates).toHaveLength(2);
    const decisions = decideCandidates(candidates, [rejected], NOW);
    for (const d of decisions) {
      expect(d).toMatchObject({ action: 'skip', reason: 'rejected_tombstone' });
    }
  });
});

describe('consolidateExisting (stored duplicate cleanup)', () => {
  it('absorbs a stored generic duplicate into its specific twin', () => {
    const generic = existingRelFactory({
      id: 'g',
      productName: '',
      productKey: '',
      planName: '',
      planKey: '',
      status: 'likely',
    });
    const specific = existingRelFactory({ id: 's', status: 'likely' });
    expect(consolidateExisting([generic, specific])).toEqual([{ hostId: 's', dupId: 'g' }]);
  });

  it('machine duplicates merge INTO user-confirmed docs, never the reverse', () => {
    const confirmedDoc = existingRelFactory({ id: 'c', status: 'confirmed' });
    const machine = existingRelFactory({
      id: 'm',
      productKey: '',
      productName: '',
      planKey: '',
      planName: '',
      status: 'likely',
    });
    expect(consolidateExisting([machine, confirmedDoc])).toEqual([{ hostId: 'c', dupId: 'm' }]);
  });

  it('a machine duplicate of a rejected doc disappears into the tombstone', () => {
    const rejected = existingRelFactory({ id: 'r', status: 'rejected' });
    const machine = existingRelFactory({
      id: 'm',
      productKey: '',
      productName: '',
      planKey: '',
      planName: '',
      status: 'needs_review',
    });
    expect(consolidateExisting([machine, rejected])).toEqual([{ hostId: 'r', dupId: 'm' }]);
  });

  it('distinct plans are never merged', () => {
    const individual = existingRelFactory({ id: 'a', status: 'likely' });
    const teams = existingRelFactory({
      id: 'b',
      planName: 'Teams',
      planKey: 'teams',
      status: 'likely',
    });
    expect(consolidateExisting([individual, teams])).toEqual([]);
  });

  it('user-decided docs are never absorbed', () => {
    const confirmedA = existingRelFactory({ id: 'a', status: 'confirmed' });
    const confirmedB = existingRelFactory({
      id: 'b',
      productKey: '',
      productName: '',
      planKey: '',
      planName: '',
      status: 'confirmed',
    });
    expect(consolidateExisting([confirmedA, confirmedB])).toEqual([]);
  });

  it('a generic doc with two incompatible detailed siblings is left alone', () => {
    const generic = existingRelFactory({
      id: 'g',
      productKey: '',
      productName: '',
      planKey: '',
      planName: '',
      status: 'likely',
    });
    const audible = existingRelFactory({
      id: 'au',
      productKey: 'audible',
      productName: 'Audible',
      planKey: '',
      planName: '',
      status: 'likely',
    });
    const kindle = existingRelFactory({
      id: 'k',
      productKey: 'kindle unlimited',
      productName: 'Kindle Unlimited',
      planKey: '',
      planName: '',
      status: 'confirmed',
    });
    expect(consolidateExisting([generic, audible, kindle])).toEqual([]);
  });

  it('cross-slot stored docs (product-only vs plan-only) never merge', () => {
    const kindle = existingRelFactory({
      id: 'k',
      productKey: 'kindle unlimited',
      productName: 'Kindle Unlimited',
      planKey: '',
      planName: '',
      status: 'likely',
    });
    const audible = existingRelFactory({
      id: 'a',
      productKey: '',
      productName: '',
      planKey: 'audible premium plus',
      planName: 'Audible Premium Plus',
      status: 'likely',
    });
    expect(consolidateExisting([kindle, audible])).toEqual([]);
  });

  it('legacy product-repeats-org docs fold into their clean twin', () => {
    const legacy = existingRelFactory({
      id: 'legacy',
      orgKey: 'netflix',
      orgName: 'Netflix',
      productKey: 'netflix',
      productName: 'Netflix',
      planKey: 'premium',
      planName: 'Premium',
      status: 'likely',
      evidence: [],
    });
    const clean = existingRelFactory({
      id: 'clean',
      orgKey: 'netflix',
      orgName: 'Netflix',
      productKey: '',
      productName: '',
      planKey: 'premium',
      planName: 'Premium',
      status: 'likely',
      evidence: [
        { gmailMessageId: 'a', snippetHash: 'h', extractedAt: 1 },
        { gmailMessageId: 'b', snippetHash: 'h', extractedAt: 1 },
      ],
    });
    expect(consolidateExisting([legacy, clean])).toEqual([{ hostId: 'clean', dupId: 'legacy' }]);
  });
});
