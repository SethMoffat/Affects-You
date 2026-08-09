import { meetsMinSeverity, severityFor } from '../severity';

describe('severityFor', () => {
  it('price increase with imminent renewal is critical', () => {
    expect(
      severityFor({ deltaAmount: 10, effectiveDate: '2026-11-12', renewalDate: '2026-11-20' }, [
        'PRICE_CHANGE',
      ]),
    ).toBe('critical');
  });

  it('price increase with distant renewal is material', () => {
    expect(
      severityFor({ deltaAmount: 10, effectiveDate: '2026-11-12', renewalDate: '2027-06-01' }, [
        'PRICE_CHANGE',
      ]),
    ).toBe('material');
  });

  it('price increase without renewal info is material', () => {
    expect(severityFor({ deltaAmount: 10 }, ['PRICE_CHANGE'])).toBe('material');
  });

  it('cancellation-policy changes are material', () => {
    expect(severityFor({}, ['CANCELLATION_CHANGE'])).toBe('material');
  });

  it('feature removal is material', () => {
    expect(severityFor({}, ['FEATURE_REMOVED'])).toBe('material');
  });

  it('terms changes without cost impact are info', () => {
    expect(severityFor({}, ['TERMS_CHANGE'])).toBe('info');
  });

  it('feature additions are info', () => {
    expect(severityFor({}, ['FEATURE_ADDED'])).toBe('info');
  });

  it('price decreases are still material (worth knowing, not urgent)', () => {
    expect(severityFor({ deltaAmount: -5 }, ['PRICE_CHANGE'])).toBe('material');
  });
});

describe('meetsMinSeverity', () => {
  it('ranks info < material < critical', () => {
    expect(meetsMinSeverity('info', 'material')).toBe(false);
    expect(meetsMinSeverity('material', 'material')).toBe(true);
    expect(meetsMinSeverity('critical', 'material')).toBe(true);
    expect(meetsMinSeverity('material', 'critical')).toBe(false);
    expect(meetsMinSeverity('info', 'info')).toBe(true);
  });
});
