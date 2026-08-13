import { decryptSecret, encryptSecret, signState, verifyState } from '../crypto';

const KEY = Buffer.alloc(32, 7).toString('base64');
const OTHER_KEY = Buffer.alloc(32, 9).toString('base64');

describe('encryptSecret / decryptSecret', () => {
  it('round-trips', () => {
    const token = '1//refresh-token-value';
    expect(decryptSecret(encryptSecret(token, KEY), KEY)).toBe(token);
  });

  it('produces unique ciphertexts (fresh IV per call)', () => {
    expect(encryptSecret('same', KEY)).not.toBe(encryptSecret('same', KEY));
  });

  it('fails with the wrong key', () => {
    const encrypted = encryptSecret('secret', KEY);
    expect(() => decryptSecret(encrypted, OTHER_KEY)).toThrow();
  });

  it('rejects tampered ciphertext', () => {
    // Format is base64url(iv).base64url(ciphertext).base64url(tag) — dot
    // separated, base64URL encoded. Flip one bit of the ciphertext and GCM's
    // auth tag must refuse it.
    const [iv, data, tag] = encryptSecret('secret', KEY).split('.');
    const bytes = Buffer.from(data!, 'base64url');
    bytes[0] = bytes[0]! ^ 0x01;
    const tampered = `${iv}.${bytes.toString('base64url')}.${tag}`;
    expect(() => decryptSecret(tampered, KEY)).toThrow();
  });

  it('rejects a tampered auth tag', () => {
    const [iv, data, tag] = encryptSecret('secret', KEY).split('.');
    const tagBytes = Buffer.from(tag!, 'base64url');
    tagBytes[0] = tagBytes[0]! ^ 0x01;
    expect(() => decryptSecret(`${iv}.${data}.${tagBytes.toString('base64url')}`, KEY)).toThrow();
  });

  it('rejects short keys', () => {
    expect(() => encryptSecret('x', Buffer.alloc(8).toString('base64'))).toThrow(/32 bytes/);
  });
});

describe('signState / verifyState', () => {
  it('round-trips before expiry', () => {
    const state = signState('{"uid":"u1"}', KEY, Date.now() + 60_000);
    expect(verifyState(state, KEY, Date.now())?.payload).toBe('{"uid":"u1"}');
  });

  it('rejects expired states', () => {
    const state = signState('data', KEY, Date.now() - 1);
    expect(verifyState(state, KEY, Date.now())).toBeUndefined();
  });

  it('rejects forged signatures', () => {
    const state = signState('data', KEY, Date.now() + 60_000);
    expect(verifyState(state, OTHER_KEY, Date.now())).toBeUndefined();
    expect(verifyState(state.slice(0, -2) + 'xx', KEY, Date.now())).toBeUndefined();
  });

  it('rejects garbage', () => {
    expect(verifyState('not-a-state', KEY, Date.now())).toBeUndefined();
    expect(verifyState('', KEY, Date.now())).toBeUndefined();
  });
});
