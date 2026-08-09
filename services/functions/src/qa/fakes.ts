import { setGenerateImplForTests } from '../lib/gemini';
import type { gmail_v1 } from '../ingestion/gmail-client';
import { GMAIL_SEARCH_QUERIES } from '../ingestion/queries';
import type { SimEmail, SimUser } from './fixtures';

/**
 * Deterministic fakes. The fake Gemini answers from ground truth embedded in
 * the synthetic inputs; every call is COUNTED as a would-be production call.
 * The fake Gmail serves fixture emails through the real client helpers.
 */

export interface GeminiCounters {
  extraction: number;
  curation: number;
  radar: number;
  resolve: number;
  unroutable: number;
  garbageReturned: number;
}

export interface GmailCounters {
  list: number;
  metadataGet: number;
  fullGet: number;
}

export function newGeminiCounters(): GeminiCounters {
  return { extraction: 0, curation: 0, radar: 0, resolve: 0, unroutable: 0, garbageReturned: 0 };
}

const hexToJson = (hex: string): unknown =>
  JSON.parse(Buffer.from(hex, 'hex').toString('utf8'));

interface CurationPromptItem {
  index: number;
  org: string;
  product: string;
  plan: string;
  billingPeriod: string;
  userConfirmed: boolean;
  emails: { date?: string; kind?: string; subject?: string }[];
}

/** Oracle curation: judge each item from its visible email summary. */
function curateOracle(items: CurationPromptItem[], todayIso: string): string {
  const today = Date.parse(`${todayIso}T00:00:00Z`);
  const DAY = 24 * 3_600_000;

  const detail = (it: CurationPromptItem): string =>
    `${it.product} ${it.plan}`.trim().toLowerCase();

  const out = items.map((it) => {
    const dated = it.emails
      .filter((e) => e.date)
      .map((e) => ({ ...e, ms: Date.parse(`${e.date}T00:00:00Z`) }))
      .sort((a, b) => b.ms - a.ms);
    const newest = dated[0];
    const ageDays = newest ? (today - newest.ms) / DAY : 999;
    const staleAfter = it.billingPeriod === 'yearly' ? 420 : it.billingPeriod === 'weekly' ? 30 : 120;

    let verdict: string;
    if (newest?.kind === 'cancellation') verdict = 'ended';
    else if (ageDays > staleAfter) verdict = 'ended';
    else if (ageDays <= 70) verdict = 'current';
    else verdict = 'unclear';

    // Duplicate detection: same org, one identity's words ⊆ the other's.
    let duplicateOf: number | null = null;
    if (!it.userConfirmed) {
      for (const other of items) {
        if (other.index === it.index) continue;
        if (other.org.toLowerCase() !== it.org.toLowerCase()) continue;
        const mine = detail(it);
        const theirs = detail(other);
        if (mine === theirs) {
          // Exact twins: keep the lower index (or the user-confirmed one).
          if (other.userConfirmed || other.index < it.index) duplicateOf = other.index;
        } else if (
          mine.length > 0 &&
          theirs.includes(mine) &&
          mine.split(/\s+/).every((w) => theirs.split(/\s+/).includes(w))
        ) {
          duplicateOf = other.index;
        }
        if (duplicateOf !== null) break;
      }
    }

    return {
      index: it.index,
      verdict,
      duplicateOf,
      reason:
        verdict === 'ended'
          ? newest?.kind === 'cancellation'
            ? 'Cancellation email found'
            : 'No billing activity for a long time'
          : verdict === 'current'
            ? 'Recent billing activity'
            : 'Not enough signal',
    };
  });
  return JSON.stringify({ items: out });
}

/** Install the routing fake. Returns live counters. */
export function installFakeGemini(): GeminiCounters {
  const counters = newGeminiCounters();
  let curationCallIdx = 0;

  setGenerateImplForTests(async ({ prompt }) => {
    if (prompt.startsWith('You extract consumer subscription facts')) {
      counters.extraction += 1;
      const marker = prompt.match(/gtx([0-9a-f]+)/);
      if (!marker) return JSON.stringify({ subscriptions: [] });
      try {
        return JSON.stringify(hexToJson(marker[1]!));
      } catch {
        counters.garbageReturned += 1;
        return 'MODEL ERROR: not json {{{';
      }
    }

    if (prompt.startsWith('You curate a list of subscription candidates')) {
      counters.curation += 1;
      curationCallIdx += 1;
      // Every 25th curation call misbehaves — the fail-safe must hold.
      if (curationCallIdx % 25 === 0) {
        counters.garbageReturned += 1;
        return '<html>server error</html>';
      }
      const today = prompt.match(/Today's date: (\d{4}-\d{2}-\d{2})/)?.[1] ?? '2026-01-01';
      const listStart = prompt.indexOf('The list:');
      const json = prompt.slice(prompt.indexOf('[', listStart));
      try {
        return curateOracle(JSON.parse(json) as CurationPromptItem[], today);
      } catch {
        counters.garbageReturned += 1;
        return '[]';
      }
    }

    if (prompt.startsWith("You analyze a change detected on a company's official")) {
      counters.radar += 1;
      const marker = prompt.match(/radargt([0-9a-f]+)/);
      if (!marker) {
        counters.garbageReturned += 1;
        return 'no marker — cannot classify';
      }
      try {
        return JSON.stringify(hexToJson(marker[1]!));
      } catch {
        counters.garbageReturned += 1;
        return 'MODEL ERROR: garbled &&&';
      }
    }

    if (prompt.startsWith('A company changed something.')) {
      counters.resolve += 1;
      const newCustomersOnly = /new (customers|subscribers|signups) only|existing (customers|subscribers) keep/i.test(
        prompt,
      );
      return JSON.stringify({
        applies: !newCustomersOnly,
        reason: newCustomersOnly
          ? 'The change applies only to new customers; this user is an existing subscriber.'
          : 'The change plausibly covers this subscription.',
        confidence: 0.85,
      });
    }

    counters.unroutable += 1;
    return '{}';
  });

  return counters;
}

/* ------------------------------------------------------------------ */
/* Fake Gmail                                                          */
/* ------------------------------------------------------------------ */

export function newGmailCounters(): GmailCounters {
  return { list: 0, metadataGet: 0, fullGet: 0 };
}

const b64 = (s: string): string => Buffer.from(s, 'utf8').toString('base64');

/**
 * Duck-typed gmail_v1.Gmail serving the user's fixture emails through the
 * exact API surface the real client helpers use.
 */
export function fakeGmailFor(user: SimUser, counters: GmailCounters): gmail_v1.Gmail {
  const all: SimEmail[] = [
    ...user.subs.flatMap((s) => s.emails),
    ...user.noiseEmails,
  ].sort((a, b) => b.internalDate - a.internalDate);
  const byId = new Map(all.map((e) => [e.id, e]));

  const listForQuery = (q: string): string[] => {
    const idx = GMAIL_SEARCH_QUERIES.indexOf(q);
    const ids = all.filter((e) => idx >= 0 && e.queryIdx.includes(idx)).map((e) => e.id);
    // Real Gmail can return the same thread twice across pages; simulate a
    // duplicated id so dedupeMessageIds is exercised.
    if (ids.length > 2) ids.splice(2, 0, ids[0]!);
    return ids;
  };

  const gmail = {
    users: {
      messages: {
        list: async (params: { q?: string; maxResults?: number; pageToken?: string }) => {
          counters.list += 1;
          const ids = listForQuery(params.q ?? '');
          const offset = params.pageToken ? Number(params.pageToken) : 0;
          const page = ids.slice(offset, offset + (params.maxResults ?? 100));
          const next = offset + page.length < ids.length ? String(offset + page.length) : undefined;
          return {
            data: {
              messages: page.map((id) => ({ id })),
              ...(next ? { nextPageToken: next } : {}),
            },
          };
        },
        get: async (params: { id: string; format?: string }) => {
          const email = byId.get(params.id);
          if (!email) throw new Error(`404 message not found: ${params.id}`);
          const headers = [
            { name: 'From', value: email.from },
            { name: 'Subject', value: email.subject },
          ];
          if (params.format === 'metadata') {
            counters.metadataGet += 1;
            return { data: { internalDate: String(email.internalDate), payload: { headers } } };
          }
          counters.fullGet += 1;
          return {
            data: {
              internalDate: String(email.internalDate),
              payload: {
                mimeType: 'text/plain',
                headers,
                body: { data: b64(email.body) },
              },
            },
          };
        },
      },
      getProfile: async () => ({
        data: { historyId: '424242', emailAddress: user.email },
      }),
      history: {
        list: async () => ({ data: { history: [] } }),
      },
    },
  };
  return gmail as unknown as gmail_v1.Gmail;
}
