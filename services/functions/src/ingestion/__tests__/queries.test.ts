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

describe('free subscriptions pass the funnel (refined delivery)', () => {
  it('welcome subjects pass the metadata filter', () => {
    expect(passesMetadataFilter(meta('no-reply@spotify.com', 'Welcome to Spotify'))).toBe(true);
    expect(passesMetadataFilter(meta('team@duolingo.com', "You've joined Duolingo"))).toBe(true);
  });

  it('clear confirmations pass the body filter without a money amount', () => {
    expect(
      passesBodyFilter(
        'Welcome! Your Spotify subscription is now active. Manage your plan anytime.',
      ),
    ).toBe(true);
    expect(passesBodyFilter('Your membership was activated today. Enjoy!')).toBe(true);
    expect(passesBodyFilter('Thanks for subscribing — your first issue arrives Friday.')).toBe(
      true,
    );
  });

  it('moneyless marketing still fails', () => {
    expect(passesBodyFilter('Join our premium plan today and save!')).toBe(false);
    expect(passesBodyFilter('Upgrade your plan for exclusive features.')).toBe(false);
  });

  it('handles "subscription to X" and "you are now subscribed" phrasings', () => {
    expect(passesBodyFilter('Your subscription to Vogue is now active.')).toBe(true);
    expect(passesBodyFilter('You are now subscribed to Peloton digital membership.')).toBe(true);
  });

  it('cancellation subjects with no billing words pass the metadata filter (QA sim finding)', () => {
    expect(passesMetadataFilter(meta('no-reply@adobe.com', 'Sorry to see you go — Adobe'))).toBe(
      true,
    );
    expect(passesMetadataFilter(meta('no-reply@spotify.com', 'Your Premium has ended'))).toBe(true);
    expect(
      passesMetadataFilter(
        meta('billing@netflix.com', 'Your Netflix subscription has been canceled'),
      ),
    ).toBe(true);
  });

  it('long product names fit the confirmation phrasing gap (QA sim finding)', () => {
    expect(
      passesBodyFilter('Your Netflix Standard with ads subscription is now active. Enjoy!'),
    ).toBe(true);
    expect(
      passesBodyFilter('Your Adobe Creative Cloud Photography plan is now active. Welcome!'),
    ).toBe(true);
  });

  it('newsletters, mailing lists, and loyalty programs never pass without money', () => {
    expect(
      passesBodyFilter('Welcome! Your newsletter subscription is now active. See you weekly!'),
    ).toBe(false);
    expect(
      passesBodyFilter('Thanks for joining our rewards program — your membership was activated.'),
    ).toBe(false);
    expect(passesBodyFilter("You've joined our mailing list. Manage your subscription.")).toBe(
      false,
    );
  });
});
