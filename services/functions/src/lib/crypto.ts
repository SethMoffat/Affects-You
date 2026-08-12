import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Secret handling for stored OAuth refresh tokens and signed OAuth state.
 * Keys are 32-byte base64 strings from Secret Manager (TOKEN_ENCRYPTION_KEY).
 * Nothing in this module ever logs plaintext or key material.
 */

function keyBytes(base64Key: string): Buffer {
  const key = Buffer.from(base64Key, 'base64');
  if (key.length !== 32) {
    throw new Error('TOKEN_ENCRYPTION_KEY must be 32 bytes of base64.');
  }
  return key;
}

/** AES-256-GCM. Output format: base64url(iv).base64url(ciphertext).base64url(tag) */
export function encryptSecret(plaintext: string, base64Key: string): string {
  const key = keyBytes(base64Key);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv, ciphertext, tag].map((b) => b.toString('base64url')).join('.');
}

export function decryptSecret(encrypted: string, base64Key: string): string {
  const key = keyBytes(base64Key);
  const [ivB64, dataB64, tagB64] = encrypted.split('.');
  if (!ivB64 || !dataB64 || !tagB64) throw new Error('Malformed encrypted secret.');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}

/**
 * HMAC-signed, expiring state token for OAuth round-trips.
 * Format: base64url(json({p: payload, exp})).base64url(hmac)
 */
export function signState(payload: string, base64Key: string, expiresAtMs: number): string {
  const body = Buffer.from(JSON.stringify({ p: payload, exp: expiresAtMs })).toString('base64url');
  const mac = createHmac('sha256', keyBytes(base64Key)).update(body).digest('base64url');
  return `${body}.${mac}`;
}

/** Returns the payload when the signature is valid and unexpired; else undefined. */
export function verifyState(
  state: string,
  base64Key: string,
  nowMs: number,
): { payload: string } | undefined {
  const [body, mac] = state.split('.');
  if (!body || !mac) return undefined;
  const expected = createHmac('sha256', keyBytes(base64Key)).update(body).digest('base64url');
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return undefined;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as {
      p: string;
      exp: number;
    };
    if (typeof parsed.exp !== 'number' || parsed.exp < nowMs) return undefined;
    return { payload: parsed.p };
  } catch {
    return undefined;
  }
}
