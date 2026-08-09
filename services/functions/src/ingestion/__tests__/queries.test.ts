import { dedupeMessageIds, passesBodyFilter, passesMetadataFilter } from '../queries';

const meta = (from: string, subject: string) => ({
  id: 'm1',
  from,
  subject,
  internalDate: Date.now(),
});

describe('passesMetadataFilter', () => {
  it('accepts billing emails from company domains', () => {
    expect(passesMetadataFilter(meta('GitHub <billing@github.com>', 'Your GitHub receipt'))).toBe(
      true,
    );
    expect(
      passesMetadataFilter(meta('Adobe <mail@mail.adobe.com>', 'Your subscription renews soon')),
    ).toBe(true);
  });

  it('rejects freemail senders — people are not subscriptions', () => {
    expect(passesMetadataFilter(meta('Bob <bob@gmail.com>', 'invoice for you'))).toBe(false);
    expect(passesMetadataFilter(meta('sue@yahoo.com', 'Your receipt'))).toBe(false);
  });

  it('rejects subjects without billing signals', () => {
    expect(passesMetadataFilter(meta('news@spotify.com', 'New music for you'))).toBe(false);
  });

  it('rejects vetoed subjects even with billing words', () => {
    expect(
      passesMetadataFilter(meta('no-reply@amazon.com', 'Your order has shipped — receipt inside')),
    ).toBe(false);
    expect(
      passesMetadataFilter(meta('alerts@bank.com', 'Security alert: new payment device')),
    ).toBe(false);
  });
});

describe('passesBodyFilter', () => {
  it('requires both money and a subscription signal', () => {
    expect(
      passesBodyFilter('Your GitHub Copilot Pro subscription renews September 18 for $10/month.'),
    ).toBe(true);
    expect(passesBodyFilter('Thanks for the $25 gift card!')).toBe(false);
    expect(passesBodyFilter('Your subscription is active.')).toBe(false);
  });

  it('handles european formats', () => {
    expect(passesBodyFilter('Ihr Abo-Plan wird verlängert: 10,99 EUR billed monthly')).toBe(true);
  });
});

describe('dedupeMessageIds', () => {
  it('merges lists preserving first-seen order', () => {
    expect(
      dedupeMessageIds([
        ['a', 'b'],
        ['b', 'c'],
        ['a', 'd'],
      ]),
    ).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('cancellation emails pass the body filter without money (review finding)', () => {
  it('accepts strong cancellation phrasing with no amount', () => {
    expect(
      passesBodyFilter('Your Netflix subscription has been canceled. We are sorry to see you go.'),
    ).toBe(true);
    expect(passesBodyFilter('Your membership has ended as requested.')).toBe(true);
    expect(passesBodyFilter('Cancellation confirmed for your plan.')).toBe(true);
  });

  it('still rejects ordinary no-money noise', () => {
    expect(passesBodyFilter('Thanks for reading our newsletter about subscriptions!')).toBe(false);
  });
});
