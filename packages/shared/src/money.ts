import type { BillingPeriod } from './models/common';

const PERIODS_PER_YEAR: Record<Exclude<BillingPeriod, 'one_time' | 'unknown'>, number> = {
  weekly: 52,
  monthly: 12,
  quarterly: 4,
  yearly: 1,
};

/** Annualize a per-period amount. Returns undefined for one_time/unknown. */
export function annualize(amount: number, period: BillingPeriod): number | undefined {
  if (period === 'one_time' || period === 'unknown') return undefined;
  return round2(amount * PERIODS_PER_YEAR[period]);
}

/**
 * Signed price delta between old and new price for the same period.
 * Positive = user pays more.
 */
export function priceDelta(oldPrice: number, newPrice: number): { perPeriod: number } {
  return { perPeriod: round2(newPrice - oldPrice) };
}

/** Signed annualized delta, when the billing period is annualizable. */
export function annualDelta(
  oldPrice: number,
  newPrice: number,
  period: BillingPeriod,
): number | undefined {
  const delta = newPrice - oldPrice;
  return annualize(delta, period);
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: '$',
  EUR: '€',
  GBP: '£',
  CAD: 'CA$',
  AUD: 'A$',
  JPY: '¥',
};

/** "$11.99", "+$10.00" (signed=true), "€5.00". */
export function formatMoney(
  amount: number,
  currency = 'USD',
  opts: { signed?: boolean } = {},
): string {
  const symbol = CURRENCY_SYMBOLS[currency] ?? `${currency} `;
  const sign = opts.signed ? (amount >= 0 ? '+' : '−') : amount < 0 ? '−' : '';
  const abs = Math.abs(amount);
  const fixed = Number.isInteger(abs) ? abs.toFixed(0) : abs.toFixed(2);
  return `${sign}${symbol}${fixed}`;
}

const PERIOD_LABEL: Record<BillingPeriod, string> = {
  weekly: '/week',
  monthly: '/month',
  quarterly: '/quarter',
  yearly: '/year',
  one_time: '',
  unknown: '',
};

/** "$11.99/month" */
export function formatPrice(amount: number, currency: string, period: BillingPeriod): string {
  return `${formatMoney(amount, currency)}${PERIOD_LABEL[period]}`;
}

/**
 * Parse a money string like "$59.99", "USD 10", "10,99 €" into value+currency.
 * Deterministic helper for email extraction post-processing.
 */
export function parseMoney(raw: string): { amount: number; currency?: string } | undefined {
  const text = raw.trim();
  const symbolMap: Array<[RegExp, string]> = [
    [/US?\$|USD/i, 'USD'],
    [/€|EUR/i, 'EUR'],
    [/£|GBP/i, 'GBP'],
    [/CA\$|CAD/i, 'CAD'],
    [/A\$|AUD/i, 'AUD'],
    [/¥|JPY/i, 'JPY'],
    [/\$/, 'USD'],
  ];
  let currency: string | undefined;
  for (const [re, code] of symbolMap) {
    if (re.test(text)) {
      currency = code;
      break;
    }
  }
  const numMatch = text.replace(/[^\d.,-]/g, '');
  if (!numMatch) return undefined;
  // European decimal comma: "10,99" -> 10.99; thousands separators dropped.
  let normalized = numMatch;
  if (/,\d{2}$/.test(normalized) && !normalized.includes('.')) {
    normalized = normalized.replace(',', '.');
  } else {
    normalized = normalized.replace(/,/g, '');
  }
  const amount = Number.parseFloat(normalized);
  if (!Number.isFinite(amount)) return undefined;
  return { amount, currency };
}
