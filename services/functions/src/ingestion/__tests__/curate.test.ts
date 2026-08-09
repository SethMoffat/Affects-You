import type { CurationResult, Relationship } from '@affects-you/shared';
import {
  buildCurationItems,
  buildCurationPrompt,
  planCurationChanges,
  MAX_CURATION_ITEMS,
} from '../curate';

const DAY = 24 * 3_600_000;
const NOW = Date.parse('2026-08-09T00:00:00Z');
const days = (n: number) => NOW - n * DAY;

const rel = (overrides: Partial<Relationship>): Relationship =>
  ({
    id: 'rel1',
    userId: 'u1',
    orgName: 'Netflix',
    productName: '',
    planName: 'Premium',
    orgKey: 'netflix',
    productKey: '',
    planKey: 'premium',
    currency: 'USD',
    billingPeriod: 'monthly',
    status: 'likely',
    confidence: 0.9,
    source: 'gmail',
    evidence: [
      {
        gmailMessageId: 'm1',
        snippetHash: 'h',
        extractedAt: 1,
        messageDate: days(20),
        kind: 'receipt',
        senderDomain: 'netflix.com',
      },
    ],
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  }) as Relationship;

const verdictFor = (index: number, verdict: string, extra: object = {}): CurationResult =>
  ({ items: [{ index, verdict, ...extra }] }) as CurationResult;

function plan(rels: Relationship[], result: CurationResult) {
  const items = buildCurationItems(rels);
  return planCurationChanges(rels, items, result, NOW);
}

describe('planCurationChanges verdicts', () => {
  it('"ended" demotes a quiet machine candidate', () => {
    const r = rel({
      evidence: [
        {
          gmailMessageId: 'm1',
          snippetHash: 'h',
          extractedAt: 1,
          messageDate: days(100),
          kind: 'receipt',
        },
      ],
    });
    const changes = plan([r], verdictFor(0, 'ended', { reason: 'No receipts since spring' }));
    expect(changes).toEqual([
      {
        kind: 'status',
        id: 'rel1',
        status: 'ended',
        curation: { verdict: 'ended', reason: 'No receipts since spring', at: NOW },
      },
    ]);
  });

  it('"ended" vetoed by a receipt from three weeks ago — dropped entirely, not even a note', () => {
    // A stored 'ended' verdict would disable alerting downstream (impact
    // gate, watched count) even though the guard vetoed the status flip.
    const changes = plan([rel({})], verdictFor(0, 'ended'));
    expect(changes).toEqual([]);
  });

  it('"ended" vetoed by a documented future renewal date', () => {
    const r = rel({
      renewalDate: '2027-01-15',
      evidence: [
        {
          gmailMessageId: 'm1',
          snippetHash: 'h',
          extractedAt: 1,
          messageDate: days(100),
          kind: 'receipt',
        },
      ],
    });
    const changes = plan([r], verdictFor(0, 'ended'));
    expect(changes).toEqual([]);
  });

  it('"ended" wins on a quiet yearly sub the deterministic heuristic cannot judge', () => {
    const r = rel({
      billingPeriod: 'yearly',
      evidence: [
        {
          gmailMessageId: 'm1',
          snippetHash: 'h',
          extractedAt: 1,
          messageDate: days(300),
          kind: 'receipt',
        },
      ],
    });
    const changes = plan([r], verdictFor(0, 'ended'));
    expect(changes[0]).toMatchObject({ kind: 'status', status: 'ended' });
  });

  it('"current" resurrects a stale-ended doc', () => {
    const r = rel({
      status: 'ended',
      evidence: [
        {
          gmailMessageId: 'm1',
          snippetHash: 'h',
          extractedAt: 1,
          messageDate: days(100),
          kind: 'receipt',
        },
      ],
    });
    const changes = plan([r], verdictFor(0, 'current'));
    expect(changes[0]).toMatchObject({ kind: 'status', status: 'likely' });
  });

  it('"current" vetoed by a cancellation email — dropped entirely', () => {
    const r = rel({
      status: 'ended',
      evidence: [
        {
          gmailMessageId: 'm1',
          snippetHash: 'h',
          extractedAt: 1,
          messageDate: days(10),
          kind: 'cancellation',
        },
      ],
    });
    const changes = plan([r], verdictFor(0, 'current'));
    expect(changes).toEqual([]);
  });

  it('"not_subscription" drops a likely doc to needs_review', () => {
    const changes = plan([rel({})], verdictFor(0, 'not_subscription'));
    expect(changes[0]).toMatchObject({ kind: 'status', status: 'needs_review' });
  });

  it('"not_subscription" on an already-ended doc stays filed away (note only)', () => {
    const r = rel({
      status: 'ended',
      evidence: [
        {
          gmailMessageId: 'm1',
          snippetHash: 'h',
          extractedAt: 1,
          messageDate: days(200),
          kind: 'receipt',
        },
      ],
    });
    const changes = plan([r], verdictFor(0, 'not_subscription'));
    expect(changes[0]!.kind).toBe('note');
  });

  it('user-decided docs never change, whatever the verdict', () => {
    expect(plan([rel({ status: 'confirmed' })], verdictFor(0, 'ended'))).toEqual([]);
    expect(plan([rel({ status: 'paused' })], verdictFor(0, 'not_subscription'))).toEqual([]);
  });

  it('hallucinated indexes are ignored', () => {
    expect(plan([rel({})], verdictFor(7, 'ended'))).toEqual([]);
  });
});

describe('planCurationChanges duplicate merges', () => {
  const two = () => [
    rel({ id: 'a', planKey: 'premium', planName: 'Premium' }),
    rel({ id: 'b', planKey: '', planName: '' }),
  ];

  it('merges duplicates within the same org', () => {
    const result: CurationResult = {
      items: [
        { index: 0, verdict: 'current' },
        { index: 1, verdict: 'current', duplicateOf: 0 },
      ],
    } as CurationResult;
    const changes = plan(two(), result);
    expect(changes).toContainEqual({ kind: 'absorb', hostId: 'a', dupId: 'b' });
  });

  it('merges across brand families whose shared domain names one of the orgs', () => {
    const googleEvidence = (id: string) => [
      {
        gmailMessageId: id,
        snippetHash: 'h',
        extractedAt: 1,
        messageDate: days(5),
        kind: 'receipt' as const,
        senderDomain: 'google.com',
      },
    ];
    const rels = [
      rel({ id: 'g', orgName: 'Google', orgKey: 'google', evidence: googleEvidence('m1') }),
      rel({
        id: 'y',
        orgName: 'YouTube Premium',
        orgKey: 'youtube premium',
        evidence: googleEvidence('m2'),
      }),
    ];
    const result: CurationResult = {
      items: [
        { index: 0, verdict: 'current' },
        { index: 1, verdict: 'current', duplicateOf: 0 },
      ],
    } as CurationResult;
    const changes = plan(rels, result);
    expect(changes).toContainEqual({ kind: 'absorb', hostId: 'g', dupId: 'y' });
  });

  it('a shared payment-processor domain is NOT enough to merge two services', () => {
    const paypalEvidence = (id: string) => [
      {
        gmailMessageId: id,
        snippetHash: 'h',
        extractedAt: 1,
        messageDate: days(5),
        kind: 'receipt' as const,
        senderDomain: 'paypal.com',
      },
    ];
    const rels = [
      rel({ id: 'n', orgName: 'Notion', orgKey: 'notion', evidence: paypalEvidence('m1') }),
      rel({ id: 'f', orgName: 'Figma', orgKey: 'figma', evidence: paypalEvidence('m2') }),
    ];
    const result: CurationResult = {
      items: [
        { index: 0, verdict: 'current' },
        { index: 1, verdict: 'current', duplicateOf: 0 },
      ],
    } as CurationResult;
    const changes = plan(rels, result);
    expect(changes.some((c) => c.kind === 'absorb')).toBe(false);
  });

  it('rejects duplicate pointers across unrelated orgs', () => {
    const rels = [
      rel({ id: 'n' }),
      rel({
        id: 's',
        orgName: 'Spotify',
        orgKey: 'spotify',
        evidence: [
          {
            gmailMessageId: 'm2',
            snippetHash: 'h',
            extractedAt: 1,
            messageDate: days(5),
            kind: 'receipt',
            senderDomain: 'spotify.com',
          },
        ],
      }),
    ];
    const result: CurationResult = {
      items: [
        { index: 0, verdict: 'current' },
        { index: 1, verdict: 'current', duplicateOf: 0 },
      ],
    } as CurationResult;
    const changes = plan(rels, result);
    expect(changes.some((c) => c.kind === 'absorb')).toBe(false);
    // Falls back to the verdict instead.
    expect(changes.filter((c) => c.kind === 'note')).toHaveLength(2);
  });

  it('never follows duplicate chains', () => {
    const rels = [
      rel({ id: 'a', planKey: 'premium individual', planName: 'Premium Individual' }),
      rel({ id: 'b', planKey: 'basic', planName: 'Basic' }),
      rel({ id: 'c', planKey: 'premium', planName: 'Premium' }),
    ];
    const result: CurationResult = {
      items: [
        { index: 0, verdict: 'current' },
        { index: 1, verdict: 'current', duplicateOf: 2 },
        { index: 2, verdict: 'current', duplicateOf: 0 },
      ],
    } as CurationResult;
    const changes = plan(rels, result);
    // b → c is refused (c is itself a duplicate); c → a is allowed.
    expect(changes.some((c) => c.kind === 'absorb' && c.dupId === 'b')).toBe(false);
    expect(changes).toContainEqual({ kind: 'absorb', hostId: 'a', dupId: 'c' });
  });

  it('refuses to merge plans that are not name-subsets ("Basic" into "Premium")', () => {
    const rels = [
      rel({ id: 'p', planKey: 'premium', planName: 'Premium' }),
      rel({ id: 'b', planKey: 'basic', planName: 'Basic' }),
    ];
    const result: CurationResult = {
      items: [
        { index: 0, verdict: 'current' },
        { index: 1, verdict: 'current', duplicateOf: 0 },
      ],
    } as CurationResult;
    const changes = plan(rels, result);
    expect(changes.some((c) => c.kind === 'absorb')).toBe(false);
  });

  it('refuses an ambiguous merge when the dup fits two sibling plans', () => {
    // "Premium" fits both "Premium Duo" and "Premium Individual" — the model
    // picked one, but a wrong merge is unrecoverable, so both are refused.
    const rels = [
      rel({ id: 'duo', planKey: 'premium duo', planName: 'Premium Duo' }),
      rel({ id: 'ind', planKey: 'premium individual', planName: 'Premium Individual' }),
      rel({ id: 'gen', planKey: 'premium', planName: 'Premium' }),
    ];
    const result: CurationResult = {
      items: [
        { index: 0, verdict: 'current' },
        { index: 1, verdict: 'current' },
        { index: 2, verdict: 'current', duplicateOf: 0 },
      ],
    } as CurationResult;
    const changes = plan(rels, result);
    expect(changes.some((c) => c.kind === 'absorb')).toBe(false);
  });
});

describe('buildCurationItems', () => {
  it('excludes rejected docs, sends machine docs first, and caps the list', () => {
    const rels: Relationship[] = [
      rel({ id: 'conf', status: 'confirmed' }),
      rel({ id: 'rej', status: 'rejected' }),
      rel({ id: 'mach', status: 'likely' }),
    ];
    const items = buildCurationItems(rels);
    expect(items.map((i) => i.relId)).toEqual(['mach', 'conf']);
    expect(items[0]!.userConfirmed).toBe(false);
    expect(items[1]!.userConfirmed).toBe(true);

    const many = Array.from({ length: 120 }, (_, i) => rel({ id: `r${i}` }));
    expect(buildCurationItems(many)).toHaveLength(MAX_CURATION_ITEMS);
  });

  it('the prompt never leaks doc ids', () => {
    const items = buildCurationItems([rel({ id: 'secret-doc-id' })]);
    expect(buildCurationPrompt(items, '2026-08-09')).not.toContain('secret-doc-id');
  });
});
