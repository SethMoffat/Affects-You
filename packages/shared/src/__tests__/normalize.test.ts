import {
  buildAliasIndex,
  domainKey,
  keysCompatible,
  normalizeKey,
  resolveAlias,
} from '../normalize';

describe('normalizeKey', () => {
  it('lowercases and strips punctuation', () => {
    expect(normalizeKey('Adobe Inc.')).toBe('adobe');
    expect(normalizeKey('GitHub, LLC')).toBe('github');
  });

  it('drops corporate suffixes but keeps product words', () => {
    expect(normalizeKey('Creative Cloud Individual')).toBe('creative cloud individual');
    expect(normalizeKey('Spotify AB')).toBe('spotify ab');
  });

  it('strips diacritics and symbols', () => {
    expect(normalizeKey('Café Pro+')).toBe('cafe pro');
    expect(normalizeKey('Disney+')).toBe('disney');
  });

  it('collapses whitespace', () => {
    expect(normalizeKey('  YouTube   Premium ')).toBe('youtube premium');
  });

  it('is stable for already-normalized input', () => {
    const once = normalizeKey('Creative Cloud');
    expect(normalizeKey(once)).toBe(once);
  });
});

describe('domainKey', () => {
  it('extracts domain from email address', () => {
    expect(domainKey('no-reply@mail.adobe.com')).toBe('adobe.com');
    expect(domainKey('billing@github.com')).toBe('github.com');
  });

  it('handles bare hostnames', () => {
    expect(domainKey('www.spotify.com')).toBe('spotify.com');
  });

  it('keeps registrable domains under multi-label public suffixes', () => {
    // Regression: 'amazon.co.uk' must never key as 'co.uk' — that key would
    // match every .co.uk sender in the detection index.
    expect(domainKey('amazon.co.uk')).toBe('amazon.co.uk');
    expect(domainKey('order-update@mail.amazon.co.uk')).toBe('amazon.co.uk');
    expect(domainKey('hello@deliveroo.co.uk')).toBe('deliveroo.co.uk');
    expect(domainKey('news@some-random-shop.co.uk')).toBe('some-random-shop.co.uk');
    expect(domainKey('billing@foo.com.au')).toBe('foo.com.au');
  });
});

describe('alias resolution', () => {
  const index = buildAliasIndex([
    { id: 'org_adobe', canonicalName: 'Adobe', keys: ['Adobe', 'Adobe Inc', 'Adobe Systems'] },
    { id: 'org_github', canonicalName: 'GitHub', keys: ['GitHub', 'GitHub, Inc.'] },
  ]);

  it('resolves canonical names and aliases', () => {
    expect(resolveAlias(index, 'adobe systems')?.id).toBe('org_adobe');
    expect(resolveAlias(index, 'Adobe Inc.')?.id).toBe('org_adobe');
    expect(resolveAlias(index, 'GITHUB')?.id).toBe('org_github');
  });

  it('returns undefined for unknown names', () => {
    expect(resolveAlias(index, 'Netflix')).toBeUndefined();
  });

  it('first entry wins on conflicting keys', () => {
    const conflicted = buildAliasIndex([
      { id: 'a', canonicalName: 'A', keys: ['same'] },
      { id: 'b', canonicalName: 'B', keys: ['same'] },
    ]);
    expect(resolveAlias(conflicted, 'same')?.id).toBe('a');
  });
});

describe('keysCompatible', () => {
  it('equal, empty, and word-subset keys are compatible', () => {
    expect(keysCompatible('premium', 'premium')).toBe(true);
    expect(keysCompatible('', 'premium')).toBe(true);
    expect(keysCompatible('premium', 'premium individual')).toBe(true);
    expect(keysCompatible('creative cloud', 'creative cloud all apps')).toBe(true);
  });

  it('distinct keys are not', () => {
    expect(keysCompatible('premium', 'basic')).toBe(false);
    expect(keysCompatible('tier 1', 'tier 12')).toBe(false);
    expect(keysCompatible('duo', 'family')).toBe(false);
  });
});
