/// <reference types="jest" />
/**
 * End-to-end policy pipeline: provider version → diff → AI judgement →
 * PolicyChange → watcher fan-out → delivery.
 *
 * Drives the REAL workers (processTrackedPolicy, processPolicyNotify) against
 * the Firestore emulator. Mocked: the change-data provider, Gemini, push,
 * email, and Cloud Storage. Nothing external is contacted and nothing is paid
 * for.
 *
 * The question this suite answers: does a user get notified when — and ONLY
 * when — a service they watch makes a change that actually matters?
 */

/* ------------------------- module mocks (hoisted) ------------------------- */

jest.mock('../config', () => {
  const actual = jest.requireActual('../config');
  const p = (v: string) => ({ value: () => v });
  return {
    ...actual,
    GEMINI_API_KEY: p('fake'),
    RESEND_API_KEY: p('fake'),
    TOKEN_ENCRYPTION_KEY: p('fake'),
    GOOGLE_OAUTH_CLIENT_SECRET: p('fake'),
    GEMINI_POLICY_MODEL: p('fake-model'),
    ALERT_EMAIL_FROM: p('Affects You <test@example.com>'),
    APP_PUBLIC_URL: p('https://example.test'),
    OTA_COLLECTION_ID: p('contrib'),
    OTA_API_BASE_URL: p('https://ota.invalid'),
  };
});

// Policy text lives in Storage; keep it in memory for the test.
jest.mock('../lib/firestore', () => {
  const actual = jest.requireActual('../lib/firestore');
  const files = new Map<string, string>();
  return {
    ...actual,
    storage: {
      bucket: () => ({
        file: (path: string) => ({
          save: async (text: string) => {
            files.set(path, String(text));
          },
          download: async () => {
            if (!files.has(path)) {
              const err = new Error(`No such object: ${path}`) as Error & { code?: number };
              err.code = 404;
              throw err;
            }
            return [Buffer.from(files.get(path)!, 'utf8')];
          },
        }),
      }),
    },
  };
});

// Pub/Sub transport is not under test; the job ledger's idempotency is.
jest.mock('@google-cloud/pubsub', () => ({
  PubSub: class {
    topic() {
      return { publishMessage: async () => 'msg' };
    }
  },
}));

const providerMock = {
  name: 'ota',
  getLatestVersion: jest.fn(),
  getPolicySourceUrl: jest.fn(async () => 'https://example.test/terms'),
};
jest.mock('../providers', () => ({ getProvider: () => providerMock }));

type ChannelState = 'sent' | 'failed' | 'skipped';
interface PushArgs {
  uid: string;
  tokens: string[];
  title: string;
  body: string;
  changeId: string;
}
const sendPushMock = jest.fn(async (_args: PushArgs): Promise<ChannelState> => 'sent');
const sendEmailMock = jest.fn(
  async (_args: Record<string, unknown>): Promise<ChannelState> => 'sent',
);
jest.mock('../notify/push', () => ({ sendPush: (a: PushArgs) => sendPushMock(a) }));
jest.mock('../notify/email', () => ({
  sendChangeEmail: (a: Record<string, unknown>) => sendEmailMock(a),
}));

/* -------------------------------- imports -------------------------------- */

import { setGenerateImplForTests } from '../lib/gemini';
import { COL, db, now } from '../lib/firestore';
import { processTrackedPolicy } from '../policy/worker';
import { processPolicyNotify } from '../notify/worker';
import { POLICY_FAILING_THRESHOLD } from '../config';

/* ------------------------------- utilities ------------------------------- */

const SERVICE_ID = 'testco';
const POLICY_ID = 'terms';

/** Two watchers, one bystander who watches a different service. */
const WATCHER_A = 'user-a';
const WATCHER_B = 'user-b';
const BYSTANDER = 'user-c';

const BASE_TEXT = [
  '# Terms of Service',
  '',
  'You may use the service for personal purposes.',
  'We retain your data for 12 months after account closure.',
  'Disputes are resolved in the courts of Delaware.',
].join('\n');

let versionCounter = 0;
function version(content: string, opts: { versionId?: string } = {}) {
  versionCounter += 1;
  return {
    versionId: opts.versionId ?? `v${versionCounter}`,
    fetchedAt: now(),
    content,
    isFirstRecord: false,
    providerUrl: 'https://ota.example/version',
  };
}

async function wipe(): Promise<void> {
  const host = process.env.FIRESTORE_EMULATOR_HOST!;
  const project = process.env.GCLOUD_PROJECT!;
  const res = await fetch(
    `http://${host}/emulator/v1/projects/${project}/databases/(default)/documents`,
    { method: 'DELETE' },
  );
  if (!res.ok) throw new Error(`emulator wipe failed: ${res.status}`);
}

async function seedWorld(): Promise<void> {
  const t = now();
  await db.collection(COL.services).doc(SERVICE_ID).set({
    id: SERVICE_ID,
    name: 'TestCo',
    category: 'other',
    brandColor: '#123456',
    domains: ['testco.example'],
    aliases: [],
    provider: 'ota',
    providerServiceId: 'TestCo',
    policies: ['Terms of Service'],
    status: 'active',
    createdAt: t,
    updatedAt: t,
  });
  await db.collection(COL.policies(SERVICE_ID)).doc(POLICY_ID).set({
    id: POLICY_ID,
    serviceId: SERVICE_ID,
    kind: 'Terms of Service',
    nextCheckAt: 0,
    failureCount: 0,
    status: 'active',
    createdAt: t,
    updatedAt: t,
  });

  for (const [uid, prefs] of [
    [WATCHER_A, { push: true, email: true }],
    [WATCHER_B, { push: true, email: true }],
    [BYSTANDER, { push: true, email: true }],
  ] as const) {
    await db
      .collection(COL.users)
      .doc(uid)
      .set({
        uid,
        email: `${uid}@example.test`,
        notifications: prefs,
        pushTokens: [`ExponentPushToken[${uid}]`],
        onboardingComplete: true,
        createdAt: t,
        updatedAt: t,
      });
  }
  // A and B watch TestCo; the bystander watches something else entirely.
  for (const uid of [WATCHER_A, WATCHER_B]) {
    await db
      .collection(COL.watches(uid))
      .doc(SERVICE_ID)
      .set({ userId: uid, serviceId: SERVICE_ID, serviceName: 'TestCo', addedAt: t });
  }
  await db
    .collection(COL.watches(BYSTANDER))
    .doc('otherco')
    .set({ userId: BYSTANDER, serviceId: 'otherco', serviceName: 'OtherCo', addedAt: t });
}

const policyDoc = () => db.collection(COL.policies(SERVICE_ID)).doc(POLICY_ID).get();
const changes = async () => (await db.collection(COL.policyChanges).get()).docs.map((d) => d.data());
const deliveries = async (uid: string) =>
  (await db.collection(COL.deliveries(uid)).get()).docs.map((d) => d.data());

/** Publish-worthy model verdict. */
function meaningfulAnalysis(whatChanged: string) {
  return JSON.stringify({
    meaningful: true,
    whatChanged,
    whyItMatters: 'It changes how long your data is kept after you leave.',
    excerpts: [{ before: 'retain your data for 12 months', after: 'retain your data for 5 years' }],
    confidence: 0.92,
  });
}

/** Real text change the model judges unimportant. */
function notMeaningfulAnalysis(whatChanged: string) {
  return JSON.stringify({
    meaningful: false,
    whatChanged,
    whyItMatters: '',
    excerpts: [],
    confidence: 0.88,
  });
}

/** Notify every watcher of the single existing published change. */
async function notifyLatest(): Promise<string> {
  const published = (await db.collection(COL.policyChanges).where('status', '==', 'published').get())
    .docs;
  const changeId = published[published.length - 1]!.id;
  await processPolicyNotify(changeId);
  return changeId;
}

/* ================================= tests ================================= */

beforeEach(async () => {
  await wipe();
  await seedWorld();
  versionCounter = 0;
  providerMock.getLatestVersion.mockReset();
  providerMock.getPolicySourceUrl.mockResolvedValue('https://example.test/terms');
  sendPushMock.mockClear();
  sendEmailMock.mockClear();
  sendPushMock.mockResolvedValue('sent');
  sendEmailMock.mockResolvedValue('sent');
  setGenerateImplForTests(async () => meaningfulAnalysis('Data retention extended to 5 years.'));
});

describe('detection ladder', () => {
  it('first observation records a baseline and never notifies', async () => {
    providerMock.getLatestVersion.mockResolvedValue(version(BASE_TEXT));
    await processTrackedPolicy(SERVICE_ID, POLICY_ID);

    expect(await changes()).toHaveLength(0);
    const policy = (await policyDoc()).data()!;
    expect(policy.lastVersionId).toBe('v1');
    expect(policy.failureCount).toBe(0);
  });

  it('an unchanged provider version does no work at all', async () => {
    const v = version(BASE_TEXT);
    providerMock.getLatestVersion.mockResolvedValue(v);
    await processTrackedPolicy(SERVICE_ID, POLICY_ID); // baseline
    let geminiCalls = 0;
    setGenerateImplForTests(async () => {
      geminiCalls += 1;
      return meaningfulAnalysis('should not happen');
    });

    await processTrackedPolicy(SERVICE_ID, POLICY_ID); // same versionId

    expect(geminiCalls).toBe(0);
    expect(await changes()).toHaveLength(0);
  });

  it('a whitespace-only rewrite is suppressed deterministically, before any AI call', async () => {
    providerMock.getLatestVersion.mockResolvedValue(version(BASE_TEXT));
    await processTrackedPolicy(SERVICE_ID, POLICY_ID);

    let geminiCalls = 0;
    setGenerateImplForTests(async () => {
      geminiCalls += 1;
      return meaningfulAnalysis('should not happen');
    });
    // Same words, different formatting — exactly what a provider re-extraction
    // looks like, and the single most common false positive.
    providerMock.getLatestVersion.mockResolvedValue(
      version(BASE_TEXT.replace(/\n/g, '\n\n') + '   '),
    );
    await processTrackedPolicy(SERVICE_ID, POLICY_ID);

    expect(geminiCalls).toBe(0);
    expect(await changes()).toHaveLength(0);
    expect((await policyDoc()).data()!.lastVersionId).toBe('v2'); // cursor still advanced
  });

  it('a real change the model calls not-meaningful is stored but never published', async () => {
    providerMock.getLatestVersion.mockResolvedValue(version(BASE_TEXT));
    await processTrackedPolicy(SERVICE_ID, POLICY_ID);

    setGenerateImplForTests(async () => notMeaningfulAnalysis('Reworded the introduction.'));
    providerMock.getLatestVersion.mockResolvedValue(
      version(BASE_TEXT.replace('personal purposes', 'personal, non-commercial purposes')),
    );
    await processTrackedPolicy(SERVICE_ID, POLICY_ID);

    const all = await changes();
    expect(all).toHaveLength(1);
    expect(all[0]!.status).toBe('suppressed');
    // Nothing was queued, so nothing can be delivered.
    expect(await deliveries(WATCHER_A)).toHaveLength(0);
  });

  it('a meaningful change is published with evidence', async () => {
    providerMock.getLatestVersion.mockResolvedValue(version(BASE_TEXT));
    await processTrackedPolicy(SERVICE_ID, POLICY_ID);
    providerMock.getLatestVersion.mockResolvedValue(
      version(BASE_TEXT.replace('12 months', '5 years')),
    );
    await processTrackedPolicy(SERVICE_ID, POLICY_ID);

    const all = await changes();
    expect(all).toHaveLength(1);
    expect(all[0]!.status).toBe('published');
    expect(all[0]!.serviceName).toBe('TestCo');
    expect(all[0]!.whatChanged).toContain('5 years');
    expect(all[0]!.excerpts.length).toBeGreaterThan(0);
    expect(all[0]!.sourceUrl).toBe('https://example.test/terms');
  });
});

describe('operational failures never masquerade as changes', () => {
  it('a provider outage backs off and produces no change', async () => {
    providerMock.getLatestVersion.mockResolvedValue(version(BASE_TEXT));
    await processTrackedPolicy(SERVICE_ID, POLICY_ID);

    providerMock.getLatestVersion.mockRejectedValue(new Error('503 upstream unavailable'));
    await processTrackedPolicy(SERVICE_ID, POLICY_ID);

    const policy = (await policyDoc()).data()!;
    expect(policy.failureCount).toBe(1);
    expect(policy.nextCheckAt).toBeGreaterThan(now());
    expect(await changes()).toHaveLength(0);
  });

  it('repeated outages flip the policy to failing, still with no change', async () => {
    providerMock.getLatestVersion.mockRejectedValue(new Error('timeout'));
    for (let i = 0; i < POLICY_FAILING_THRESHOLD; i++) {
      await processTrackedPolicy(SERVICE_ID, POLICY_ID);
    }
    const policy = (await policyDoc()).data()!;
    expect(policy.failureCount).toBe(POLICY_FAILING_THRESHOLD);
    expect(policy.status).toBe('failing');
    expect(await changes()).toHaveLength(0);
  });

  it('recovery after an outage returns the policy to active', async () => {
    providerMock.getLatestVersion.mockRejectedValue(new Error('timeout'));
    for (let i = 0; i < POLICY_FAILING_THRESHOLD; i++) {
      await processTrackedPolicy(SERVICE_ID, POLICY_ID);
    }
    providerMock.getLatestVersion.mockResolvedValue(version(BASE_TEXT));
    await processTrackedPolicy(SERVICE_ID, POLICY_ID);

    const policy = (await policyDoc()).data()!;
    expect(policy.status).toBe('active');
    expect(policy.failureCount).toBe(0);
  });

  it('a model failure yields an unclassified change and does NOT advance the cursor', async () => {
    providerMock.getLatestVersion.mockResolvedValue(version(BASE_TEXT));
    await processTrackedPolicy(SERVICE_ID, POLICY_ID);
    const baselineVersion = (await policyDoc()).data()!.lastVersionId;

    setGenerateImplForTests(async () => 'not json at all {{{');
    providerMock.getLatestVersion.mockResolvedValue(
      version(BASE_TEXT.replace('12 months', '5 years'), { versionId: 'v-broken' }),
    );
    await processTrackedPolicy(SERVICE_ID, POLICY_ID);

    const all = await changes();
    expect(all).toHaveLength(1);
    expect(all[0]!.status).toBe('unclassified');
    // Cursor unmoved, so the next cycle retries this exact transition.
    expect((await policyDoc()).data()!.lastVersionId).toBe(baselineVersion);
    expect(await deliveries(WATCHER_A)).toHaveLength(0);
  });

  it('a later successful analysis upgrades the unclassified change in place', async () => {
    providerMock.getLatestVersion.mockResolvedValue(version(BASE_TEXT));
    await processTrackedPolicy(SERVICE_ID, POLICY_ID);

    const changed = version(BASE_TEXT.replace('12 months', '5 years'), { versionId: 'v-retry' });
    setGenerateImplForTests(async () => 'garbage');
    providerMock.getLatestVersion.mockResolvedValue(changed);
    await processTrackedPolicy(SERVICE_ID, POLICY_ID);

    setGenerateImplForTests(async () => meaningfulAnalysis('Data retention extended to 5 years.'));
    providerMock.getLatestVersion.mockResolvedValue(changed); // same transition retried
    await processTrackedPolicy(SERVICE_ID, POLICY_ID);

    const all = await changes();
    expect(all).toHaveLength(1); // upgraded, not duplicated
    expect(all[0]!.status).toBe('published');
    expect(all[0]!.whatChanged).toContain('5 years');
  });
});

describe('fan-out reaches exactly the right people', () => {
  async function publishOneChange() {
    providerMock.getLatestVersion.mockResolvedValue(version(BASE_TEXT));
    await processTrackedPolicy(SERVICE_ID, POLICY_ID);
    providerMock.getLatestVersion.mockResolvedValue(
      version(BASE_TEXT.replace('12 months', '5 years')),
    );
    await processTrackedPolicy(SERVICE_ID, POLICY_ID);
  }

  it('notifies watchers and nobody else', async () => {
    await publishOneChange();
    await notifyLatest();

    expect(await deliveries(WATCHER_A)).toHaveLength(1);
    expect(await deliveries(WATCHER_B)).toHaveLength(1);
    expect(await deliveries(BYSTANDER)).toHaveLength(0);
    expect(sendPushMock).toHaveBeenCalledTimes(2);
    expect(sendEmailMock).toHaveBeenCalledTimes(2);
  });

  it('the notification says which service and what changed', async () => {
    await publishOneChange();
    await notifyLatest();

    const pushArgs = sendPushMock.mock.calls[0]![0];
    expect(pushArgs.title).toBe('TestCo changed its Terms of Service');
    expect(pushArgs.body).toContain('5 years');
  });

  it('re-running fan-out never double-notifies', async () => {
    await publishOneChange();
    const changeId = await notifyLatest();
    sendPushMock.mockClear();
    sendEmailMock.mockClear();

    await processPolicyNotify(changeId); // duplicate delivery

    expect(sendPushMock).not.toHaveBeenCalled();
    expect(sendEmailMock).not.toHaveBeenCalled();
    expect(await deliveries(WATCHER_A)).toHaveLength(1);
  });

  it('honors per-user notification preferences', async () => {
    await db
      .collection(COL.users)
      .doc(WATCHER_B)
      .set({ notifications: { push: false, email: false } }, { merge: true });
    await publishOneChange();
    await notifyLatest();

    expect(sendPushMock).toHaveBeenCalledTimes(1); // A only
    expect(sendEmailMock).toHaveBeenCalledTimes(1);
    const b = await deliveries(WATCHER_B);
    expect(b).toHaveLength(1); // still recorded in-app
    expect(b[0]!.channels).toEqual({ push: 'skipped', email: 'skipped' });
  });

  it('a suppressed change is never fanned out', async () => {
    providerMock.getLatestVersion.mockResolvedValue(version(BASE_TEXT));
    await processTrackedPolicy(SERVICE_ID, POLICY_ID);
    setGenerateImplForTests(async () => notMeaningfulAnalysis('Typo fix.'));
    providerMock.getLatestVersion.mockResolvedValue(
      version(BASE_TEXT.replace('Delaware', 'Delaware, USA')),
    );
    await processTrackedPolicy(SERVICE_ID, POLICY_ID);

    const [only] = await changes();
    await processPolicyNotify(only!.id as string);

    expect(sendPushMock).not.toHaveBeenCalled();
    expect(await deliveries(WATCHER_A)).toHaveLength(0);
  });

  it('when every channel fails the user is left retryable, not silently dropped', async () => {
    sendPushMock.mockResolvedValue('failed');
    sendEmailMock.mockResolvedValue('failed');
    await publishOneChange();
    const published = (
      await db.collection(COL.policyChanges).where('status', '==', 'published').get()
    ).docs;
    const changeId = published[0]!.id;

    await expect(processPolicyNotify(changeId)).rejects.toThrow(/incomplete/i);
    // No delivery doc means the ledger retry will try this user again.
    expect(await deliveries(WATCHER_A)).toHaveLength(0);

    sendPushMock.mockResolvedValue('sent');
    sendEmailMock.mockResolvedValue('sent');
    await processPolicyNotify(changeId);
    expect(await deliveries(WATCHER_A)).toHaveLength(1);
  });
});

describe('scale: one check serves every watcher', () => {
  it('300 watchers cost exactly one provider fetch and one AI call', async () => {
    const t = now();
    const batch = db.batch();
    for (let i = 0; i < 300; i++) {
      const uid = `bulk-${i}`;
      batch.set(db.collection(COL.users).doc(uid), {
        uid,
        email: `${uid}@example.test`,
        notifications: { push: false, email: false },
        pushTokens: [],
        onboardingComplete: true,
        createdAt: t,
        updatedAt: t,
      });
      batch.set(db.collection(COL.watches(uid)).doc(SERVICE_ID), {
        userId: uid,
        serviceId: SERVICE_ID,
        serviceName: 'TestCo',
        addedAt: t,
      });
    }
    await batch.commit();

    let geminiCalls = 0;
    setGenerateImplForTests(async () => {
      geminiCalls += 1;
      return meaningfulAnalysis('Data retention extended to 5 years.');
    });

    providerMock.getLatestVersion.mockResolvedValue(version(BASE_TEXT));
    await processTrackedPolicy(SERVICE_ID, POLICY_ID);
    providerMock.getLatestVersion.mockResolvedValue(
      version(BASE_TEXT.replace('12 months', '5 years')),
    );
    await processTrackedPolicy(SERVICE_ID, POLICY_ID);
    await notifyLatest();

    // Two provider calls = the two checks; NOT 302.
    expect(providerMock.getLatestVersion).toHaveBeenCalledTimes(2);
    expect(geminiCalls).toBe(1);
    expect(await deliveries('bulk-0')).toHaveLength(1);
    expect(await deliveries('bulk-299')).toHaveLength(1);
  });
});
