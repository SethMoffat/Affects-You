/**
 * Grant (or revoke) the admin custom claim.
 *
 *   node scripts/grant-admin.mjs <uid>            # grant
 *   node scripts/grant-admin.mjs <uid> --revoke   # revoke
 *
 * Needs admin credentials (GOOGLE_APPLICATION_CREDENTIALS or gcloud ADC),
 * or FIREBASE_AUTH_EMULATOR_HOST for the emulator.
 */
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const uid = process.argv[2];
const revoke = process.argv.includes('--revoke');

if (!uid) {
  console.error('Usage: node scripts/grant-admin.mjs <uid> [--revoke]');
  process.exit(1);
}

function readProjectIdFromFirebaserc() {
  try {
    const path = resolve(dirname(fileURLToPath(import.meta.url)), '..', '.firebaserc');
    const rc = JSON.parse(readFileSync(path, 'utf8'));
    return rc.projects?.default;
  } catch {
    return undefined;
  }
}

const projectId =
  process.env.GOOGLE_CLOUD_PROJECT ?? readProjectIdFromFirebaserc() ?? 'demo-affects-you';

initializeApp({
  projectId,
  ...(process.env.FIREBASE_AUTH_EMULATOR_HOST ? {} : { credential: applicationDefault() }),
});

const auth = getAuth();
const user = await auth.getUser(uid);
await auth.setCustomUserClaims(uid, revoke ? { admin: null } : { admin: true });
console.log(
  `${revoke ? 'Revoked admin from' : 'Granted admin to'} ${user.email ?? uid}. ` +
    'The user must sign out/in (or refresh their token) for it to take effect.',
);
