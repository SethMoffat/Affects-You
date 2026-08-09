import { analyzeChange, buildRadarPrompt } from '../analyze';
import { setGenerateImplForTests } from '../../lib/gemini';

const args = {
  apiKey: 'test',
  model: 'test-model',
  orgName: 'Adobe',
  productName: 'Creative Cloud',
  sourceKind: 'pricing',
  sourceLabel: 'Creative Cloud plans',
  url: 'https://www.adobe.com/creativecloud/plans.html',
  diffExcerpt: '[-] US$59.99/mo\n[+] US$69.99/mo',
};

afterEach(() => {
  setGenerateImplForTests(async () => '{}');
});

describe('buildRadarPrompt', () => {
  it('includes context and the diff, and demands JSON-only output', () => {
    const prompt = buildRadarPrompt(args);
    expect(prompt).toContain('Adobe');
    expect(prompt).toContain('[-] US$59.99/mo');
    expect(prompt).toContain('isMaterial');
    expect(prompt).toContain('NEVER invent');
  });
});

describe('analyzeChange', () => {
  it('returns validated analysis for a proper response', async () => {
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
        geography: ['US'],
        conditions: 'Existing subscribers at next renewal.',
        confidence: 0.94,
      }),
    );
    const result = await analyzeChange(args);
    expect(result?.isMaterial).toBe(true);
    expect(result?.eventTypes).toEqual(['PRICE_CHANGE']);
  });

  it('returns undefined for malformed output — fail-safe', async () => {
    setGenerateImplForTests(async () => 'The page changed its price to a lot more money!!');
    expect(await analyzeChange({ ...args })).toBeUndefined();
  });

  it('returns undefined for schema-violating output', async () => {
    setGenerateImplForTests(async () =>
      JSON.stringify({ isMaterial: 'yes', eventTypes: ['EXPLOSION'], confidence: 5 }),
    );
    expect(await analyzeChange({ ...args })).toBeUndefined();
  });
});
