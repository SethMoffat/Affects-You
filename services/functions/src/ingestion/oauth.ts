import { HttpsError, onCall, onRequest } from 'firebase-functions/v2/https';
import {
  APP_PUBLIC_URL,
  GMAIL_OAUTH_REDIRECT_URI,
  GOOGLE_OAUTH_CLIENT_ID,
  GOOGLE_OAUTH_CLIENT_SECRET,
  REGION,
  TOKEN_ENCRYPTION_KEY,
} from '../config';
import { audit } from '../lib/audit';
import { encryptSecret, signState, verifyState } from '../lib/crypto';
import { COL, db, now } from '../lib/firestore';
import { enqueueJob, TOPICS } from '../lib/jobs';
import { log } from '../lib/logger';
import { GMAIL_SCOPE, makeOAuthClient, markGmailDisconnected } from './gmail-client';

const STATE_TTL_MS = 10 * 60 * 1000;

/** Validate the post-connect return target to prevent open redirects. */
function safeReturnUrl(candidate: string | undefined, appUrl: string): string {
  const fallback = `${appUrl.replace(/\/$/, '')}/onboarding/scanning`;
  if (!candidate) return fallback;
  if (candidate.startsWith('affectsyou://')) return candidate;
  try {
    const url = new URL(candidate);
    const app = new URL(appUrl);
    if (url.origin === app.origin) return candidate;
  } catch {
    /* fall through */
  }
  return fallback;
}

/**
 * Step 1: the app asks for a consent URL. State carries the uid + return
 * target, HMAC-signed so the callback can trust it.
 */
export const gmailAuthUrl = onCall(
  { region: REGION, secrets: [GOOGLE_OAUTH_CLIENT_SECRET, TOKEN_ENCRYPTION_KEY] },
  async (request) => {
    const auth = request.auth;
    if (!auth) throw new HttpsError('unauthenticated', 'Sign in first.');

    const clientId = GOOGLE_OAUTH_CLIENT_ID.value();
    const redirectUri = GMAIL_OAUTH_REDIRECT_URI.value();
    if (!clientId || !redirectUri) {
      throw new HttpsError(
        'failed-precondition',
        'Gmail OAuth is not configured (GOOGLE_OAUTH_CLIENT_ID / GMAIL_OAUTH_REDIRECT_URI).',
      );
    }

    const returnUrl =
      typeof request.data?.returnUrl === 'string' ? request.data.returnUrl : undefined;
    const state = signState(
      JSON.stringify({ uid: auth.uid, returnUrl }),
      TOKEN_ENCRYPTION_KEY.value(),
      now() + STATE_TTL_MS,
    );

    // Session binding: the callback only accepts a state this user's session
    // actually requested (prevents connect-CSRF, where an attacker completes
    // the flow with a state minted for a different session).
    const { sha256 } = await import('../lib/ids');
    await db
      .collection(COL.users)
      .doc(auth.uid)
      .set({ gmail: { pendingConnect: sha256(state) }, updatedAt: now() }, { merge: true });

    const client = makeOAuthClient({
      clientId,
      clientSecret: GOOGLE_OAUTH_CLIENT_SECRET.value(),
      redirectUri,
    });

    const url = client.generateAuthUrl({
      access_type: 'offline',
      prompt: 'consent',
      scope: [GMAIL_SCOPE],
      state,
      // Hint the picker with the account they signed in with.
      login_hint: auth.token.email,
    });

    return { url };
  },
);

/**
 * Step 2: Google redirects here with ?code&state. Exchange, encrypt, store,
 * kick off the initial scan, bounce back into the app.
 */
export const gmailOAuthCallback = onRequest(
  { region: REGION, secrets: [GOOGLE_OAUTH_CLIENT_SECRET, TOKEN_ENCRYPTION_KEY] },
  async (req, res) => {
    const appUrl = APP_PUBLIC_URL.value();
    const code = typeof req.query.code === 'string' ? req.query.code : undefined;
    const stateRaw = typeof req.query.state === 'string' ? req.query.state : undefined;
    const oauthError = typeof req.query.error === 'string' ? req.query.error : undefined;

    const verified = stateRaw
      ? verifyState(stateRaw, TOKEN_ENCRYPTION_KEY.value(), now())
      : undefined;
    if (!verified) {
      res
        .status(400)
        .send('This connection link is invalid or expired. Please try again from the app.');
      return;
    }
    const { uid, returnUrl } = JSON.parse(verified.payload) as {
      uid: string;
      returnUrl?: string;
    };
    const target = safeReturnUrl(returnUrl, appUrl);

    // Session binding: this exact state must be the one the user's session
    // requested via gmailAuthUrl (and it is single-use).
    const { sha256 } = await import('../lib/ids');
    const userSnap = await db.collection(COL.users).doc(uid).get();
    const pending = (userSnap.data()?.gmail as { pendingConnect?: string } | undefined)
      ?.pendingConnect;
    if (!userSnap.exists || !pending || pending !== sha256(stateRaw!)) {
      res
        .status(400)
        .send('This connection link is invalid or expired. Please try again from the app.');
      return;
    }

    if (oauthError || !code) {
      // User declined consent — return to the app without side effects.
      await db
        .collection(COL.users)
        .doc(uid)
        .set({ gmail: { pendingConnect: '' }, updatedAt: now() }, { merge: true });
      res.redirect(`${target}${target.includes('?') ? '&' : '?'}gmail=declined`);
      return;
    }

    try {
      const client = makeOAuthClient({
        clientId: GOOGLE_OAUTH_CLIENT_ID.value(),
        clientSecret: GOOGLE_OAUTH_CLIENT_SECRET.value(),
        redirectUri: GMAIL_OAUTH_REDIRECT_URI.value(),
      });
      const { tokens } = await client.getToken(code);

      if (!tokens.refresh_token) {
        throw new Error('Google did not return a refresh token.');
      }
      const grantedScopes = tokens.scope?.split(' ') ?? [];
      if (!grantedScopes.includes(GMAIL_SCOPE)) {
        throw new Error('Gmail read-only scope was not granted.');
      }

      await db
        .collection(COL.gmailTokens)
        .doc(uid)
        .set({
          refreshToken: encryptSecret(tokens.refresh_token, TOKEN_ENCRYPTION_KEY.value()),
          scope: GMAIL_SCOPE,
          updatedAt: now(),
        });

      await db
        .collection(COL.users)
        .doc(uid)
        .set(
          {
            gmail: {
              connected: true,
              scanStatus: 'scanning',
              scanStartedAt: now(),
              pendingConnect: '',
            },
            updatedAt: now(),
          },
          { merge: true },
        );

      await audit('gmail.connected', { userId: uid });
      await enqueueJob(TOPICS.gmailScan, { uid, mode: 'initial' }, [uid, 'initial', String(now())]);

      res.redirect(`${target}${target.includes('?') ? '&' : '?'}gmail=connected`);
    } catch (err) {
      log.error('gmail oauth exchange failed', { uid, err: String(err) });
      res.redirect(`${target}${target.includes('?') ? '&' : '?'}gmail=error`);
    }
  },
);

/** Disconnect Gmail: revoke the grant, delete tokens, update state. */
export const disconnectGmail = onCall(
  { region: REGION, secrets: [GOOGLE_OAUTH_CLIENT_SECRET, TOKEN_ENCRYPTION_KEY] },
  async (request) => {
    const auth = request.auth;
    if (!auth) throw new HttpsError('unauthenticated', 'Sign in first.');

    const tokenSnap = await db.collection(COL.gmailTokens).doc(auth.uid).get();
    if (tokenSnap.exists) {
      const encrypted = tokenSnap.data()?.refreshToken as string | undefined;
      if (encrypted) {
        try {
          const { decryptSecret } = await import('../lib/crypto');
          const client = makeOAuthClient({
            clientId: GOOGLE_OAUTH_CLIENT_ID.value(),
            clientSecret: GOOGLE_OAUTH_CLIENT_SECRET.value(),
            redirectUri: GMAIL_OAUTH_REDIRECT_URI.value(),
          });
          await client.revokeToken(decryptSecret(encrypted, TOKEN_ENCRYPTION_KEY.value()));
        } catch (err) {
          // Revocation failing (already revoked, network) must not block cleanup.
          log.warn('token revocation failed during disconnect', {
            uid: auth.uid,
            err: String(err),
          });
        }
      }
    }

    await markGmailDisconnected(auth.uid);
    await audit('gmail.disconnected', { userId: auth.uid });
    return { disconnected: true };
  },
);
