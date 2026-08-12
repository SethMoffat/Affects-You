import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { UserSchema } from '@affects-you/shared';
import { REGION } from '../config';
import { audit } from '../lib/audit';
import { COL, db, now } from '../lib/firestore';
import { log } from '../lib/logger';

/**
 * Idempotently provision the Firestore user document. The app provisions
 * client-side (features/auth/ensure-user.ts) so it works before functions
 * are deployed; this callable is the backend path for other clients and
 * recovery. Safe to call repeatedly.
 */
export const ensureUser = onCall({ region: REGION }, async (request) => {
  const auth = request.auth;
  if (!auth) throw new HttpsError('unauthenticated', 'Sign in first.');

  const ref = db.collection(COL.users).doc(auth.uid);
  const snap = await ref.get();
  if (snap.exists) {
    return { created: false };
  }

  const t = now();
  const user = UserSchema.parse({
    uid: auth.uid,
    email: auth.token.email ?? 'unknown@example.com',
    displayName: auth.token.name,
    photoUrl: typeof auth.token.picture === 'string' ? auth.token.picture : undefined,
    createdAt: t,
    updatedAt: t,
  });

  await ref.create(user).catch((err: { code?: number }) => {
    // ALREADY_EXISTS (6) means a concurrent call won the race — fine.
    if (err.code !== 6) throw err;
  });

  await audit('user.created', { userId: auth.uid });
  log.info('user provisioned', { uid: auth.uid });
  return { created: true };
});
