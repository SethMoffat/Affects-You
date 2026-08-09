/**
 * Firestore security-rules tests — user data isolation and pipeline-only writes.
 * Run with the emulator:
 *   firebase emulators:exec --only firestore "npm --prefix services/functions run test:rules"
 */
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { readFileSync } from 'fs';
import { resolve } from 'path';

let env: RulesTestEnvironment;

const ALICE = 'alice-uid';
const BOB = 'bob-uid';

function aliceDb() {
  return env.authenticatedContext(ALICE, { email: 'alice@example.com' }).firestore();
}
function bobDb() {
  return env.authenticatedContext(BOB, { email: 'bob@example.com' }).firestore();
}
function adminDb() {
  return env.authenticatedContext('admin-uid', { admin: true }).firestore();
}
function anonDb() {
  return env.unauthenticatedContext().firestore();
}

const baseUser = (uid: string) => ({
  uid,
  email: `${uid}@example.com`,
  notifications: { push: true, email: true, minSeverity: 'material' },
  gmail: { connected: false, scanStatus: 'never' },
  pushTokens: [],
  onboardingComplete: false,
  createdAt: 1,
  updatedAt: 1,
});

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'affects-you-rules-test',
    firestore: {
      rules: readFileSync(resolve(__dirname, '../../../../firestore.rules'), 'utf8'),
    },
  });
});

afterAll(async () => {
  await env.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
});

describe('users', () => {
  it('owner can create and read their own doc', async () => {
    const db = aliceDb();
    await assertSucceeds(db.doc(`users/${ALICE}`).set(baseUser(ALICE)));
    await assertSucceeds(db.doc(`users/${ALICE}`).get());
  });

  it("cannot read or write another user's doc", async () => {
    await aliceDb().doc(`users/${ALICE}`).set(baseUser(ALICE));
    await assertFails(bobDb().doc(`users/${ALICE}`).get());
    await assertFails(bobDb().doc(`users/${ALICE}`).update({ displayName: 'hax' }));
  });

  it('unauthenticated users have no access', async () => {
    await assertFails(anonDb().doc(`users/${ALICE}`).get());
  });

  it('cannot forge gmail.connected on create', async () => {
    const forged = {
      ...baseUser(ALICE),
      gmail: { connected: true, scanStatus: 'never' },
    };
    await assertFails(aliceDb().doc(`users/${ALICE}`).set(forged));
  });

  it('cannot update server-managed gmail state', async () => {
    await aliceDb().doc(`users/${ALICE}`).set(baseUser(ALICE));
    await assertFails(
      aliceDb()
        .doc(`users/${ALICE}`)
        .update({ gmail: { connected: true, scanStatus: 'done' } }),
    );
  });

  it('can update allowed profile fields', async () => {
    await aliceDb().doc(`users/${ALICE}`).set(baseUser(ALICE));
    await assertSucceeds(
      aliceDb().doc(`users/${ALICE}`).update({ displayName: 'Alice', updatedAt: 2 }),
    );
  });

  it('cannot delete their own doc directly', async () => {
    await aliceDb().doc(`users/${ALICE}`).set(baseUser(ALICE));
    await assertFails(aliceDb().doc(`users/${ALICE}`).delete());
  });
});

describe('relationships', () => {
  const rel = {
    id: 'r1',
    userId: ALICE,
    orgName: 'Adobe',
    productName: 'Creative Cloud',
    planName: 'Individual',
    orgKey: 'adobe',
    productKey: 'creative cloud',
    planKey: 'individual',
    currency: 'USD',
    billingPeriod: 'monthly',
    status: 'confirmed',
    confidence: 1,
    source: 'manual',
    evidence: [],
    createdAt: 1,
    updatedAt: 1,
  };

  it('owner can create manual relationships', async () => {
    await assertSucceeds(aliceDb().doc(`users/${ALICE}/relationships/r1`).set(rel));
  });

  it('cannot create relationships claiming gmail provenance', async () => {
    await assertFails(
      aliceDb()
        .doc(`users/${ALICE}/relationships/r2`)
        .set({ ...rel, id: 'r2', source: 'gmail' }),
    );
  });

  it('other users cannot read them', async () => {
    await aliceDb().doc(`users/${ALICE}/relationships/r1`).set(rel);
    await assertFails(bobDb().doc(`users/${ALICE}/relationships/r1`).get());
  });

  it('owner can update and delete', async () => {
    await aliceDb().doc(`users/${ALICE}/relationships/r1`).set(rel);
    await assertSucceeds(
      aliceDb().doc(`users/${ALICE}/relationships/r1`).update({ status: 'paused', updatedAt: 2 }),
    );
    await assertSucceeds(aliceDb().doc(`users/${ALICE}/relationships/r1`).delete());
  });
});

describe('impacts and alerts', () => {
  it('clients can never create impacts', async () => {
    await assertFails(
      aliceDb()
        .doc(`users/${ALICE}/impacts/i1`)
        .set({ userId: ALICE, reason: 'forged', createdAt: 1 }),
    );
  });

  it('owner can submit feedback on an impact but not rewrite it', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx
        .firestore()
        .doc(`users/${ALICE}/impacts/i1`)
        .set({ userId: ALICE, reason: 'real', status: 'active', createdAt: 1, updatedAt: 1 });
    });
    await assertSucceeds(
      aliceDb()
        .doc(`users/${ALICE}/impacts/i1`)
        .update({ status: 'dismissed', feedback: 'not_relevant', feedbackAt: 2, updatedAt: 2 }),
    );
    await assertFails(
      aliceDb().doc(`users/${ALICE}/impacts/i1`).update({ reason: 'rewritten history' }),
    );
  });

  it('clients can never create alerts; owner can mark read', async () => {
    await assertFails(
      aliceDb()
        .doc(`users/${ALICE}/alerts/a1`)
        .set({ userId: ALICE, title: 'forged', createdAt: 1 }),
    );
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc(`users/${ALICE}/alerts/a1`).set({
        userId: ALICE,
        title: 'real',
        read: false,
        status: 'active',
        createdAt: 1,
        updatedAt: 1,
      });
    });
    await assertSucceeds(
      aliceDb().doc(`users/${ALICE}/alerts/a1`).update({ read: true, updatedAt: 2 }),
    );
    await assertFails(
      aliceDb().doc(`users/${ALICE}/alerts/a1`).update({ title: 'changed', updatedAt: 2 }),
    );
    await assertFails(bobDb().doc(`users/${ALICE}/alerts/a1`).get());
  });
});

describe('gmail tokens', () => {
  it('no client can ever touch tokens — not even their own', async () => {
    await assertFails(aliceDb().doc(`gmailTokens/${ALICE}`).get());
    await assertFails(aliceDb().doc(`gmailTokens/${ALICE}`).set({ refreshToken: 'x' }));
    await assertFails(adminDb().doc(`gmailTokens/${ALICE}`).get());
  });
});

describe('registry', () => {
  it('signed-in users can read organizations; only admins write', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc('organizations/org1').set({ name: 'Adobe' });
    });
    await assertSucceeds(aliceDb().doc('organizations/org1').get());
    await assertFails(anonDb().doc('organizations/org1').get());
    await assertFails(aliceDb().doc('organizations/org1').set({ name: 'Evil' }));
    await assertSucceeds(adminDb().doc('organizations/org1').set({ name: 'Adobe', updatedAt: 2 }));
  });

  it('snapshots are admin-read only', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc('sources/s1/snapshots/snap1').set({ contentHash: 'abc' });
    });
    await assertFails(aliceDb().doc('sources/s1/snapshots/snap1').get());
    await assertSucceeds(adminDb().doc('sources/s1/snapshots/snap1').get());
    await assertFails(adminDb().doc('sources/s1/snapshots/snap1').set({ contentHash: 'x' }));
  });
});

describe('change events', () => {
  it('users read, admins manage, users cannot write', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx
        .firestore()
        .doc('changeEvents/e1')
        .set({ summary: 'price up', status: 'confirmed' });
    });
    await assertSucceeds(aliceDb().doc('changeEvents/e1').get());
    await assertFails(aliceDb().doc('changeEvents/e1').update({ summary: 'fake' }));
    await assertSucceeds(
      adminDb().doc('changeEvents/e1').update({ status: 'rejected', updatedAt: 2 }),
    );
  });
});

describe('jobs and audit logs', () => {
  it('are backend-only (admins read, nobody writes from clients)', async () => {
    await assertFails(aliceDb().doc('jobs/j1').get());
    await assertFails(adminDb().doc('jobs/j1').set({ status: 'queued' }));
    await assertFails(aliceDb().doc('auditLogs/l1').get());
    await assertSucceeds(adminDb().collection('auditLogs').limit(1).get());
  });
});
