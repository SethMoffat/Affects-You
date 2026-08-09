import {
  ExtractionResultSchema,
  ImpactResolutionSchema,
  RadarAnalysisSchema,
  extractJson,
} from '../ai/extraction';

describe('extractJson', () => {
  it('parses plain JSON', () => {
    expect(extractJson('{"a": 1}')).toEqual({ a: 1 });
  });

  it('parses fenced JSON', () => {
    expect(extractJson('```json\n{"a": 1}\n```')).toEqual({ a: 1 });
  });

  it('parses JSON surrounded by prose', () => {
    expect(extractJson('Here is the result: {"a": 1} hope that helps')).toEqual({ a: 1 });
  });

  it('returns undefined for garbage', () => {
    expect(extractJson('total nonsense')).toBeUndefined();
    expect(extractJson('{broken')).toBeUndefined();
  });
});

describe('ExtractionResultSchema', () => {
  it('accepts the GitHub Copilot example', () => {
    const result = ExtractionResultSchema.safeParse({
      subscriptions: [
        {
          organization: 'GitHub',
          product: 'Copilot',
          plan: 'Pro',
          price: 10,
          currency: 'usd',
          billingPeriod: 'monthly',
          renewalDate: '2025-09-18',
          emailType: 'renewal_notice',
          confidence: 0.96,
        },
      ],
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.subscriptions[0]!.currency).toBe('USD');
    }
  });

  it('rejects out-of-range confidence', () => {
    const result = ExtractionResultSchema.safeParse({
      subscriptions: [{ organization: 'X', confidence: 1.7 }],
    });
    expect(result.success).toBe(false);
  });

  it('rejects negative prices', () => {
    const result = ExtractionResultSchema.safeParse({
      subscriptions: [{ organization: 'X', price: -5, confidence: 0.9 }],
    });
    expect(result.success).toBe(false);
  });

  it('rejects malformed dates', () => {
    const result = ExtractionResultSchema.safeParse({
      subscriptions: [{ organization: 'X', renewalDate: 'next tuesday', confidence: 0.9 }],
    });
    expect(result.success).toBe(false);
  });

  it('rejects non-object payloads entirely', () => {
    expect(ExtractionResultSchema.safeParse('not json').success).toBe(false);
    expect(ExtractionResultSchema.safeParse(null).success).toBe(false);
  });
});

describe('RadarAnalysisSchema', () => {
  it('accepts a valid price-change analysis', () => {
    const result = RadarAnalysisSchema.safeParse({
      isMaterial: true,
      eventTypes: ['PRICE_CHANGE'],
      summary: 'Creative Cloud Individual rises from $59.99 to $69.99/month.',
      affectedPlans: ['Individual'],
      oldState: '$59.99/month',
      newState: '$69.99/month',
      oldPrices: [{ plan: 'Individual', price: 59.99, currency: 'USD', billingPeriod: 'monthly' }],
      newPrices: [{ plan: 'Individual', price: 69.99, currency: 'USD', billingPeriod: 'monthly' }],
      effectiveDate: '2025-11-12',
      geography: ['US'],
      conditions: 'Existing subscribers at next renewal.',
      confidence: 0.94,
    });
    expect(result.success).toBe(true);
  });

  it('accepts a not-material verdict with defaults', () => {
    const result = RadarAnalysisSchema.safeParse({ isMaterial: false, confidence: 0.9 });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.eventTypes).toEqual([]);
    }
  });

  it('rejects unknown event types', () => {
    const result = RadarAnalysisSchema.safeParse({
      isMaterial: true,
      eventTypes: ['SOMETHING_ELSE'],
      confidence: 0.9,
    });
    expect(result.success).toBe(false);
  });
});

describe('ImpactResolutionSchema', () => {
  it('requires a reason', () => {
    expect(ImpactResolutionSchema.safeParse({ applies: true, confidence: 0.8 }).success).toBe(
      false,
    );
    expect(
      ImpactResolutionSchema.safeParse({ applies: true, reason: 'Plan matches.', confidence: 0.8 })
        .success,
    ).toBe(true);
  });
});
