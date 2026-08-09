/**
 * 500-user QA / reliability / scalability simulation.
 *
 * Drives the REAL production pipeline — ingestion (merge, lifecycle,
 * curation), radar, impact engine, alerts, job idempotency — against the
 * Firestore emulator, with mocked Gmail, mocked web pages, and a
 * deterministic fake Gemini that answers from ground truth embedded in the
 * fixtures. Every would-be paid API call is counted, none is made.
 *
 * Run:
 *   npx firebase emulators:exec --only firestore,pubsub --project demo-affects-qa \
 *     "npx jest --config jest.qa.config.js --runInBand"
 */
import * as fs from 'fs';
import * as path from 'path';

/* ------------------------- module mocks (hoisted) ------------------------- */

jest.mock('../config', () => {
  const actual = jest.requireActual('../config');
  const p = (v: string) => ({ value: () => v });
  return {
    ...actual,
    GEMINI_API_KEY: p('qa-fake-key'),
    GOOGLE_OAUTH_CLIENT_SECRET: p('qa-unused'),
    RESEND_API_KEY: p('re_qa_fake'),
    TOKEN_ENCRYPTION_KEY: p('qa-unused'),
    GOOGLE_OAUTH_CLIENT_ID: p('qa-unused'),
    GMAIL_OAUTH_REDIRECT_URI: p('http://localhost/cb'),
    APP_PUBLIC_URL: p('http://localhost:8081'),
    ALERT_EMAIL_FROM: p('Affects You QA <qa@example.com>'),
    GEMINI_EXTRACTION_MODEL: p('qa-fake-model'),
    GEMINI_RADAR_MODEL: p('qa-fake-model'),
  };
});

// Snapshot text storage: in-memory (Storage is not under test here).
jest.mock('../lib/firestore', () => {
  const actual = jest.requireActual('../lib/firestore');
  const files = new Map<string, string>();
  return {
    ...actual,
    storage: {
      bucket: () => ({
        file: (p: string) => ({
          save: async (text: string) => {
            files.set(p, String(text));
          },
          download: async () => {
            if (!files.has(p)) throw new Error(`404 storage object missing: ${p}`);
            return [Buffer.from(files.get(p)!, 'utf8')];
          },
        }),
      }),
    },
  };
});

jest.mock('../radar/fetcher', () => ({ fetchSourcePage: jest.fn() }));

// Pub/Sub publish is not under test (job-doc idempotency is) — no-op it so
// the sim needs only the Firestore emulator and can never reach the network.
jest.mock('@google-cloud/pubsub', () => ({
  PubSub: class {
    topic() {
      return { publishMessage: async () => 'qa-msg-id' };
    }
    async createTopic() {
      return [];
    }
  },
}));

jest.mock('../notify/email', () => ({
  sendAlertEmail: jest.fn(async (args: { to: string }) =>
    args.to.replace('@example.com', '').endsWith('7') ? 'failed' : 'sent',
  ),
}));
jest.mock('../notify/push', () => ({
  sendPush: jest.fn(async (args: { uid: string }) => (args.uid.endsWith('3') ? 'failed' : 'sent')),
}));

/* -------------------------------- imports -------------------------------- */

import {
  assessLifecycle,
  keysCompatible,
  normalizeKey,
  type Relationship,
} from '@affects-you/shared';
import { COL, db, FieldValue, now } from '../lib/firestore';
import { claimJob, enqueueJob, failJob, MAX_JOB_ATTEMPTS, TOPICS } from '../lib/jobs';
import { deterministicId } from '../lib/ids';
import { listMessageIds } from '../ingestion/gmail-client';
import { dedupeMessageIds, GMAIL_SEARCH_QUERIES } from '../ingestion/queries';
import { processMessages, type ScanStats } from '../ingestion/scan';
import { fetchSourcePage } from '../radar/fetcher';
import { processSource } from '../radar/worker';
import { processChangeEvent } from '../impact/worker';
import { processImpactAlert } from '../notify/worker';
import { sendAlertEmail } from '../notify/email';
import { CATALOG, orgByKey, RADAR_SCENARIOS } from './catalog';
import { buildWorld, type World } from './fixtures';
import {
  fakeGmailFor,
  installFakeGemini,
  newGmailCounters,
  type GeminiCounters,
  type GmailCounters,
} from './fakes';
import { QaRun } from './metrics';

/* ------------------------------ shared state ------------------------------ */

const SEED = 20260809;
const USERS = 500;

const run = new QaRun();
let world: World;
let gemini: GeminiCounters;
const gmailCounters: GmailCounters = newGmailCounters();
const fetchCalls = new Map<string, number>();
const pages = new Map<string, { ok: boolean; status: number; html?: string; error?: string }>();
let ingestionStats: ScanStats[] = [];
/** All stored relationships, refreshed at checkpoints. */
let relsByUser = new Map<string, Relationship[]>();
const eventIdsByOrgKey = new Map<string, string>();

const DAY = 24 * 3_600_000;
const orgDocId = (key: string): string => `org_${key}`;
const srcDocId = (key: string): string => `src_${key}`;

const limitConcurrent = async <T>(
  items: T[],
  limit: number,
  fn: (item: T, i: number) => Promise<void>,
): Promise<void> => {
  let idx = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      for (;;) {
        const i = idx++;
        if (i >= items.length) return;
        await fn(items[i]!, i);
      }
    }),
  );
};

async function wipeFirestore(): Promise<void> {
  const host = process.env.FIRESTORE_EMULATOR_HOST!;
  const project = process.env.GCLOUD_PROJECT!;
  const res = await fetch(
    `http://${host}/emulator/v1/projects/${project}/databases/(default)/documents`,
    { method: 'DELETE' },
  );
  if (!res.ok) throw new Error(`emulator wipe failed: ${res.status}`);
}

async function batchedWrites(
  ops: ((b: FirebaseFirestore.WriteBatch) => void)[],
): Promise<void> {
  for (let i = 0; i < ops.length; i += 400) {
    const batch = db.batch();
    for (const op of ops.slice(i, i + 400)) op(batch);
    await batch.commit();
  }
}

async function loadAllRelationships(): Promise<Map<string, Relationship[]>> {
  const snap = await db.collectionGroup('relationships').get();
  const map = new Map<string, Relationship[]>();
  for (const doc of snap.docs) {
    const data = { ...doc.data(), id: doc.id } as Relationship;
    const uid = doc.ref.path.split('/')[1]!;
    const list = map.get(uid) ?? [];
    list.push(data);
    map.set(uid, list);
  }
  return map;
}

/** Canonical orgKey a user's relationship for this catalog org should carry. */
function catalogOrgKey(key: string): string {
  return normalizeKey(orgByKey.get(key)!.name);
}

/**
 * Relationships that could represent this fixture subscription. Product-aware
 * and exact-plan-preferred, so sibling plans/products of the same org don't
 * bleed into each other's expectations (Prime vs Kindle, Standard vs
 * "Standard with ads").
 */
function matchesForSub(
  rels: Relationship[],
  orgKey: string,
  productName: string,
  planName: string,
  planVariants: string[],
): Relationship[] {
  const productKey = normalizeKey(productName);
  const planKey = normalizeKey(planName);
  const variantKeys = planVariants.map(normalizeKey);
  const orgMatches = rels.filter((r) => {
    if (r.orgKey !== orgKey) return false;
    const relProduct = r.productKey === r.orgKey ? '' : r.productKey;
    return keysCompatible(relProduct, productKey);
  });
  const exact = orgMatches.filter(
    (r) => r.planKey === planKey || variantKeys.includes(r.planKey),
  );
  if (exact.length > 0) return exact;
  return orgMatches.filter((r) => keysCompatible(r.planKey, planKey) || r.planKey === '');
}

const WATCHED = new Set(['confirmed', 'likely', 'needs_review']);

/* ------------------------------- radar pages ------------------------------ */

function pageHtml(orgName: string, lines: string[]): string {
  return `<html><head><title>${orgName}</title></head><body>
  <nav>Home · Pricing · Support</nav>
  <main>
    <h1>${orgName} plans</h1>
    ${lines.map((l) => `<p>${l}</p>`).join('\n    ')}
  </main>
  <footer>© 2026 ${orgName}. All rights reserved.</footer>
</body></html>`;
}

const radarMarker = (analysis: unknown): string =>
  `radargt${Buffer.from(JSON.stringify(analysis)).toString('hex')}`;

function setPage(url: string, html: string): void {
  pages.set(url, { ok: true, status: 200, html });
}

function sourceUrl(orgKey: string): string {
  return `https://${orgByKey.get(orgKey)!.domain}/pricing`;
}

/* ================================ the run ================================ */

beforeAll(() => {
  run.startMemorySampling();
  (fetchSourcePage as jest.Mock).mockImplementation(async (url: string) => {
    fetchCalls.set(url, (fetchCalls.get(url) ?? 0) + 1);
    return pages.get(url) ?? { ok: false, status: 404, error: 'HTTP 404' };
  });
});

afterAll(async () => {
  run.stopMemorySampling();
});

describe('Affects You — 500-user simulation', () => {
  it('phase 0: reset emulator, fakes, world', async () => {
    run.beginPhase('setup');
    await wipeFirestore();
    gemini = installFakeGemini();
    world = buildWorld(SEED, USERS);
    run.add('world.users', world.totals.users);
    run.add('world.subscriptions', world.totals.subscriptions);
    run.add('world.activeSubscriptions', world.totals.activeSubscriptions);
    run.add('world.maxSubsPerUser', world.totals.maxSubsPerUser);
    run.add('world.emails', world.totals.emails);
    run.add('world.noiseEmails', world.totals.noiseEmails);
    run.endPhase('setup');
    expect(world.users).toHaveLength(USERS);
  });

  it('phase 1: seed users, registry, sources, manual relationships', async () => {
    run.beginPhase('seed');
    const t = now();
    const ops: ((b: FirebaseFirestore.WriteBatch) => void)[] = [];

    for (const user of world.users) {
      ops.push((b) =>
        b.set(db.collection(COL.users).doc(user.uid), {
          uid: user.uid,
          email: user.email,
          ...(user.country ? { country: user.country } : {}),
          notifications: {
            push: user.pushPref,
            email: user.emailPref,
            minSeverity: user.minSeverity,
          },
          gmail: { connected: true, scanStatus: 'done' },
          pushTokens: user.pushTokens,
          onboardingComplete: false,
          createdAt: t,
          updatedAt: t,
        }),
      );
      for (const manual of user.manualSubs) {
        const id = deterministicId('rel', user.uid, normalizeKey(manual.orgName), '', 'manual');
        ops.push((b) =>
          b.set(db.collection(COL.relationships(user.uid)).doc(id), {
            id,
            userId: user.uid,
            orgName: manual.orgName,
            productName: '',
            planName: manual.planName,
            orgKey: normalizeKey(manual.orgName),
            productKey: '',
            planKey: normalizeKey(manual.planName),
            price: manual.price,
            currency: 'USD',
            billingPeriod: 'monthly',
            status: 'confirmed',
            confidence: 1,
            source: 'manual',
            evidence: [],
            createdAt: t,
            updatedAt: t,
          }),
        );
      }
    }

    for (const org of CATALOG) {
      if (!org.inRegistry) continue;
      const aliasSet = new Set([...(org.aliases ?? []), ...(org.emailNames ?? [])]);
      aliasSet.delete(org.name);
      ops.push((b) =>
        b.set(db.collection(COL.organizations).doc(orgDocId(org.key)), {
          name: org.name,
          aliases: [...aliasSet],
          domains: [org.domain],
          countries: [],
          status: 'active',
          createdAt: t,
          updatedAt: t,
        }),
      );
      for (const product of org.products) {
        if (!product.name) continue;
        const prodId = `prod_${org.key}_${normalizeKey(product.name).replace(/\s/g, '_')}`;
        ops.push((b) =>
          b.set(db.collection(COL.products(orgDocId(org.key))).doc(prodId), {
            orgId: orgDocId(org.key),
            name: product.name,
            aliases: product.aliases ?? [],
            plans: product.plans.map((p) => ({
              name: p.name,
              aliases: [
                ...(p.variants ?? []),
                ...(org.key === 'github' && p.name === 'Pro' ? ['Copilot Pro'] : []),
              ],
            })),
            status: 'active',
            createdAt: t,
            updatedAt: t,
          }),
        );
      }
    }

    for (const [orgKey, scenario] of Object.entries(RADAR_SCENARIOS)) {
      const org = orgByKey.get(orgKey)!;
      const productId =
        orgKey === 'github'
          ? `prod_github_copilot`
          : orgKey === 'microsoft'
            ? `prod_microsoft_microsoft_365`
            : orgKey === 'amazon'
              ? `prod_amazon_prime`
              : undefined;
      ops.push((b) =>
        b.set(db.collection(COL.sources).doc(srcDocId(orgKey)), {
          orgId: orgDocId(orgKey),
          ...(productId ? { productId } : {}),
          url: sourceUrl(orgKey),
          kind: scenario === 'tos_nonmaterial' ? 'terms' : 'pricing',
          label: `${org.name} ${scenario === 'tos_nonmaterial' ? 'terms' : 'pricing'}`,
          status: 'active',
          fetchIntervalHours: 24,
          nextFetchAt: 0,
          failureCount: 0,
          createdAt: t,
          updatedAt: t,
        }),
      );
    }

    await batchedWrites(ops);
    run.add('seed.writes', ops.length);
    run.endPhase('seed');
    expect(ops.length).toBeGreaterThan(USERS);
  });

  it('phase 2: gmail ingestion for all users', async () => {
    run.beginPhase('ingestion');
    ingestionStats = [];
    let done = 0;
    await limitConcurrent(world.users, 6, async (user) => {
      const gmail = fakeGmailFor(user, gmailCounters);
      const lists = await Promise.all(
        GMAIL_SEARCH_QUERIES.map((q) => listMessageIds(gmail, q, 100)),
      );
      const ids = dedupeMessageIds(lists);
      try {
        // Mirror onGmailScan's cap-continuation: a truncated pass enqueues a
        // follow-up until the inbox is fully swept.
        let rounds = 0;
        for (;;) {
          const stats = await processMessages(user.uid, gmail, ids);
          ingestionStats.push(stats);
          rounds += 1;
          if (!stats.capped || stats.emailsExtracted === 0 || rounds >= 5) break;
          run.add('ingestion.continuationRounds', 1);
        }
      } catch (err) {
        run.observe('ING-CRASH', 'processMessages threw for a user', `${user.uid}: ${String(err).slice(0, 200)}`);
      }
      done += 1;
      if (done % 50 === 0) {
        // eslint-disable-next-line no-console
        console.log(`  ingested ${done}/${USERS} users — extraction calls so far: ${gemini.extraction}`);
      }
    });
    const total = (k: keyof ScanStats) =>
      ingestionStats.reduce((s, x) => s + (typeof x[k] === 'number' ? (x[k] as number) : 0), 0);
    run.add('ingestion.candidatesFound', total('candidatesFound'));
    run.add('ingestion.emailsExamined', total('emailsExamined'));
    run.add('ingestion.emailsExtracted', total('emailsExtracted'));
    run.add('ingestion.created', total('created'));
    run.add('ingestion.updated', total('updated'));
    run.add('ingestion.skipped', total('skipped'));
    run.add('ingestion.consolidated', total('consolidated'));
    run.add('ingestion.curated', total('curated'));
    run.endPhase('ingestion');
    expect(ingestionStats.length).toBeGreaterThan(0);
  });

  it('phase 2b: data-quality assertions per user', async () => {
    run.beginPhase('ingestion-checks');
    relsByUser = await loadAllRelationships();

    for (const user of world.users) {
      const rels = relsByUser.get(user.uid) ?? [];

      for (const rel of rels) {
        run.check(
          'P0-CROSS-USER',
          'Relationship userId does not match its owner path',
          rel.userId === user.uid,
          `${user.uid} holds doc for ${rel.userId}`,
        );
      }

      const noiseOrgs = ['dealco', 'evil corp', 'examplebank', 'substack'];
      for (const rel of rels) {
        run.check(
          'NOISE-REL',
          'Noise email became a relationship',
          !noiseOrgs.includes(rel.orgKey),
          `${user.uid}: ${rel.orgName}`,
        );
      }

      for (const sub of user.subs) {
        const orgKey = sub.org.inRegistry
          ? catalogOrgKey(sub.org.key)
          : normalizeKey(sub.org.name);
        const matches = matchesForSub(
          rels,
          orgKey,
          sub.product.name,
          sub.plan.name,
          sub.plan.variants ?? [],
        );
        const active = matches.filter(
          (r) => WATCHED.has(r.status) && r.curation?.verdict !== 'ended',
        );
        const endedLike = matches.filter(
          (r) => r.status === 'ended' || r.curation?.verdict === 'ended',
        );

        switch (sub.intent) {
          case 'active':
          case 'plan_changed':
            run.check(
              'ACTIVE-MISSING',
              'Active subscription not discovered as watchable',
              active.length > 0 || matches.some((r) => WATCHED.has(r.status)),
              `${user.uid}: ${sub.org.name} ${sub.plan.name} (${sub.period})`,
            );
            break;
          case 'canceled':
            run.check(
              'CANCELED-ACTIVE',
              'Canceled subscription still active-watchable after scan',
              active.filter((r) => r.status !== 'needs_review').length === 0,
              `${user.uid}: ${sub.org.name} ${sub.plan.name}`,
            );
            run.check(
              'CANCELED-TRACKED',
              'Canceled subscription left no ended record at all',
              endedLike.length > 0 || matches.length > 0,
              `${user.uid}: ${sub.org.name}`,
            );
            break;
          case 'stale':
            // Yearly cadence: a 5-8 month silence is NOT evidence of lapse —
            // no system could know. Only sub-yearly cadences are judgeable.
            if (sub.period === 'yearly' || sub.period === 'unknown') break;
            run.check(
              'STALE-ACTIVE',
              'Stale (lapsed) subscription still active-watchable',
              active.filter((r) => r.status === 'likely' || r.status === 'confirmed').length === 0,
              `${user.uid}: ${sub.org.name} ${sub.plan.name}`,
            );
            break;
          case 'trial':
          case 'free':
            run.check(
              'FREE-MISSING',
              'Free/trial subscription not discovered',
              matches.length > 0,
              `${user.uid}: ${sub.org.name} (${sub.intent})`,
            );
            break;
        }
      }

      // Duplicates: two active-watch docs for the same org with compatible names.
      const activeRels = rels.filter((r) => WATCHED.has(r.status));
      for (let i = 0; i < activeRels.length; i++) {
        for (let j = i + 1; j < activeRels.length; j++) {
          const a = activeRels[i]!;
          const b = activeRels[j]!;
          if (a.orgKey !== b.orgKey) continue;
          const aProduct = a.productKey === a.orgKey ? '' : a.productKey;
          const bProduct = b.productKey === b.orgKey ? '' : b.productKey;
          if (keysCompatible(aProduct, bProduct) && keysCompatible(a.planKey, b.planKey)) {
            run.observe(
              'DUP-ACTIVE',
              'Two compatible active relationships for the same subscription',
              `${user.uid}: ${a.orgName} [${a.productName}|${a.planName}] vs [${b.productName}|${b.planName}]`,
            );
          }
        }
      }
    }

    const totalRels = [...relsByUser.values()].reduce((s, l) => s + l.length, 0);
    run.add('data.relationships', totalRels);
    run.endPhase('ingestion-checks');
    expect(totalRels).toBeGreaterThan(0);
  });

  it('phase 3: rescan 50 users — must cost zero extractions', async () => {
    run.beginPhase('rescan');
    const sample = world.users.slice(0, 50);
    const before = gemini.extraction;
    const relCountBefore = [...relsByUser.values()].reduce((s, l) => s + l.length, 0);
    await limitConcurrent(sample, 6, async (user) => {
      const gmail = fakeGmailFor(user, gmailCounters);
      const lists = await Promise.all(
        GMAIL_SEARCH_QUERIES.map((q) => listMessageIds(gmail, q, 100)),
      );
      const stats = await processMessages(user.uid, gmail, dedupeMessageIds(lists));
      run.check(
        'RESCAN-CREATED',
        'Rescan created new relationships from already-seen emails',
        stats.created === 0,
        `${user.uid}: created ${stats.created}`,
      );
    });
    const delta = gemini.extraction - before;
    run.add('rescan.extractionCalls', delta);
    run.check('RESCAN-REEXTRACT', 'Rescan re-paid Gemini for already-judged emails', delta === 0, `delta=${delta}`);
    relsByUser = await loadAllRelationships();
    const relCountAfter = [...relsByUser.values()].reduce((s, l) => s + l.length, 0);
    run.check(
      'RESCAN-GROWTH',
      'Rescan changed total relationship count',
      relCountAfter === relCountBefore,
      `${relCountBefore} -> ${relCountAfter}`,
    );
    run.endPhase('rescan');
    expect(delta).toBeLessThanOrEqual(50); // hard stop if the ledger is completely broken
  });

  it('phase 4: simulate onboarding confirmation for 80% of users', async () => {
    run.beginPhase('confirm');
    const t = now();
    const ops: ((b: FirebaseFirestore.WriteBatch) => void)[] = [];
    for (const user of world.users) {
      if (!user.completesOnboarding) continue;
      for (const rel of relsByUser.get(user.uid) ?? []) {
        if (rel.status !== 'likely') continue;
        const verdict = rel.curation?.verdict;
        if (verdict === 'ended' || verdict === 'not_subscription') continue;
        const active =
          verdict === 'current' ||
          assessLifecycle({
            evidence: rel.evidence ?? [],
            billingPeriod: rel.billingPeriod,
            ...(rel.renewalDate ? { renewalDate: rel.renewalDate } : {}),
            now: t,
          }).state === 'active';
        if (!active) continue;
        ops.push((b) =>
          b.update(db.collection(COL.relationships(user.uid)).doc(rel.id), {
            status: 'confirmed',
            confidence: 1,
            updatedAt: t,
          }),
        );
      }
    }
    await batchedWrites(ops);
    run.add('confirm.confirmed', ops.length);
    relsByUser = await loadAllRelationships();
    run.endPhase('confirm');
    expect(ops.length).toBeGreaterThan(0);
  });

  it('phase 5: radar — baseline then one scenario per source', async () => {
    run.beginPhase('radar');

    // Baselines.
    for (const orgKey of Object.keys(RADAR_SCENARIOS)) {
      const org = orgByKey.get(orgKey)!;
      const lines = org.products.flatMap((p) =>
        p.plans.map(
          (pl) =>
            `${[p.name, pl.name].filter(Boolean).join(' ')} — US$${pl.price.toFixed(2)}/${pl.period === 'yearly' ? 'yr' : 'mo'}`,
        ),
      );
      setPage(sourceUrl(orgKey), pageHtml(org.name, lines));
      await processSource(srcDocId(orgKey));
    }
    const eventsAfterBaseline = (await db.collection(COL.changeEvents).count().get()).data().count;
    run.check(
      'RADAR-BASELINE-EVENT',
      'Baseline fetch produced a ChangeEvent',
      eventsAfterBaseline === 0,
      `events=${eventsAfterBaseline}`,
    );

    const analysisFor = (orgKey: string): Record<string, unknown> | undefined => {
      switch (RADAR_SCENARIOS[orgKey]) {
        case 'price_increase_plan':
          return {
            isMaterial: true,
            eventTypes: ['PRICE_CHANGE'],
            summary: 'Creative Cloud Individual rises from $59.99 to $69.99/month.',
            affectedPlans: ['Individual'],
            oldState: '$59.99/mo',
            newState: '$69.99/mo',
            oldPrices: [{ plan: 'Individual', price: 59.99, currency: 'USD', billingPeriod: 'monthly' }],
            newPrices: [{ plan: 'Individual', price: 69.99, currency: 'USD', billingPeriod: 'monthly' }],
            geography: [],
            conditions: '',
            confidence: 0.95,
          };
        case 'price_increase_all':
          return {
            isMaterial: true,
            eventTypes: ['PRICE_CHANGE'],
            summary: 'All Spotify Premium plans rise by $1/month.',
            affectedPlans: [],
            oldState: '',
            newState: '',
            oldPrices: [
              { plan: 'Premium Individual', price: 11.99, currency: 'USD', billingPeriod: 'monthly' },
              { plan: 'Premium Duo', price: 16.99, currency: 'USD', billingPeriod: 'monthly' },
              { plan: 'Premium Family', price: 19.99, currency: 'USD', billingPeriod: 'monthly' },
              { plan: 'Premium Student', price: 5.99, currency: 'USD', billingPeriod: 'monthly' },
            ],
            newPrices: [
              { plan: 'Premium Individual', price: 12.99, currency: 'USD', billingPeriod: 'monthly' },
              { plan: 'Premium Duo', price: 17.99, currency: 'USD', billingPeriod: 'monthly' },
              { plan: 'Premium Family', price: 20.99, currency: 'USD', billingPeriod: 'monthly' },
              { plan: 'Premium Student', price: 6.99, currency: 'USD', billingPeriod: 'monthly' },
            ],
            geography: [],
            conditions: '',
            confidence: 0.93,
          };
        case 'price_decrease':
          return {
            isMaterial: true,
            eventTypes: ['PRICE_CHANGE'],
            summary: 'Netflix Premium drops from $22.99 to $19.99.',
            affectedPlans: ['Premium'],
            oldState: '$22.99',
            newState: '$19.99',
            oldPrices: [{ plan: 'Premium', price: 22.99, currency: 'USD', billingPeriod: 'monthly' }],
            newPrices: [{ plan: 'Premium', price: 19.99, currency: 'USD', billingPeriod: 'monthly' }],
            geography: [],
            conditions: '',
            confidence: 0.94,
          };
        case 'feature_removed_tier':
          return {
            isMaterial: true,
            eventTypes: ['FEATURE_REMOVED'],
            summary: 'Copilot Pro loses unlimited completions.',
            affectedPlans: ['Copilot Pro'],
            oldState: 'Unlimited completions',
            newState: '2000 completions/month',
            oldPrices: [],
            newPrices: [],
            geography: [],
            conditions: '',
            confidence: 0.9,
          };
        case 'new_customers_only':
          return {
            isMaterial: true,
            eventTypes: ['PRICE_CHANGE'],
            summary: 'Canva Pro price rises for new customers.',
            affectedPlans: ['Pro'],
            oldState: '$12.99',
            newState: '$15.99',
            oldPrices: [{ plan: 'Pro', price: 12.99, currency: 'USD', billingPeriod: 'monthly' }],
            newPrices: [{ plan: 'Pro', price: 15.99, currency: 'USD', billingPeriod: 'monthly' }],
            geography: [],
            conditions:
              'Existing subscribers keep their current price; the new price applies to new customers only.',
            confidence: 0.92,
          };
        case 'billing_policy':
          return {
            isMaterial: true,
            eventTypes: ['BILLING_CHANGE'],
            summary: 'Anthropic switches to billing in advance for all plans.',
            affectedPlans: [],
            oldState: 'Billed in arrears',
            newState: 'Billed in advance',
            oldPrices: [],
            newPrices: [],
            geography: [],
            conditions: '',
            confidence: 0.9,
          };
        case 'tos_nonmaterial':
          return {
            isMaterial: false,
            eventTypes: [],
            summary: '',
            affectedPlans: [],
            oldState: '',
            newState: '',
            oldPrices: [],
            newPrices: [],
            geography: [],
            conditions: '',
            confidence: 0.88,
          };
        case 'country_specific':
          return {
            isMaterial: true,
            eventTypes: ['PRICE_CHANGE'],
            summary: 'Microsoft 365 Personal rises in Germany.',
            affectedPlans: ['Personal'],
            oldState: '$6.99',
            newState: '$7.99',
            oldPrices: [{ plan: 'Personal', price: 6.99, currency: 'USD', billingPeriod: 'monthly' }],
            newPrices: [{ plan: 'Personal', price: 7.99, currency: 'USD', billingPeriod: 'monthly' }],
            geography: ['DE'],
            conditions: '',
            confidence: 0.91,
          };
        case 'effective_after_renewal':
          return {
            isMaterial: true,
            eventTypes: ['PRICE_CHANGE'],
            summary: 'Amazon Prime monthly rises, effective next renewal cycle.',
            affectedPlans: ['Monthly'],
            oldState: '$14.99',
            newState: '$16.99',
            oldPrices: [{ plan: 'Monthly', price: 14.99, currency: 'USD', billingPeriod: 'monthly' }],
            newPrices: [{ plan: 'Monthly', price: 16.99, currency: 'USD', billingPeriod: 'monthly' }],
            effectiveDate: new Date(world.now + 45 * DAY).toISOString().slice(0, 10),
            geography: [],
            conditions: 'Applies from your first renewal after the effective date.',
            confidence: 0.9,
          };
        default:
          return undefined;
      }
    };

    for (const [orgKey, scenario] of Object.entries(RADAR_SCENARIOS)) {
      const org = orgByKey.get(orgKey)!;
      const url = sourceUrl(orgKey);
      const baselineHtml = pages.get(url)!.html!;

      switch (scenario) {
        case 'unchanged':
          break; // identical page
        case 'cosmetic':
          setPage(url, baselineHtml.replace('© 2026', '© 2027'));
          break;
        case 'outage':
          pages.set(url, { ok: false, status: 503, error: 'HTTP 503' });
          break;
        case 'slow_timeout':
          pages.set(url, { ok: false, status: 0, error: 'Timeout after 30000ms' });
          break;
        case 'malformed_html': {
          const analysis = {
            isMaterial: true,
            eventTypes: ['PLAN_CHANGE'],
            summary: 'Notion reshuffles plan lineup.',
            affectedPlans: [],
            oldState: '',
            newState: '',
            oldPrices: [],
            newPrices: [],
            geography: [],
            conditions: '',
            confidence: 0.85,
          };
          pages.set(url, {
            ok: true,
            status: 200,
            html: `<html><body><main><h1>Notion plans<p>Business now includes AI <div><span>${radarMarker(
              analysis,
            )}<table><tr><td>broken`,
          });
          break;
        }
        case 'malformed_ai':
          setPage(
            url,
            baselineHtml.replace(
              '</main>',
              `<p>Professional plan changes coming.</p><p>radargtbaadf00d</p></main>`,
            ),
          );
          break;
        default: {
          const analysis = analysisFor(orgKey)!;
          setPage(
            url,
            baselineHtml.replace(
              '</main>',
              `<p>Updated pricing details.</p><p>${radarMarker(analysis)}</p></main>`,
            ),
          );
        }
      }

      if (scenario === 'outage') {
        for (let i = 0; i < 5; i++) await processSource(srcDocId(orgKey));
      } else {
        await processSource(srcDocId(orgKey));
      }

      const srcSnap = await db.collection(COL.sources).doc(srcDocId(orgKey)).get();
      const src = srcSnap.data()!;
      const events = await db
        .collection(COL.changeEvents)
        .where('orgId', '==', orgDocId(orgKey))
        .get();

      switch (scenario) {
        case 'unchanged':
        case 'cosmetic':
          run.check(
            `RADAR-${scenario}`,
            `${scenario} page produced a ChangeEvent`,
            events.size === 0,
            `${org.name}: ${events.size} events`,
          );
          break;
        case 'outage':
          run.check(
            'RADAR-outage-status',
            'Outage did not mark the source failing after 5 failures',
            src.status === 'failing' && src.failureCount === 5,
            `${org.name}: status=${src.status} failures=${src.failureCount}`,
          );
          run.check(
            'RADAR-outage-event',
            'Outage produced a ChangeEvent',
            events.size === 0,
            org.name,
          );
          break;
        case 'slow_timeout':
          run.check(
            'RADAR-timeout',
            'Timeout produced a ChangeEvent',
            events.size === 0 && src.failureCount === 1,
            `${org.name}: failures=${src.failureCount}`,
          );
          break;
        case 'tos_nonmaterial':
          run.check(
            'RADAR-nonmaterial',
            'Non-material ToS change produced a ChangeEvent',
            events.size === 0,
            org.name,
          );
          break;
        case 'malformed_ai': {
          const pending = events.docs.filter((d) => d.data().status === 'pending_review');
          run.check(
            'RADAR-malformed-ai',
            'Malformed AI output did not produce a pending_review event',
            pending.length === 1,
            `${org.name}: ${events.size} events`,
          );
          // Redelivery must not duplicate the pending event.
          await processSource(srcDocId(orgKey));
          const again = await db
            .collection(COL.changeEvents)
            .where('orgId', '==', orgDocId(orgKey))
            .get();
          run.check(
            'RADAR-malformed-ai-dup',
            'Retry after malformed AI duplicated the pending event',
            again.size === events.size,
            `${org.name}: ${events.size} -> ${again.size}`,
          );
          if (again.size === events.size) run.add('dup.changeEventsPrevented', 1);
          break;
        }
        default: {
          const confirmed = events.docs.filter((d) => d.data().status === 'confirmed');
          const ok = run.check(
            `RADAR-event-${scenario}`,
            `Scenario ${scenario} did not yield exactly one confirmed ChangeEvent`,
            confirmed.length === 1,
            `${org.name}: confirmed=${confirmed.length}/${events.size}`,
          );
          if (ok) eventIdsByOrgKey.set(orgKey, confirmed[0]!.id);
        }
      }
    }

    // Outage recovery.
    setPage(sourceUrl('dropbox'), pageHtml('Dropbox', ['Plus — US$11.99/mo (new page)']));
    await processSource(srcDocId('dropbox'));
    const dropbox = (await db.collection(COL.sources).doc(srcDocId('dropbox')).get()).data()!;
    run.check(
      'RADAR-recovery',
      'Source did not recover to active after the outage ended',
      dropbox.status === 'active' && dropbox.failureCount === 0,
      `status=${dropbox.status}`,
    );

    // Global-once: fetches scale with sources, never with subscriber count.
    for (const [url, count] of fetchCalls) {
      run.add(`radar.fetch[${new URL(url).hostname}]`, count);
    }
    const spotifySubscribers = [...relsByUser.values()]
      .flat()
      .filter((r) => r.orgKey === 'spotify').length;
    run.add('radar.spotifySubscribers', spotifySubscribers);
    run.check(
      'RADAR-GLOBAL-ONCE',
      'Source fetch count scaled with subscriber count',
      (fetchCalls.get(sourceUrl('spotify')) ?? 0) <= 3,
      `spotify fetches=${fetchCalls.get(sourceUrl('spotify'))} subscribers=${spotifySubscribers}`,
    );

    run.endPhase('radar');
    expect(eventIdsByOrgKey.size).toBeGreaterThanOrEqual(7);
  });

  it('phase 6: impact engine — targeting, deltas, idempotency', async () => {
    run.beginPhase('impact');
    relsByUser = await loadAllRelationships();
    const allRels = [...relsByUser.values()].flat();
    const userById = new Map(world.users.map((u) => [u.uid, u]));

    // Fixture truth: which (uid, orgKey) pairs are genuinely over?
    const deadPairs = new Set<string>();
    for (const u of world.users) {
      for (const s of u.subs) {
        if (s.intent === 'canceled' || s.intent === 'stale') {
          deadPairs.add(`${u.uid}|${s.org.inRegistry ? catalogOrgKey(s.org.key) : normalizeKey(s.org.name)}|${normalizeKey(s.plan.name)}`);
        }
      }
    }

    let impactsCreated = 0;
    for (const [orgKey, eventId] of eventIdsByOrgKey) {
      const created = await processChangeEvent(eventId);
      impactsCreated += created;
      run.add(`impact.created[${orgKey}]`, created);

      // Duplicate delivery of the same ChangeEvent.
      const again = await processChangeEvent(eventId);
      run.check(
        'IMPACT-REDELIVERY',
        'Redelivered ChangeEvent produced additional impacts',
        again === 0,
        `${orgKey}: ${again}`,
      );
      if (again === 0) run.add('dup.impactRunsPrevented', 1);
    }
    run.add('impact.totalCreated', impactsCreated);

    // Force the create-level guard too: clear the processed flag and re-run.
    const adobeEvent = eventIdsByOrgKey.get('adobe');
    if (adobeEvent) {
      const before = (await db.collectionGroup('impacts').count().get()).data().count;
      await db
        .collection(COL.changeEvents)
        .doc(adobeEvent)
        .update({ impactsProcessedAt: FieldValue.delete() });
      const rerun = await processChangeEvent(adobeEvent);
      const after = (await db.collectionGroup('impacts').count().get()).data().count;
      run.check(
        'IMPACT-CREATE-IDEMPOTENT',
        'Deterministic impact ids failed to dedupe a forced re-fanout',
        after === before && rerun === 0,
        `before=${before} after=${after} rerun=${rerun}`,
      );
      if (after === before) run.add('dup.impactsPrevented', before === 0 ? 0 : rerun === 0 ? 1 : 0);
    }

    // Verdict quality per event.
    const impactsSnap = await db.collectionGroup('impacts').get();
    const impactsByEvent = new Map<string, { uid: string; data: FirebaseFirestore.DocumentData }[]>();
    for (const doc of impactsSnap.docs) {
      const uid = doc.ref.path.split('/')[1]!;
      const list = impactsByEvent.get(doc.data().changeEventId) ?? [];
      list.push({ uid, data: doc.data() });
      impactsByEvent.set(doc.data().changeEventId, list);
    }

    const scopeCheck = (
      orgKey: string,
      opts: {
        plans?: string[];
        geo?: string[];
        deltaAmount?: number;
        deltaAnnual?: number;
        expectNone?: boolean;
        productKeyScope?: string;
      },
    ) => {
      const eventId = eventIdsByOrgKey.get(orgKey);
      if (!eventId) return;
      const impacts = impactsByEvent.get(eventId) ?? [];
      const canonicalOrg = catalogOrgKey(orgKey);

      if (opts.expectNone && impacts.length > 0) {
        run.observe(
          'CONDITIONS-IGNORED',
          'Impacts created for a change that excludes existing customers',
          `${orgKey}: ${impacts.length} impacts (conditions text was explicit)`,
        );
      }

      for (const { uid, data } of impacts) {
        const rel = (relsByUser.get(uid) ?? []).find((r) => r.id === data.relationshipId);
        run.check(
          'IMPACT-ORG-SCOPE',
          'Impact created for a relationship of a different org',
          rel !== undefined && rel.orgKey === canonicalOrg,
          `${orgKey} -> ${uid}: ${rel?.orgName}`,
        );
        if (rel && opts.plans && data.matchMethod === 'deterministic' && rel.planKey) {
          run.check(
            'IMPACT-PLAN-SCOPE',
            'Deterministic impact for a plan outside the affected set',
            opts.plans.map(normalizeKey).some((p) => keysCompatible(p, rel.planKey)),
            `${orgKey} -> ${uid}: plan=${rel.planName}`,
          );
        }
        if (rel && opts.geo) {
          const country = rel.country ?? userById.get(uid)?.country;
          run.check(
            'IMPACT-GEO-SCOPE',
            'Geo-limited impact reached a user in an excluded region',
            country === undefined || opts.geo.includes(country),
            `${orgKey} -> ${uid}: country=${country}`,
          );
          if (country === undefined) {
            run.check(
              'IMPACT-GEO-CONFIDENCE',
              'Unknown-region geo impact not depressed below notify bar',
              (data.confidence as number) < 0.6,
              `${orgKey} -> ${uid}: confidence=${data.confidence}`,
            );
          }
        }
        if (opts.deltaAmount !== undefined && data.matchMethod === 'deterministic' && rel?.planKey) {
          run.check(
            'IMPACT-DELTA',
            'Financial delta wrong for a plan-scoped price change',
            data.deltaAmount === opts.deltaAmount &&
              (opts.deltaAnnual === undefined || data.deltaAnnual === opts.deltaAnnual),
            `${orgKey} -> ${uid}: delta=${data.deltaAmount}/${data.deltaAnnual}`,
          );
        }
        if (rel && deadPairs.has(`${uid}|${rel.orgKey}|${rel.planKey}`)) {
          run.observe(
            'IMPACT-DEAD-SUB',
            'Impact created for a subscription the fixtures say is over',
            `${orgKey} -> ${uid}: ${rel.orgName} ${rel.planName} [${rel.status}]`,
          );
        }
        run.add('impact.aiResolved', data.matchMethod === 'ai' ? 1 : 0);
      }

      // False negatives: watched, in-scope stored rels with no impact.
      if (!opts.expectNone) {
        const impacted = new Set(impacts.map((i) => `${i.uid}|${i.data.relationshipId}`));
        for (const rel of allRels) {
          if (rel.orgKey !== canonicalOrg) continue;
          if (!(rel.status === 'confirmed' || rel.status === 'likely')) continue;
          if (rel.status === 'likely' && rel.curation?.verdict === 'ended') continue;
          if (opts.productKeyScope && rel.productKey && rel.productKey !== opts.productKeyScope) continue;
          if (opts.plans && rel.planKey && !opts.plans.map(normalizeKey).some((p) => keysCompatible(p, rel.planKey))) {
            continue;
          }
          if (opts.plans && !rel.planKey) continue; // ambiguous path — AI decides
          if (opts.geo) {
            const country = rel.country ?? userById.get(rel.userId)?.country;
            if (country && !opts.geo.includes(country)) continue;
          }
          if (deadPairs.has(`${rel.userId}|${rel.orgKey}|${rel.planKey}`)) continue;
          if (rel.status === 'likely') {
            const lifecycle = assessLifecycle({
              evidence: rel.evidence ?? [],
              billingPeriod: rel.billingPeriod,
              ...(rel.renewalDate ? { renewalDate: rel.renewalDate } : {}),
              now: now(),
            });
            if (lifecycle.state === 'ended') continue;
          }
          run.check(
            'IMPACT-MISSED',
            'Watched, in-scope relationship received no impact',
            impacted.has(`${rel.userId}|${rel.id}`),
            `${orgKey} -> ${rel.userId}: ${rel.orgName} ${rel.planName} [${rel.status}]`,
          );
        }
      }
    };

    scopeCheck('adobe', { plans: ['Individual'], deltaAmount: 10, deltaAnnual: 120, productKeyScope: 'creative cloud' });
    scopeCheck('spotify', { deltaAmount: 1, deltaAnnual: 12 });
    scopeCheck('netflix', { plans: ['Premium'], deltaAmount: -3, deltaAnnual: -36 });
    scopeCheck('github', { plans: ['Copilot Pro', 'Pro'], productKeyScope: 'copilot' });
    scopeCheck('canva', { plans: ['Pro'], expectNone: true });
    scopeCheck('anthropic', {});
    scopeCheck('microsoft', { plans: ['Personal'], geo: ['DE'], productKeyScope: 'microsoft 365' });
    scopeCheck('amazon', { plans: ['Monthly'], productKeyScope: 'prime' });

    run.endPhase('impact');
    expect(impactsSnap.size).toBeGreaterThan(0);
  });

  it('phase 7: alerts — dedupe, channels, severity bars', async () => {
    run.beginPhase('alerts');
    const impactsSnap = await db.collectionGroup('impacts').get();
    const pairs = impactsSnap.docs.map((d) => ({
      uid: d.ref.path.split('/')[1]!,
      impactId: d.id,
      confidence: d.data().confidence as number,
    }));

    await limitConcurrent(pairs, 8, async (p) => {
      try {
        await processImpactAlert(p.uid, p.impactId);
      } catch (err) {
        run.observe('ALERT-CRASH', 'processImpactAlert threw', `${p.uid}/${p.impactId}: ${String(err).slice(0, 160)}`);
      }
    });

    const alertsBefore = (await db.collectionGroup('alerts').count().get()).data().count;
    // Duplicate deliveries must not double-alert.
    await limitConcurrent(pairs.slice(0, 200), 8, async (p) => {
      await processImpactAlert(p.uid, p.impactId);
    });
    const alertsAfter = (await db.collectionGroup('alerts').count().get()).data().count;
    run.check(
      'ALERT-DUP',
      'Duplicate alert deliveries created extra alerts',
      alertsAfter === alertsBefore,
      `${alertsBefore} -> ${alertsAfter}`,
    );
    if (alertsAfter === alertsBefore) run.add('dup.alertsPrevented', Math.min(200, pairs.length));

    const alertsSnap = await db.collectionGroup('alerts').get();
    run.add('alerts.total', alertsSnap.size);
    const userById = new Map(world.users.map((u) => [u.uid, u]));
    for (const doc of alertsSnap.docs) {
      const uid = doc.ref.path.split('/')[1]!;
      const user = userById.get(uid);
      const a = doc.data();
      const impact = pairs.find((p) => p.uid === uid && p.impactId === a.impactId);
      if (!user || !impact) continue;
      if (!user.emailPref) {
        run.check(
          'ALERT-EMAIL-PREF',
          'Email sent despite email notifications disabled',
          a.channels?.email === 'skipped',
          `${uid}: ${a.channels?.email}`,
        );
      }
      if (impact.confidence < 0.6) {
        run.check(
          'ALERT-LOWCONF',
          'Low-confidence impact triggered push/email',
          a.channels?.email === 'skipped' && a.channels?.push === 'skipped',
          `${uid}: conf=${impact.confidence} email=${a.channels?.email} push=${a.channels?.push}`,
        );
      }
      if (a.channels?.email === 'failed') {
        run.add('alerts.emailFailed', 1);
      }
      if (a.channels?.push === 'failed') run.add('alerts.pushFailed', 1);
      if (user.pushTokens.length === 0) {
        run.check(
          'ALERT-PUSH-NOTOKEN',
          'Push attempted for a user with no devices',
          a.channels?.push === 'skipped',
          `${uid}: ${a.channels?.push}`,
        );
      }
    }
    run.add('alerts.emailMockCalls', (sendAlertEmail as jest.Mock).mock.calls.length);
    run.endPhase('alerts');
    expect(alertsSnap.size).toBeGreaterThan(0);
  });

  it('phase 8: queue idempotency and failure injection', async () => {
    run.beginPhase('failure-injection');

    // enqueue dedupe
    const j1 = await enqueueJob(TOPICS.impactMatch, { changeEventId: 'qa-x' }, ['qa-x']);
    const j2 = await enqueueJob(TOPICS.impactMatch, { changeEventId: 'qa-x' }, ['qa-x']);
    run.check('JOB-ENQUEUE-DEDUPE', 'Same logical job enqueued twice', j1 === j2, `${j1} vs ${j2}`);

    // claim: first wins, duplicate delivery skips
    const c1 = await claimJob(j1);
    const c2 = await claimJob(j1);
    run.check('JOB-CLAIM-DUP', 'Duplicate delivery claimed an already-running job', c1 && !c2, `c1=${c1} c2=${c2}`);
    if (c1 && !c2) run.add('dup.jobClaimsPrevented', 1);

    // failure ladder to dead-letter
    let verdict: 'retryable' | 'dead' = 'retryable';
    for (let i = 0; i < MAX_JOB_ATTEMPTS; i++) {
      verdict = await failJob(j1, new Error(`qa failure ${i}`));
      if (verdict === 'dead') break;
      await db.collection(COL.jobs).doc(j1).update({ status: 'failed' });
      await enqueueJob(TOPICS.impactMatch, { changeEventId: 'qa-x' }, ['qa-x']);
      await claimJob(j1);
    }
    run.check('JOB-DEAD-LETTER', 'Job never reached dead-letter after max attempts', verdict === 'dead', `verdict=${verdict}`);

    // Missing / malformed inputs never crash workers.
    const ghostCreated = await processChangeEvent('ce-does-not-exist');
    run.check('WORKER-MISSING-EVENT', 'Missing ChangeEvent crashed the impact worker', ghostCreated === 0, String(ghostCreated));

    const t = now();
    await db.collection(COL.changeEvents).doc('qa-ghost-org').set({
      id: 'qa-ghost-org',
      sourceId: 'src_ghost',
      orgId: 'org_does_not_exist',
      detectedAt: t,
      eventTypes: ['PRICE_CHANGE'],
      summary: 'Ghost org event',
      details: { affectedPlans: [], oldState: '', newState: '', oldPrices: [], newPrices: [], geography: [], conditions: '' },
      confidence: 0.9,
      status: 'confirmed',
      newSnapshotId: 'snap-x',
      diffExcerpt: '',
      model: 'qa',
      createdAt: t,
      updatedAt: t,
    });
    const ghostImpacts = await processChangeEvent('qa-ghost-org');
    run.check('WORKER-GHOST-ORG', 'ChangeEvent with missing org record misbehaved', ghostImpacts === 0, String(ghostImpacts));

    await processImpactAlert('quser000', 'impact-does-not-exist');

    // Worker restart mid-scan: partial run then full run must be idempotent.
    const user = world.users[7]!;
    const before = (relsByUser.get(user.uid) ?? []).length;
    const gmail = fakeGmailFor(user, gmailCounters);
    const lists = await Promise.all(GMAIL_SEARCH_QUERIES.map((q) => listMessageIds(gmail, q, 100)));
    const ids = dedupeMessageIds(lists);
    await processMessages(user.uid, gmail, ids.slice(0, Math.floor(ids.length / 2)));
    await processMessages(user.uid, gmail, ids);
    const after = (await db.collection(COL.relationships(user.uid)).get()).docs.length;
    run.check(
      'RESTART-IDEMPOTENT',
      'Partial scan + full rerun changed the relationship count',
      after === before,
      `${user.uid}: ${before} -> ${after}`,
    );

    run.endPhase('failure-injection');
  });

  it('phase 9: collect metrics and write results file', async () => {
    run.beginPhase('report');
    const count = async (q: FirebaseFirestore.Query) => (await q.count().get()).data().count;

    run.add('final.users', await count(db.collection(COL.users)));
    run.add('final.relationships', await count(db.collectionGroup('relationships')));
    for (const status of ['confirmed', 'likely', 'needs_review', 'ended', 'rejected', 'paused']) {
      run.add(
        `final.relationships.${status}`,
        await count(db.collectionGroup('relationships').where('status', '==', status)),
      );
    }
    run.add('final.changeEvents', await count(db.collection(COL.changeEvents)));
    run.add('final.impacts', await count(db.collectionGroup('impacts')));
    run.add('final.alerts', await count(db.collectionGroup('alerts')));
    run.add('final.jobs', await count(db.collection(COL.jobs)));
    run.add('final.auditLogs', await count(db.collection(COL.auditLogs)));

    run.add('gemini.extraction', gemini.extraction);
    run.add('gemini.curation', gemini.curation);
    run.add('gemini.radar', gemini.radar);
    run.add('gemini.resolve', gemini.resolve);
    run.add('gemini.garbageInjected', gemini.garbageReturned);
    run.add('gmail.list', gmailCounters.list);
    run.add('gmail.metadataGet', gmailCounters.metadataGet);
    run.add('gmail.fullGet', gmailCounters.fullGet);

    const summary = run.summary();
    const outDir = path.join(__dirname, '..', '..', 'qa-results');
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, 'latest.json'), JSON.stringify(summary, null, 2));
    // eslint-disable-next-line no-console
    console.log(`\nQA RESULTS -> services/functions/qa-results/latest.json`);
    // eslint-disable-next-line no-console
    console.log(JSON.stringify(summary.counters, null, 2));
    // eslint-disable-next-line no-console
    console.log('\nFINDINGS:');
    for (const f of summary.findings as { id: string; title: string; count: number; samples: string[] }[]) {
      // eslint-disable-next-line no-console
      console.log(`  [${f.id}] x${f.count} — ${f.title}\n    e.g. ${f.samples[0] ?? ''}`);
    }
    run.endPhase('report');
    expect(summary).toBeTruthy();
  });
});
