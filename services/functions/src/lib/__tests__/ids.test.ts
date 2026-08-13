import { deterministicId, sha256 } from '../ids';

describe('sha256', () => {
  it('produces stable hex hashes', () => {
    expect(sha256('hello')).toBe(sha256('hello'));
    expect(sha256('hello')).toMatch(/^[0-9a-f]{64}$/);
    expect(sha256('hello')).not.toBe(sha256('hello2'));
  });
});

describe('deterministicId', () => {
  it('is stable for the same logical identity', () => {
    expect(deterministicId('user1', 'event1', 'rel1')).toBe(
      deterministicId('user1', 'event1', 'rel1'),
    );
  });

  it('differs when any part differs', () => {
    expect(deterministicId('user1', 'event1')).not.toBe(deterministicId('user1', 'event2'));
  });

  it('does not collide on ambiguous joins', () => {
    expect(deterministicId('ab', 'c')).not.toBe(deterministicId('a', 'bc'));
  });
});
