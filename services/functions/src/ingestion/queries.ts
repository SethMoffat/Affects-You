/**
 * Deterministic Gmail discovery. Pure functions — no I/O — so filtering is
 * fully unit-testable. Strategy:
 *
 *   1. Targeted Gmail searches locate *candidate* billing messages.
 *   2. Metadata prefilter (sender + subject) discards obvious noise for free.
 *   3. Body prefilter requires actual money/subscription signals.
 *
 * Only messages that survive all three steps are ever sent to Gemini —
 * individually, trimmed, never the whole mailbox.
 */

/** Gmail search queries for likely billing/subscription messages. */
export const GMAIL_SEARCH_QUERIES: string[] = [
  'subject:(receipt OR invoice OR "payment confirmation" OR "order confirmation") newer_than:1y',
  'subject:(subscription OR renewal OR renews OR renewed OR membership) newer_than:1y',
  'subject:("your plan" OR "plan change" OR "price change" OR "price increase") newer_than:1y',
  '("your subscription" OR "manage your subscription" OR "billing statement") newer_than:1y',
  'category:purchases newer_than:1y',
];

/** Freemail/personal domains — a paid service never bills from these. */
const FREEMAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'hotmail.com',
  'outlook.com',
  'live.com',
  'aol.com',
  'icloud.com',
  'me.com',
  'proton.me',
  'protonmail.com',
  'gmx.com',
  'mail.com',
]);

const SUBJECT_SIGNALS = [
  /receipt/i,
  /invoice/i,
  /payment/i,
  /billing/i,
  /subscription/i,
  /renew/i,
  /membership/i,
  /\bplan\b/i,
  /order confirmation/i,
  /purchase/i,
  /price/i,
  /trial/i,
];

/** Subjects that match search terms but are clearly not consumer billing. */
const SUBJECT_VETO = [
  /newsletter/i,
  /webinar/i,
  /job alert/i,
  /security alert/i,
  /verify your email/i,
  /password/i,
  /shipp(?:ed|ing)/i,
  /delivered/i,
  /out for delivery/i,
];

export interface MessageMeta {
  id: string;
  from: string;
  subject: string;
  /** Epoch millis. */
  internalDate: number;
  snippet?: string;
}

/** Step 2: cheap metadata filter — no body fetch, no AI. */
export function passesMetadataFilter(meta: MessageMeta): boolean {
  const address = meta.from.match(/<([^>]+)>/)?.[1] ?? meta.from;
  const domain = address.split('@')[1]?.toLowerCase().trim();
  if (!domain || FREEMAIL_DOMAINS.has(domain)) return false;

  if (SUBJECT_VETO.some((re) => re.test(meta.subject))) return false;
  return SUBJECT_SIGNALS.some((re) => re.test(meta.subject));
}

const MONEY_RE =
  /(?:[$€£¥]|US\$|CA\$|A\$)\s?\d{1,6}(?:[.,]\d{2})?|\d{1,6}(?:[.,]\d{2})?\s?(?:USD|EUR|GBP|CAD|AUD|JPY)\b/;

const BODY_SIGNALS = [
  /subscri(?:ption|be[rd]?)/i,
  /renew(?:al|s|ed)?/i,
  /\bplan\b/i,
  /billing|billed/i,
  /invoice|receipt/i,
  /membership/i,
  /per (?:month|year|week)|\/(?:mo|month|yr|year|week)\b/i,
  /next payment|payment date|charged/i,
];

/**
 * Cancellation confirmations rarely quote an amount, but they're first-class
 * lifecycle evidence — let them through on strong phrasing alone.
 */
const CANCELLATION_BODY_RE =
  /(subscription|membership|plan|account).{0,40}(cancel(l)?ed|has (been )?ended|has expired|will (end|expire))|cancel(l)?ation (is )?(confirmed|complete)|sorry to see you go/i;

/**
 * Step 3: body filter — requires BOTH a money amount and a subscription
 * signal. A shipping notice mentioning $12.99 fails; a renewal notice passes.
 * Cancellation confirmations pass without a money amount.
 */
export function passesBodyFilter(text: string): boolean {
  if (CANCELLATION_BODY_RE.test(text)) return true;
  if (!MONEY_RE.test(text)) return false;
  return BODY_SIGNALS.some((re) => re.test(text));
}

/** Merge + dedupe message-id lists coming from the different searches. */
export function dedupeMessageIds(lists: string[][]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const list of lists) {
    for (const id of list) {
      if (!seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
  }
  return out;
}
