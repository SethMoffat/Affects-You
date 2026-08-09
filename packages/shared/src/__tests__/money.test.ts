import { annualDelta, annualize, formatMoney, formatPrice, parseMoney } from '../money';

describe('annualize', () => {
  it('handles all periods', () => {
    expect(annualize(10, 'monthly')).toBe(120);
    expect(annualize(120, 'yearly')).toBe(120);
    expect(annualize(5, 'weekly')).toBe(260);
    expect(annualize(30, 'quarterly')).toBe(120);
  });

  it('returns undefined for one_time and unknown', () => {
    expect(annualize(10, 'one_time')).toBeUndefined();
    expect(annualize(10, 'unknown')).toBeUndefined();
  });
});

describe('annualDelta', () => {
  it('computes the Adobe example: +$10/month = +$120/year', () => {
    expect(annualDelta(59.99, 69.99, 'monthly')).toBe(120);
  });

  it('is signed', () => {
    expect(annualDelta(15, 12, 'monthly')).toBe(-36);
  });
});

describe('formatMoney / formatPrice', () => {
  it('formats plain and signed amounts', () => {
    expect(formatMoney(11.99)).toBe('$11.99');
    expect(formatMoney(10, 'USD', { signed: true })).toBe('+$10');
    expect(formatMoney(-3.5, 'EUR', { signed: true })).toBe('−€3.50');
  });

  it('formats prices with periods', () => {
    expect(formatPrice(11.99, 'USD', 'monthly')).toBe('$11.99/month');
    expect(formatPrice(120, 'USD', 'yearly')).toBe('$120/year');
  });
});

describe('parseMoney', () => {
  it('parses common formats', () => {
    expect(parseMoney('$59.99')).toEqual({ amount: 59.99, currency: 'USD' });
    expect(parseMoney('USD 10')).toEqual({ amount: 10, currency: 'USD' });
    expect(parseMoney('10,99 €')).toEqual({ amount: 10.99, currency: 'EUR' });
    expect(parseMoney('£7')).toEqual({ amount: 7, currency: 'GBP' });
  });

  it('handles thousands separators', () => {
    expect(parseMoney('$1,299.00')).toEqual({ amount: 1299, currency: 'USD' });
  });

  it('returns undefined for junk', () => {
    expect(parseMoney('no money here')).toBeUndefined();
  });
});
