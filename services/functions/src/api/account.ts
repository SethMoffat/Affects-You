import { getAuth } from 'firebase-admin/auth';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import {
  GMAIL_OAUTH_REDIRECT_URI,
  GOOGLE_OAUTH_CLIENT_ID,
  GOOGLE_OAUTH_CLIENT_SECRET,
  REGION,
  TOKEN_ENCRYPTION_KEY,
} from '../config';
import { audit } from '../lib/audit';
import { decryptSecret } from '../lib/crypto';
import { COL, db } from '../lib/firestore';
import { log } from '../lib/logger';
import { makeOAuthClient } from '../ingestion/gmail-client';

/** Delete up to everything under a collection path, 200 docs per batch. */
async function deleteCollection(path: string): Promise<number> {
  let deleted = 0;
  for (;;) {
    const snap = await db.collection(path).limit(200).get();
    if (snap.empty) return deleted;
    const batch = db.batch();
    for (const doc of snap.docs) batch.delete(doc.ref);
    await batch.commit();
    deleted += snap.size;
  }
}

/**
 * Full account deletion: revoke the Google grant (best effort), remove the
 * encrypted token, watches, deliveries, and the user doc, then the Firebase
 * Auth user. Audits counts only — no personal data remains in the trail.
 */
export const deleteAccount = onCall(
  { region: REGION, secrets: [GOOGLE_OAUTH_CLIENT_SECRET, TOKEN_ENCRYPTION_KEY] },
  async (request) => {
    const auth = request.auth;
    if (!auth) throw new HttpsError('unauthenticated', 'Sign in first.');
    const uid = auth.uid;

    const tokenSnap = await db.collection(COL.gmailTokens).doc(uid).get();
    if (tokenSnap.exists) {
      const encrypted = tokenSnap.data()?.refreshToken as string | undefined;
      if (encrypted) {
        try {
          const client = makeOAuthClient({
            clientId: GOOGLE_OAUTH_CLIENT_ID.value(),
            clientSecret: GOOGLE_OAUTH_CLIENT_SECRET.value(),
            redirectUri: GMAIL_OAUTH_REDIRECT_URI.value(),
          });
          await client.revokeToken(decryptSecret(encrypted, TOKEN_ENCRYPTION_KEY.value()));
        } catch (err) {
          log.warn('token revocation failed during account deletion', {
            uid,
            err: String(err),
          });
        }
      }
      await tokenSnap.ref.delete();
    }

    const watches = await deleteCollection(COL.watches(uid));
    const deliveries = await deleteCollection(COL.deliveries(uid));
    await db.collection(COL.users).doc(uid).delete();
    await getAuth().deleteUser(uid);

    await audit('user.deleted', { userId: uid, watches, deliveries });
    log.info('account deleted', { uid, watches, deliveries });
    return { deleted: true };
  },
);
