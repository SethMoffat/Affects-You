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

/** Delete every document in a collection in batches. */
async function deleteCollection(path: string): Promise<number> {
  let deleted = 0;
  for (;;) {
    const snap = await db.collection(path).limit(200).get();
    if (snap.empty) break;
    const batch = db.batch();
    snap.docs.forEach((doc) => batch.delete(doc.ref));
    await batch.commit();
    deleted += snap.size;
  }
  return deleted;
}

async function revokeGmailGrant(uid: string): Promise<void> {
  const tokenSnap = await db.collection(COL.gmailTokens).doc(uid).get();
  const encrypted = tokenSnap.data()?.refreshToken as string | undefined;
  if (!encrypted) return;
  try {
    const client = makeOAuthClient({
      clientId: GOOGLE_OAUTH_CLIENT_ID.value(),
      clientSecret: GOOGLE_OAUTH_CLIENT_SECRET.value(),
      redirectUri: GMAIL_OAUTH_REDIRECT_URI.value(),
    });
    await client.revokeToken(decryptSecret(encrypted, TOKEN_ENCRYPTION_KEY.value()));
  } catch (err) {
    // Best effort — the token doc is deleted regardless.
    log.warn('token revocation failed during account cleanup', { uid, err: String(err) });
  }
}

/**
 * Delete the extracted Gmail data (relationships discovered from email and
 * everything derived from them) while keeping the account. Manual
 * relationships survive.
 */
export const purgeExtractedData = onCall(
  { region: REGION, secrets: [GOOGLE_OAUTH_CLIENT_SECRET, TOKEN_ENCRYPTION_KEY] },
  async (request) => {
    const auth = request.auth;
    if (!auth) throw new HttpsError('unauthenticated', 'Sign in first.');
    const uid = auth.uid;

    const gmailRels = await db
      .collection(COL.relationships(uid))
      .where('source', '==', 'gmail')
      .get();
    const relIds = new Set(gmailRels.docs.map((d) => d.id));

    // Derived impacts/alerts reference relationships — remove those too.
    const impacts = await db.collection(COL.impacts(uid)).get();
    const alerts = await db.collection(COL.alerts(uid)).get();

    const batch = db.batch();
    gmailRels.docs.forEach((d) => batch.delete(d.ref));
    impacts.docs
      .filter((d) => relIds.has(d.data().relationshipId as string))
      .forEach((d) => batch.delete(d.ref));
    alerts.docs
      .filter((d) => relIds.has(d.data().relationshipId as string))
      .forEach((d) => batch.delete(d.ref));
    await batch.commit();

    await audit('admin.action', {
      userId: uid,
      actor: uid,
      action_detail: 'purge_extracted_data',
      relationships: gmailRels.size,
    });
    return { deletedRelationships: gmailRels.size };
  },
);

/**
 * Full account deletion: revoke Gmail, delete all user data, delete the auth
 * user. Irreversible; the client double-confirms before calling.
 */
export const deleteAccount = onCall(
  { region: REGION, secrets: [GOOGLE_OAUTH_CLIENT_SECRET, TOKEN_ENCRYPTION_KEY] },
  async (request) => {
    const auth = request.auth;
    if (!auth) throw new HttpsError('unauthenticated', 'Sign in first.');
    const uid = auth.uid;

    await revokeGmailGrant(uid);
    await db.collection(COL.gmailTokens).doc(uid).delete();

    const relationships = await deleteCollection(COL.relationships(uid));
    const impacts = await deleteCollection(COL.impacts(uid));
    const alerts = await deleteCollection(COL.alerts(uid));
    await db.collection(COL.users).doc(uid).delete();

    await getAuth().deleteUser(uid);

    // Audit with no personal data — the uid is the only reference that remains.
    await audit('user.deleted', { userId: uid, relationships, impacts, alerts });
    log.info('account deleted', { uid });
    return { deleted: true };
  },
);
