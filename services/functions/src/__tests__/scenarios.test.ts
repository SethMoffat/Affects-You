/**
 * Realistic end-to-end scenarios across the pure pipeline:
 * extract → normalize → hash → diff → analyze → match → severity.
 * Gemini is faked; Firestore/Storage I/O layers are exercised by their own
 * idempotency guards (deterministic ids) and rules tests.
 */
import type { ChangeEvent, Relationship } from '@affects-you/shared';
import { RadarAnalysisSchema } from '@affects-you/shared';
import { deterministicId, sha256 } from '../lib/ids';
import { setGenerateImplForTests } from '../lib/gemini';
import { analyzeChange } from '../radar/analyze';
import { evaluateSnapshot } from '../radar/evaluate';
import { extractReadableText } from '../radar/normalize';
import { composeImpactCopy, computeDelta, matchRelationship } from '../impact/match';
import { severityFor } from '../notify/severity';
import { decideCandidates, mergeExtractions, buildRegistryIndexes } from '../ingestion/merge';

const page = (body: string) => `<html><body><main>${body}</main>
  <script>track(${Math.random()})</script>
  <div class="cookie-banner"><p>We value your privacy</p></div>
</body></html>`;

const ADOBE_OLD = page(`<h1>Creative Cloud plans</h1>
  <p>Individual</p><p>US$59.99/mo</p><li>All apps</li>`);
const ADOBE_NEW = page(`<h1>Creative Cloud plans</h1>
  <p>Individual</p><p>US$69.99/mo</p><li>All apps</li>`);

const analyzeArgs = {
  apiKey: 'test',
  model: 'test',
  orgName: 'Adobe',
  productName: 'Creative Cloud',
  sourceKind: 'pricing',
  sourceLabel: 'CC plans',
  url: 'https://example.com/plans',
};

const ccIndividual = (overrides: Partial<Relationship> = {}): Relationship => ({
  id: 'rel1',
  userId: 'user1',
  orgId: 'org_adobe',
  productId: 'prod_cc',
  orgName: 'Adobe',
  productName: 'Creative Cloud',
  planName: 'Individual',
  orgKey: 'adobe',
  productKey: 'creative cloud',
  planKey: 'individual',
  price: 59.99,
  currency: 'USD',
  billingPeriod: 'monthly',
  renewalDate: '2026-11-20',
  status: 'confirmed',
  confidence: 1,
  source: 'gmail',
  evidence: [],
  createdAt: 1,
  updatedAt: 1,
  ...overrides,
});

function toChangeEvent(
  analysis: NonNullable<Awaited<ReturnType<typeof analyzeChange>>>,
): ChangeEvent {
  return {
    id: 'ce1',
    sourceId: 'src1',
    orgId: 'org_adobe',
    productId: 'prod_cc',
    detectedAt: 1,
    eventTypes: analysis.eventTypes as ChangeEvent['eventTypes'],
    summary: analysis.summary,
    details: {
      affectedPlans: analysis.affectedPlans,
      oldState: analysis.oldState,
      newState: analysis.newState,
      oldPrices: analysis.oldPrices.map((p) => ({
        plan: p.plan,
        ...(p.price != null ? { price: p.price } : {}),
        ...(p.currency ? { currency: p.currency } : {}),
        ...(p.billingPeriod ? { billingPeriod: p.billingPeriod } : {}),
      })),
      newPrices: analysis.newPrices.map((p) => ({
        plan: p.plan,
        ...(p.price != null ? { price: p.price } : {}),
        ...(p.currency ? { currency: p.currency } : {}),
        ...(p.billingPeriod ? { billingPeriod: p.billingPeriod } : {}),
      })),
      ...(analysis.effectiveDate ? { effectiveDate: analysis.effectiveDate } : {}),
      geography: analysis.geography,
      conditions: analysis.conditions,
    },
    confidence: analysis.confidence,
    status: 'confirmed',
    newSnapshotId: 'snap2',
    diffExcerpt: '',
    model: 'test',
    createdAt: 1,
    updatedAt: 1,
  };
}

afterEach(() => setGenerateImplForTests(async () => '{}'));

describe('Scenario: Adobe pricing change affecting a subscriber', () => {
  it('flows change → event → impact → severity end to end', async () => {
    // Radar sees a real diff.
    const oldText = extractReadableText(ADOBE_OLD);
    const newText = extractReadableText(ADOBE_NEW);
    const evaluation = evaluateSnapshot({
      prevHash: sha256(oldText),
      prevText: oldText,
      newHash: sha256(newText),
      newText,
    });
    expect(evaluation.kind).toBe('analyze');
    if (evaluation.kind !== 'analyze') return;
    expect(evaluation.diff.excerpt).toContain('[+] US$69.99/mo');

    // Gemini classifies it (faked, schema-checked).
    setGenerateImplForTests(async () =>
      JSON.stringify({
        isMaterial: true,
        eventTypes: ['PRICE_CHANGE'],
        summary: 'Creative Cloud Individual rises from $59.99 to $69.99/month.',
        affectedPlans: ['Individual'],
        oldState: '$59.99/month',
        newState: '$69.99/month',
        oldPrices: [
          { plan: 'Individual', price: 59.99, currency: 'USD', billingPeriod: 'monthly' },
        ],
        newPrices: [
          { plan: 'Individual', price: 69.99, currency: 'USD', billingPeriod: 'monthly' },
        ],
        effectiveDate: '2026-11-12',
        geography: [],
        conditions: '',
        confidence: 0.95,
      }),
    );
    const analysis = await analyzeChange({ ...analyzeArgs, diffExcerpt: evaluation.diff.excerpt });
    expect(analysis?.isMaterial).toBe(true);

    // Impact Engine matches the affected user deterministically.
    const event = toChangeEvent(analysis!);
    const verdict = matchRelationship(event, ccIndividual());
    expect(verdict.decision).toBe('applies');

    const delta = computeDelta(event, ccIndividual())!;
    expect(delta.deltaAnnual).toBe(120);

    const copy = composeImpactCopy(event, ccIndividual(), { reason: 'plan affected' }, delta);
    expect(copy.consequence).toContain('$120/year');

    // Renewal (Nov 20) is within 30 days of effect (Nov 12) → critical.
    expect(
      severityFor(
        { deltaAmount: delta.deltaAmount, effectiveDate: '2026-11-12', renewalDate: '2026-11-20' },
        event.eventTypes,
      ),
    ).toBe('critical');

    // And the unrelated Teams subscriber is untouched.
    expect(
      matchRelationship(event, ccIndividual({ planName: 'Teams', planKey: 'teams' })).decision,
    ).toBe('not_applicable');
  });
});

describe('Scenario: Spotify terms shuffled with no material impact', () => {
  it('creates no user-facing event', async () => {
    setGenerateImplForTests(async () =>
      JSON.stringify({ isMaterial: false, eventTypes: [], confidence: 0.85 }),
    );
    const analysis = await analyzeChange({
      ...analyzeArgs,
      orgName: 'Spotify',
      sourceKind: 'terms',
      diffExcerpt: '[-] old legal wording\n[+] new legal wording, same meaning',
    });
    expect(analysis?.isMaterial).toBe(false);
    expect(analysis?.eventTypes).toEqual([]);
    // worker.processSource: !isMaterial → pointers advance, no ChangeEvent.
  });
});

describe('Scenario: cosmetic website change', () => {
  it('never reaches AI at all', () => {
    let geminiCalled = false;
    setGenerateImplForTests(async () => {
      geminiCalled = true;
      return '{}';
    });

    const oldText = 'Plans\nPro $10/mo\n© 2025 Corp';
    const newText = 'Plans\nPro $10/mo\n© 2026 Corp';
    const evaluation = evaluateSnapshot({
      prevHash: sha256(oldText),
      prevText: oldText,
      newHash: sha256(newText),
      newText,
    });
    expect(evaluation.kind).toBe('cosmetic');
    expect(geminiCalled).toBe(false);
  });

  it('markup-only changes do not even change the hash', () => {
    const a = extractReadableText(page('<p class="a">Pro $10/mo</p>'));
    const b = extractReadableText(page('<p class="b" data-x="1">Pro $10/mo</p>'));
    expect(sha256(a)).toBe(sha256(b));
  });
});

describe('Scenario: GitHub Copilot plan-specific price change', () => {
  const event = (): ChangeEvent => ({
    id: 'ce2',
    sourceId: 'src2',
    orgId: 'org_github',
    productId: 'prod_copilot',
    detectedAt: 1,
    eventTypes: ['PRICE_CHANGE'],
    summary: 'Copilot Pro rises to $12/month.',
    details: {
      affectedPlans: ['Pro'],
      oldState: '$10/month',
      newState: '$12/month',
      oldPrices: [{ plan: 'Pro', price: 10, currency: 'USD', billingPeriod: 'monthly' }],
      newPrices: [{ plan: 'Pro', price: 12, currency: 'USD', billingPeriod: 'monthly' }],
      geography: [],
      conditions: '',
    },
    confidence: 0.9,
    status: 'confirmed',
    newSnapshotId: 's',
    diffExcerpt: '',
    model: 'test',
    createdAt: 1,
    updatedAt: 1,
  });

  const copilot = (plan: string, planKey: string) =>
    ccIndividual({
      orgId: 'org_github',
      productId: 'prod_copilot',
      orgName: 'GitHub',
      productName: 'Copilot',
      productKey: 'copilot',
      planName: plan,
      planKey,
      price: 10,
    });

  it('affects Pro users, not Business users', () => {
    expect(matchRelationship(event(), copilot('Pro', 'pro')).decision).toBe('applies');
    expect(matchRelationship(event(), copilot('Business', 'business')).decision).toBe(
      'not_applicable',
    );
  });

  it('is ambiguous for a user with unknown plan — resolved by AI, never guessed', () => {
    expect(matchRelationship(event(), copilot('', '')).decision).toBe('ambiguous');
  });
});

describe('Scenario: duplicate Gmail emails', () => {
  it('produces a single relationship candidate and skips on rescan', () => {
    const registry = buildRegistryIndexes([], new Map());
    const evidence = (msgId: string) => ({
      gmailMessageId: msgId,
      snippetHash: `h-${msgId}`,
      extractedAt: 1,
      messageDate: 1,
    });
    const extraction = {
      organization: 'Spotify',
      product: 'Premium',
      plan: 'Individual',
      billingPeriod: 'monthly' as const,
      emailType: 'receipt' as const,
      confidence: 0.9,
      price: 11.99,
      currency: 'USD',
    };

    const merged = mergeExtractions(
      [
        { extraction, evidence: evidence('m1') },
        { extraction, evidence: evidence('m2') },
        { extraction, evidence: evidence('m3') },
      ],
      registry,
      1_000, // clock close to the evidence dates — lifecycle stays active
    );
    expect(merged).toHaveLength(1);

    // First scan creates; identical rescan is skipped entirely.
    const first = decideCandidates(merged, [], 1_000);
    expect(first[0]!.action).toBe('create');

    const existing: Relationship = {
      ...ccIndividual({
        orgName: 'Spotify',
        orgKey: 'spotify',
        productName: 'Premium',
        productKey: 'premium',
        planKey: 'individual',
      }),
      evidence: [evidence('m1'), evidence('m2'), evidence('m3')],
    };
    const second = decideCandidates(merged, [existing], 1_000);
    expect(second[0]).toMatchObject({ action: 'skip', reason: 'duplicate' });
  });
});

describe('Scenario: invalid AI responses fail safely', () => {
  it.each([
    ['prose', 'The price went up quite a bit I think!'],
    ['wrong types', '{"isMaterial": "very", "eventTypes": "PRICE", "confidence": "high"}'],
    ['invented enum', '{"isMaterial": true, "eventTypes": ["MEGA_CHANGE"], "confidence": 0.9}'],
    ['empty', ''],
  ])('%s → undefined (never partial data)', async (_name, response) => {
    setGenerateImplForTests(async () => response);
    const result = await analyzeChange({ ...analyzeArgs, diffExcerpt: '[+] x' });
    expect(result).toBeUndefined();
  });

  it('schema rejects even near-miss payloads', () => {
    expect(RadarAnalysisSchema.safeParse({ isMaterial: true, confidence: 1.5 }).success).toBe(
      false,
    );
  });
});

describe('Scenario: source temporarily offline', () => {
  it('failure evaluation path cannot produce change events', () => {
    // The worker only calls evaluateSnapshot after a successful fetch; an
    // outage takes the failure branch (backoff + counter). What we CAN pin
    // down purely: recovery after an outage sees identical content and stops
    // at the hash gate — no diff, no AI, no event.
    const text = 'Plans\nPro $10/mo';
    const hash = sha256(text);
    const evaluation = evaluateSnapshot({
      prevHash: hash,
      prevText: text,
      newHash: hash,
      newText: text,
    });
    expect(evaluation.kind).toBe('unchanged');
  });
});

describe('Scenario: notification dedupe', () => {
  it('the same logical alert always maps to the same id', () => {
    const a = deterministicId('alert', 'user1:ce1:rel1');
    const b = deterministicId('alert', 'user1:ce1:rel1');
    const c = deterministicId('alert', 'user1:ce1:rel2');
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
});
