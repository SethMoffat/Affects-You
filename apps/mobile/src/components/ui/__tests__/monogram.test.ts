import { monogramInitials } from '../monogram';

describe('monogramInitials', () => {
  it('takes the first letters of the first two words', () => {
    expect(monogramInitials('Prime Video')).toBe('PV');
  });

  it('uses a single letter for one-word names', () => {
    expect(monogramInitials('Spotify')).toBe('S');
  });

  it('ignores words beyond the second', () => {
    expect(monogramInitials('The New York Times')).toBe('TN');
  });

  it('uppercases and tolerates messy whitespace', () => {
    expect(monogramInitials('  disney   plus ')).toBe('DP');
  });

  it('never tears an emoji surrogate pair apart', () => {
    expect(monogramInitials('🍿 Flicks')).toBe('🍿F');
  });

  it('falls back to ? for empty or whitespace-only names', () => {
    expect(monogramInitials('')).toBe('?');
    expect(monogramInitials('   ')).toBe('?');
  });
});
