/**
 * Seed the Organization Registry into Firestore.
 *
 * Against the emulator (no credentials needed):
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node scripts/seed-registry.mjs
 *
 * Against production (needs application-default credentials or a service
 * account via GOOGLE_APPLICATION_CREDENTIALS):
 *   node scripts/seed-registry.mjs
 *
 * Idempotent: uses fixed document ids and merge writes. Existing manual edits
 * to non-seeded fields survive.
 */
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

import { REGISTRY } from './registry-data.mjs';

const projectId =
  process.env.GOOGLE_CLOUD_PROJECT ??
  process.env.GCLOUD_PROJECT ??
  readProjectIdFromFirebaserc() ??
  'demo-affects-you';

function readProjectIdFromFirebaserc() {
  try {
    const path = resolve(dirname(fileURLToPath(import.meta.url)), '..', '.firebaserc');
    const rc = JSON.parse(readFileSync(path, 'utf8'));
    return rc.projects?.default;
  } catch {
    return undefined;
  }
}

initializeApp({
  projectId,
  ...(process.env.FIRESTORE_EMULATOR_HOST ? {} : { credential: applicationDefault() }),
});

const db = getFirestore();
const now = Date.now();

let orgs = 0;
let products = 0;
let sources = 0;

for (const org of REGISTRY) {
  await db.doc(`organizations/${org.id}`).set(
    {
      name: org.name,
      aliases: org.aliases,
      domains: org.domains,
      countries: [],
      status: 'active',
      createdAt: now,
      updatedAt: now,
    },
    { merge: true },
  );
  orgs += 1;

  for (const product of org.products) {
    await db.doc(`organizations/${org.id}/products/${product.id}`).set(
      {
        orgId: org.id,
        name: product.name,
        aliases: product.aliases,
        plans: product.plans,
        status: 'active',
        createdAt: now,
        updatedAt: now,
      },
      { merge: true },
    );
    products += 1;
  }

  for (const source of org.sources) {
    await db.doc(`sources/${source.id}`).set(
      {
        orgId: org.id,
        ...(source.productId ? { productId: source.productId } : {}),
        url: source.url,
        kind: source.kind,
        label: source.label,
        status: 'active',
        fetchIntervalHours: source.kind === 'pricing' ? 24 : 72,
        nextFetchAt: 0,
        failureCount: 0,
        createdAt: now,
        updatedAt: now,
      },
      { merge: true },
    );
    sources += 1;
  }
}

console.log(
  `Seeded ${orgs} organizations, ${products} products, ${sources} sources into project "${projectId}"${
    process.env.FIRESTORE_EMULATOR_HOST ? ' (emulator)' : ''
  }.`,
);
