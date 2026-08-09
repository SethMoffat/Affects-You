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
  // Free tiers and trials confirm by welcome/plan email, not receipt.
  // LAST on purpose: the metadata-fetch cap slices in query order, and
  // money-bearing mail must never be crowded out by welcome mail.
  'subject:("welcome to" OR "subscription confirmed" OR "your membership" OR "your trial") newer_than:1y',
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
  /welcome to/i,
  /you.?ve joined/i,
  // Cancellation confirmations are first-class lifecycle evidence, but their
  // subjects often carry no billing word at all ("Sorry to see you go").
  /cancel/i,
  /sorry to see you go/i,
  /has ended/i,
  /\bgoodbye\b/i,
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
  /subscri(?:ption|b(?:e[rd]?|ing))/i,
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
 * Free subscriptions never quote an amount either — a clear "your
 * subscription/membership is active" confirmation counts on its own.
 */
const SUBSCRIPTION_CONFIRMATION_RE =
  /(your|the)\s.{0,44}?(subscription|membership|plan|trial)(\sto\s.{0,30}?)?\s(is|has been|was)\s(now\s)?(active|confirmed|created|started|activated|upgraded|renewed)|welcome to your (new )?(subscription|membership|plan)|thanks for (joining|subscribing)|you.?ve joined|you('|’)?re now subscribed|you are now subscribed/i;

/**
 * Free things that are NOT service subscriptions — a confirmation that
 * mentions these never passes without money.
 */
const FREE_NOISE_RE = /newsletter|mailing list|loyalty|rewards program|waitlist|email updates/i;

/**
 * Step 3: body filter — requires BOTH a money amount and a subscription
 * signal. A shipping notice mentioning $12.99 fails; a renewal notice passes.
 * Cancellation and subscription confirmations pass without a money amount.
 */
export function passesBodyFilter(text: string): boolean {
  if (CANCELLATION_BODY_RE.test(text)) return true;
  const hasSignal = BODY_SIGNALS.some((re) => re.test(text));
  if (!hasSignal) return false;
  if (MONEY_RE.test(text)) return true;
  if (FREE_NOISE_RE.test(text)) return false;
  return SUBSCRIPTION_CONFIRMATION_RE.test(text);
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
