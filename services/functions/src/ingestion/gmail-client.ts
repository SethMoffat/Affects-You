// Deep imports on purpose: the `googleapis` metapackage bundles every Google
// API (~31MB) and loading it at cold start exceeds small memory limits.
// The gmail sub-API + auth library keep the bundle and heap small.
import { OAuth2Client } from 'google-auth-library';
import { gmail as gmailApi, type gmail_v1 } from 'googleapis/build/src/apis/gmail';
import { decryptSecret } from '../lib/crypto';
import { COL, db, FieldValue, now } from '../lib/firestore';
import { log } from '../lib/logger';

export type { gmail_v1 };

/** The ONLY Gmail scope this product ever requests. */
export const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';

export interface OAuthConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  tokenKey: string;
}

export function makeOAuthClient(
  cfg: Pick<OAuthConfig, 'clientId' | 'clientSecret' | 'redirectUri'>,
): OAuth2Client {
  return new OAuth2Client(cfg.clientId, cfg.clientSecret, cfg.redirectUri);
}

/**
 * Build an authenticated Gmail client for a user from their stored
 * (encrypted) refresh token. Returns undefined when no valid grant exists;
 * an invalid_grant (revoked) automatically flips the user to disconnected.
 */
export async function getGmailForUser(
  uid: string,
  cfg: OAuthConfig,
): Promise<gmail_v1.Gmail | undefined> {
  const tokenSnap = await db.collection(COL.gmailTokens).doc(uid).get();
  if (!tokenSnap.exists) return undefined;
  const encrypted = tokenSnap.data()?.refreshToken as string | undefined;
  if (!encrypted) return undefined;

  const auth = makeOAuthClient(cfg);
  auth.setCredentials({ refresh_token: decryptSecret(encrypted, cfg.tokenKey) });

  try {
    await auth.getAccessToken();
  } catch (err) {
    const message = String(err);
    if (message.includes('invalid_grant')) {
      log.warn('gmail grant revoked — marking disconnected', { uid });
      await markGmailDisconnected(uid, 'Access was revoked from your Google account.');
      return undefined;
    }
    throw err;
  }

  return gmailApi({ version: 'v1', auth });
}

export async function markGmailDisconnected(uid: string, reason?: string): Promise<void> {
  await db.collection(COL.gmailTokens).doc(uid).delete();
  await db
    .collection(COL.users)
    .doc(uid)
    .set(
      {
        gmail: {
          connected: false,
          scanStatus: 'never',
          ...(reason ? { scanError: reason } : {}),
          // Detection results derive from the mailbox — clear them with it.
          detected: [],
          emailAddress: FieldValue.delete(),
          pendingConnect: FieldValue.delete(),
        },
        updatedAt: now(),
      },
      { merge: true },
    );
}

/** List message ids for a query, newest first, up to `cap`. */
export async function listMessageIds(
  gmail: gmail_v1.Gmail,
  query: string,
  cap: number,
): Promise<string[]> {
  const ids: string[] = [];
  let pageToken: string | undefined;
  while (ids.length < cap) {
    const res = await gmail.users.messages.list({
      userId: 'me',
      q: query,
      maxResults: Math.min(100, cap - ids.length),
      ...(pageToken ? { pageToken } : {}),
    });
    for (const m of res.data.messages ?? []) {
      if (m.id) ids.push(m.id);
    }
    pageToken = res.data.nextPageToken ?? undefined;
    if (!pageToken || (res.data.messages ?? []).length === 0) break;
  }
  return ids.slice(0, cap);
}

export interface FetchedMeta {
  id: string;
  from: string;
  subject: string;
  internalDate: number;
}

export async function getMessageMeta(
  gmail: gmail_v1.Gmail,
  id: string,
): Promise<FetchedMeta | undefined> {
  try {
    const res = await gmail.users.messages.get({
      userId: 'me',
      id,
      format: 'metadata',
      metadataHeaders: ['From', 'Subject'],
    });
    const headers = res.data.payload?.headers ?? [];
    const header = (name: string) =>
      headers.find((h) => h.name?.toLowerCase() === name.toLowerCase())?.value ?? '';
    return {
      id,
      from: header('From'),
      subject: header('Subject'),
      internalDate: Number(res.data.internalDate ?? 0),
    };
  } catch (err) {
    log.warn('gmail metadata fetch failed', { id, err: String(err) });
    return undefined;
  }
}

export async function getMessageFull(
  gmail: gmail_v1.Gmail,
  id: string,
): Promise<gmail_v1.Schema$Message | undefined> {
  try {
    const res = await gmail.users.messages.get({ userId: 'me', id, format: 'full' });
    return res.data;
  } catch (err) {
    log.warn('gmail full fetch failed', { id, err: String(err) });
    return undefined;
  }
}
