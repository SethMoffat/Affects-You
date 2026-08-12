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

// The email must match the auth token's email (see the create rule): the
// contexts above sign in as `alice@example.com` / `bob@example.com`.
const baseUser = (uid: string) => ({
  uid,
  email: `${uid.replace(/-uid$/, '')}@example.com`,
  notifications: { push: true, email: true },
  gmail: { connected: false, scanStatus: 'never', detected: [] },
  pushTokens: [],
  watchedServiceIds: [],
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

async function seedAsAdmin(path: string, data: Record<string, unknown>): Promise<void> {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().doc(path).set(data);
  });
}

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
      gmail: { connected: true, scanStatus: 'done', detected: [] },
    };
    await assertFails(aliceDb().doc(`users/${ALICE}`).set(forged));
  });

  it('cannot forge watchedServiceIds on create', async () => {
    const forged = { ...baseUser(ALICE), watchedServiceIds: ['spotify'] };
    await assertFails(aliceDb().doc(`users/${ALICE}`).set(forged));
  });

  it("cannot register someone else's email address", async () => {
    const forged = { ...baseUser(ALICE), email: 'victim@example.com' };
    await assertFails(aliceDb().doc(`users/${ALICE}`).set(forged));
    // And email is not in the update field mask either.
    await aliceDb().doc(`users/${ALICE}`).set(baseUser(ALICE));
    await assertFails(
      aliceDb().doc(`users/${ALICE}`).update({ email: 'victim@example.com', updatedAt: 2 }),
    );
  });

  it('owner may update prefs but not the watch list or gmail state', async () => {
    await aliceDb().doc(`users/${ALICE}`).set(baseUser(ALICE));
    await assertSucceeds(
      aliceDb()
        .doc(`users/${ALICE}`)
        .update({ notifications: { push: false, email: true }, updatedAt: 2 }),
    );
    await assertFails(
      aliceDb()
        .doc(`users/${ALICE}`)
        .update({ watchedServiceIds: ['spotify'], updatedAt: 2 }),
    );
    await assertFails(
      aliceDb()
        .doc(`users/${ALICE}`)
        .update({ gmail: { connected: true }, updatedAt: 2 }),
    );
  });
});

describe('watches', () => {
  it('owner can read their watches but never write them', async () => {
    await seedAsAdmin(`users/${ALICE}/watches/spotify`, {
      serviceId: 'spotify',
      userId: ALICE,
      serviceName: 'Spotify',
      addedAt: 1,
    });
    await assertSucceeds(aliceDb().doc(`users/${ALICE}/watches/spotify`).get());
    await assertFails(
      aliceDb().doc(`users/${ALICE}/watches/netflix`).set({
        serviceId: 'netflix',
        userId: ALICE,
        serviceName: 'Netflix',
        addedAt: 1,
      }),
    );
    await assertFails(aliceDb().doc(`users/${ALICE}/watches/spotify`).delete());
  });

  it("other users cannot read someone's watches", async () => {
    await seedAsAdmin(`users/${ALICE}/watches/spotify`, {
      serviceId: 'spotify',
      userId: ALICE,
      serviceName: 'Spotify',
      addedAt: 1,
    });
    await assertFails(bobDb().doc(`users/${ALICE}/watches/spotify`).get());
  });
});

describe('deliveries', () => {
  const delivery = {
    changeId: 'pc_1',
    userId: ALICE,
    serviceId: 'spotify',
    channels: { push: 'sent', email: 'skipped' },
    read: false,
    createdAt: 1,
    updatedAt: 1,
  };

  it('owner can read and mark read — nothing else', async () => {
    await seedAsAdmin(`users/${ALICE}/deliveries/pc_1`, delivery);
    await assertSucceeds(aliceDb().doc(`users/${ALICE}/deliveries/pc_1`).get());
    await assertSucceeds(
      aliceDb().doc(`users/${ALICE}/deliveries/pc_1`).update({ read: true, updatedAt: 2 }),
    );
    await assertFails(
      aliceDb()
        .doc(`users/${ALICE}/deliveries/pc_1`)
        .update({ channels: { push: 'sent', email: 'sent' }, updatedAt: 2 }),
    );
    await assertFails(aliceDb().doc(`users/${ALICE}/deliveries/pc_2`).set(delivery));
    await assertFails(aliceDb().doc(`users/${ALICE}/deliveries/pc_1`).delete());
  });
});

describe('services catalog', () => {
  it('signed-in users can read; nobody can write from the client', async () => {
    await seedAsAdmin('services/spotify', { id: 'spotify', name: 'Spotify', status: 'active' });
    await assertSucceeds(aliceDb().doc('services/spotify').get());
    await assertFails(anonDb().doc('services/spotify').get());
    await assertFails(adminDb().doc('services/spotify').set({ name: 'Evil' }, { merge: true }));
  });

  it('tracked-policy cursors are admin-read, never client-writable', async () => {
    await seedAsAdmin('services/spotify/policies/privacy', {
      id: 'privacy',
      serviceId: 'spotify',
      kind: 'Privacy Policy',
      status: 'active',
    });
    await assertFails(aliceDb().doc('services/spotify/policies/privacy').get());
    await assertSucceeds(adminDb().doc('services/spotify/policies/privacy').get());
    await assertFails(
      adminDb().doc('services/spotify/policies/privacy').update({ lastVersionId: 'x' }),
    );
  });
});

describe('policyChanges', () => {
  it('signed-in read only; no client writes ever', async () => {
    await seedAsAdmin('policyChanges/pc_1', {
      id: 'pc_1',
      serviceId: 'spotify',
      status: 'published',
      detectedAt: 1,
    });
    await assertSucceeds(aliceDb().doc('policyChanges/pc_1').get());
    await assertFails(anonDb().doc('policyChanges/pc_1').get());
    await assertFails(aliceDb().doc('policyChanges/pc_1').update({ whatChanged: 'forged' }));
    await assertFails(adminDb().doc('policyChanges/pc_2').set({ id: 'pc_2' }));
  });
});

describe('backend-only collections', () => {
  it('gmailTokens are unreachable by anyone', async () => {
    await seedAsAdmin(`gmailTokens/${ALICE}`, { refreshToken: 'enc' });
    await assertFails(aliceDb().doc(`gmailTokens/${ALICE}`).get());
    await assertFails(adminDb().doc(`gmailTokens/${ALICE}`).get());
  });

  it('jobs and auditLogs are admin-read, never client-writable', async () => {
    await seedAsAdmin('jobs/j1', { id: 'j1', status: 'queued' });
    await seedAsAdmin('auditLogs/a1', { event: 'x' });
    await assertFails(aliceDb().doc('jobs/j1').get());
    await assertSucceeds(adminDb().doc('jobs/j1').get());
    await assertFails(adminDb().doc('jobs/j1').update({ status: 'dead' }));
    await assertFails(aliceDb().doc('auditLogs/a1').get());
    await assertSucceeds(adminDb().doc('auditLogs/a1').get());
    await assertFails(adminDb().doc('auditLogs/a2').set({ event: 'forged' }));
  });
});
