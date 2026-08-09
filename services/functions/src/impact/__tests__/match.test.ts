import type { ChangeEvent, Relationship } from '@affects-you/shared';
import { composeImpactCopy, computeDelta, matchRelationship } from '../match';

const adobeEvent = (
  overrides: Partial<ChangeEvent> = {},
  details: Partial<ChangeEvent['details']> = {},
): ChangeEvent => ({
  id: 'ce1',
  sourceId: 'src1',
  orgId: 'org_adobe',
  productId: 'prod_creative_cloud',
  detectedAt: 1,
  eventTypes: ['PRICE_CHANGE'],
  summary: 'Creative Cloud Individual rises from $59.99 to $69.99/month.',
  details: {
    affectedPlans: ['Individual'],
    oldState: '$59.99/month',
    newState: '$69.99/month',
    oldPrices: [{ plan: 'Individual', price: 59.99, currency: 'USD', billingPeriod: 'monthly' }],
    newPrices: [{ plan: 'Individual', price: 69.99, currency: 'USD', billingPeriod: 'monthly' }],
    effectiveDate: '2026-11-12',
    geography: [],
    conditions: '',
    ...details,
  },
  confidence: 0.95,
  status: 'confirmed',
  newSnapshotId: 'snap2',
  diffExcerpt: '',
  model: 'test',
  createdAt: 1,
  updatedAt: 1,
  ...overrides,
});

const relationship = (overrides: Partial<Relationship> = {}): Relationship => ({
  id: 'rel1',
  userId: 'user1',
  orgId: 'org_adobe',
  productId: 'prod_creative_cloud',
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

describe('matchRelationship — the acceptance scenarios', () => {
  it('Adobe price change matches the CC Individual subscriber', () => {
    const verdict = matchRelationship(adobeEvent(), relationship());
    expect(verdict.decision).toBe('applies');
    if (verdict.decision === 'applies') {
      expect(verdict.confidence).toBeGreaterThan(0.9);
    }
  });

  it('partial plan change: Teams subscriber is NOT matched', () => {
    const verdict = matchRelationship(
      adobeEvent(),
      relationship({ planName: 'Teams', planKey: 'teams' }),
    );
    expect(verdict.decision).toBe('not_applicable');
  });

  it('different product user is NOT matched', () => {
    const verdict = matchRelationship(
      adobeEvent(),
      relationship({
        productId: 'prod_photoshop',
        productName: 'Photoshop',
        productKey: 'photoshop',
        planKey: '',
        planName: '',
      }),
    );
    expect(verdict.decision).toBe('not_applicable');
  });

  it('paused relationships never produce impacts', () => {
    expect(matchRelationship(adobeEvent(), relationship({ status: 'paused' })).decision).toBe(
      'not_applicable',
    );
    expect(matchRelationship(adobeEvent(), relationship({ status: 'rejected' })).decision).toBe(
      'not_applicable',
    );
  });

  it('plan-specific change with unknown user plan is ambiguous (AI territory)', () => {
    const verdict = matchRelationship(adobeEvent(), relationship({ planKey: '', planName: '' }));
    expect(verdict.decision).toBe('ambiguous');
  });

  it('plan aliases from the registry resolve to canonical plans', () => {
    const verdict = matchRelationship(
      adobeEvent({}, { affectedPlans: ['All Apps Individual'] }),
      relationship(),
      {
        planAliases: {
          aliases: new Map([
            ['all apps individual', 'individual'],
            ['individual', 'individual'],
          ]),
        },
      },
    );
    expect(verdict.decision).toBe('applies');
  });

  it('org-wide terms change matches product-less relationships', () => {
    const verdict = matchRelationship(
      adobeEvent(
        { eventTypes: ['TERMS_CHANGE'] },
        { affectedPlans: [], oldPrices: [], newPrices: [] },
      ),
      relationship({
        productId: undefined,
        productKey: '',
        productName: '',
        planKey: '',
        planName: '',
      }),
    );
    expect(verdict.decision).toBe('applies');
  });

  it('product key match works without registry ids (manual relationships)', () => {
    const verdict = matchRelationship(
      adobeEvent(),
      relationship({ productId: undefined, orgId: undefined }),
      {
        eventProductKeys: ['creative cloud', 'creative cloud all apps'],
      },
    );
    expect(verdict.decision).toBe('applies');
  });

  describe('geography', () => {
    it('matching country applies', () => {
      const verdict = matchRelationship(
        adobeEvent({}, { geography: ['US', 'CA'] }),
        relationship({ country: 'US' }),
      );
      expect(verdict.decision).toBe('applies');
    });

    it('mismatched country is not applicable', () => {
      const verdict = matchRelationship(
        adobeEvent({}, { geography: ['GB'] }),
        relationship({ country: 'US' }),
      );
      expect(verdict.decision).toBe('not_applicable');
    });

    it('user profile country is a fallback', () => {
      const verdict = matchRelationship(
        adobeEvent({}, { geography: ['DE'] }),
        relationship({ country: undefined }),
        { userCountry: 'DE' },
      );
      expect(verdict.decision).toBe('applies');
    });

    it('unknown country keeps the impact but depresses confidence below notify bar', () => {
      const verdict = matchRelationship(
        adobeEvent({}, { geography: ['US'] }),
        relationship({ country: undefined }),
      );
      expect(verdict.decision).toBe('applies');
      if (verdict.decision === 'applies') {
        expect(verdict.confidence).toBeLessThan(0.6);
      }
    });
  });
});

describe('computeDelta', () => {
  it('computes the canonical +$10/month = +$120/year example', () => {
    const delta = computeDelta(adobeEvent(), relationship());
    expect(delta).toEqual({
      deltaAmount: 10,
      deltaPeriod: 'monthly',
      deltaAnnual: 120,
      currency: 'USD',
    });
  });

  it('falls back to the relationship price when old price is missing', () => {
    const delta = computeDelta(adobeEvent({}, { oldPrices: [] }), relationship({ price: 54.99 }));
    expect(delta?.deltaAmount).toBe(15);
    expect(delta?.deltaAnnual).toBe(180);
  });

  it('returns undefined when nothing is calculable', () => {
    expect(
      computeDelta(adobeEvent({}, { oldPrices: [], newPrices: [] }), relationship()),
    ).toBeUndefined();
    expect(
      computeDelta(adobeEvent({}, { oldPrices: [] }), relationship({ price: undefined })),
    ).toBeUndefined();
  });

  it('ignores prices for other plans', () => {
    const delta = computeDelta(
      adobeEvent(
        {},
        {
          newPrices: [{ plan: 'Teams', price: 89.99, currency: 'USD', billingPeriod: 'monthly' }],
        },
      ),
      relationship(),
    );
    expect(delta).toBeUndefined();
  });

  it('a lone unattributed price applies to the single-plan case', () => {
    const delta = computeDelta(
      adobeEvent(
        {},
        {
          oldPrices: [{ plan: '', price: 59.99, currency: 'USD', billingPeriod: 'monthly' }],
          newPrices: [{ plan: '', price: 69.99, currency: 'USD', billingPeriod: 'monthly' }],
        },
      ),
      relationship(),
    );
    expect(delta?.deltaAmount).toBe(10);
  });
});

describe('composeImpactCopy', () => {
  it('produces the example-style copy with renewal-after-effective phrasing', () => {
    const delta = computeDelta(adobeEvent(), relationship())!;
    const copy = composeImpactCopy(
      adobeEvent(),
      relationship(),
      { reason: 'your Individual plan is one of the affected plans' },
      delta,
    );
    expect(copy.reason).toContain('Creative Cloud Individual');
    expect(copy.reason).toContain('renew after the change takes effect');
    expect(copy.consequence).toContain('increases about $10/month');
    expect(copy.consequence).toContain('$120/year');
  });

  it('handles non-price changes with sensible consequences', () => {
    const copy = composeImpactCopy(
      adobeEvent({ eventTypes: ['CANCELLATION_CHANGE'] }, { newPrices: [], oldPrices: [] }),
      relationship(),
      { reason: 'the change applies to all plans' },
    );
    expect(copy.consequence).toContain('cancel');
  });

  it('decreases read as decreases', () => {
    const delta = computeDelta(
      adobeEvent(
        {},
        {
          newPrices: [
            { plan: 'Individual', price: 49.99, currency: 'USD', billingPeriod: 'monthly' },
          ],
        },
      ),
      relationship(),
    )!;
    const copy = composeImpactCopy(adobeEvent(), relationship(), { reason: 'r' }, delta);
    expect(copy.consequence).toContain('decreases');
  });
});

describe('conditions excluding existing customers (QA sim finding)', () => {
  const rel = (): Relationship =>
    ({
      id: 'r1',
      userId: 'u1',
      orgId: 'org_adobe',
      productId: 'prod_creative_cloud',
      orgName: 'Adobe',
      productName: 'Creative Cloud',
      planName: 'Individual',
      orgKey: 'adobe',
      productKey: 'creative cloud',
      planKey: 'individual',
      price: 59.99,
      currency: 'USD',
      billingPeriod: 'monthly',
      status: 'confirmed',
      confidence: 1,
      source: 'gmail',
      evidence: [],
      createdAt: 1,
      updatedAt: 1,
    }) as Relationship;

  it('routes "new customers only" changes to AI resolution instead of blanket applies', () => {
    const event = adobeEvent(
      {},
      {
        conditions:
          'Existing subscribers keep their current price; the new price applies to new customers only.',
      },
    );
    expect(matchRelationship(event, rel()).decision).toBe('ambiguous');
  });

  it('plain conditions text does not trigger the exclusion route', () => {
    const event = adobeEvent({}, { conditions: 'Applies at your next renewal.' });
    expect(matchRelationship(event, rel()).decision).toBe('applies');
  });

  it('computeDelta resolves plan aliases on both sides (QA sim finding)', () => {
    const event = adobeEvent(
      {},
      {
        affectedPlans: [],
        oldPrices: [
          { plan: 'Premium Individual', price: 11.99, currency: 'USD', billingPeriod: 'monthly' },
        ],
        newPrices: [
          { plan: 'Premium Individual', price: 12.99, currency: 'USD', billingPeriod: 'monthly' },
        ],
      },
    );
    const premiumRel = { ...rel(), planName: 'Premium', planKey: 'premium' } as Relationship;
    // Without aliases the sheet's "Premium Individual" cannot be matched.
    expect(computeDelta(event, premiumRel)).toBeUndefined();
    const aliases = new Map([['premium', 'premium individual']]);
    const delta = computeDelta(event, premiumRel, { aliases });
    expect(delta).toMatchObject({ deltaAmount: 1, deltaAnnual: 12 });
  });
});

describe('computeDelta variant-price fallback (QA sim finding)', () => {
  it('matches the sheet row whose old price equals what the user pays', () => {
    const event = adobeEvent(
      {},
      {
        affectedPlans: [],
        oldPrices: [
          { plan: 'Premium Individual', price: 11.99, currency: 'USD', billingPeriod: 'monthly' },
          { plan: 'Premium Duo', price: 16.99, currency: 'USD', billingPeriod: 'monthly' },
        ],
        newPrices: [
          { plan: 'Premium Individual', price: 12.99, currency: 'USD', billingPeriod: 'monthly' },
          { plan: 'Premium Duo', price: 17.99, currency: 'USD', billingPeriod: 'monthly' },
        ],
      },
    );
    const rel = {
      id: 'r2',
      userId: 'u1',
      orgName: 'Spotify',
      productName: '',
      planName: 'Premium',
      orgKey: 'spotify',
      productKey: '',
      planKey: 'premium',
      price: 11.99,
      currency: 'USD',
      billingPeriod: 'monthly',
      status: 'confirmed',
      confidence: 1,
      source: 'gmail',
      evidence: [],
      createdAt: 1,
      updatedAt: 1,
    } as Relationship;
    expect(computeDelta(event, rel)).toMatchObject({ deltaAmount: 1, deltaAnnual: 12 });
  });
});
