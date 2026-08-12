/**
 * Seed the supported-services catalog into Firestore.
 *
 *   node scripts/seed-catalog.mjs                 # against emulator (FIRESTORE_EMULATOR_HOST set)
 *   GOOGLE_APPLICATION_CREDENTIALS=... node scripts/seed-catalog.mjs --project <id>
 *
 * Idempotent: service docs are merge-written (safe to re-run after editing
 * catalog-data.mjs); tracked-policy docs are created only when absent so the
 * poller's version cursors survive reseeding. Policies removed from an
 * entry's list are paused, never deleted (history stays intact).
 */
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { CATALOG } from './catalog-data.mjs';

const POLICY_SLUGS = { 'Terms of Service': 'terms', 'Privacy Policy': 'privacy' };

const projectArg = process.argv.indexOf('--project');
const projectId =
  projectArg > -1 ? process.argv[projectArg + 1] : (process.env.GCLOUD_PROJECT ?? undefined);

initializeApp({
  ...(process.env.GOOGLE_APPLICATION_CREDENTIALS ? { credential: applicationDefault() } : {}),
  ...(projectId ? { projectId } : {}),
});
const db = getFirestore();

const now = Date.now();
let services = 0;
let policiesCreated = 0;
let policiesPaused = 0;

for (const entry of CATALOG) {
  const { id, policies, ...rest } = entry;
  const serviceRef = db.collection('services').doc(id);
  const serviceSnap = await serviceRef.get();
  await serviceRef.set(
    {
      id,
      ...rest,
      policies,
      provider: 'ota',
      // New services start active; re-runs must not un-hide services an
      // operator deliberately hid.
      ...(serviceSnap.exists ? {} : { status: 'active', createdAt: now }),
      updatedAt: now,
    },
    { merge: true },
  );
  services += 1;

  const policyCol = db.collection('services').doc(id).collection('policies');
  const existing = await policyCol.get();
  const wanted = new Set(policies.map((kind) => POLICY_SLUGS[kind]));

  for (const kind of policies) {
    const slug = POLICY_SLUGS[kind];
    const snap = await policyCol.doc(slug).get();
    if (!snap.exists) {
      await policyCol.doc(slug).set({
        id: slug,
        serviceId: id,
        kind,
        nextCheckAt: 0,
        failureCount: 0,
        status: 'active',
        createdAt: now,
        updatedAt: now,
      });
      policiesCreated += 1;
    }
  }

  for (const doc of existing.docs) {
    if (!wanted.has(doc.id) && doc.data().status === 'active') {
      await doc.ref.update({
        status: 'failing',
        lastError: 'removed from catalog',
        updatedAt: now,
      });
      policiesPaused += 1;
    }
  }
}

console.log(
  `Seeded ${services} services (${policiesCreated} tracked policies created, ${policiesPaused} retired).`,
);
