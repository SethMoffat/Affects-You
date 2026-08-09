import { alertEmailHtml } from '../email';

describe('alertEmailHtml', () => {
  const html = alertEmailHtml({
    title: 'Adobe changed your pricing',
    body: 'Creative Cloud Individual · +$10/month · effective 2026-11-12',
    reason: 'You subscribe to Creative Cloud Individual.',
    consequence: 'Your expected cost increases about $10/month ($120/year).',
    appUrl: 'https://app.affectsyou.example',
    alertId: 'alert123',
  });

  it('contains the alert content and deep link', () => {
    expect(html).toContain('Adobe changed your pricing');
    expect(html).toContain('$120/year');
    expect(html).toContain('https://app.affectsyou.example/alert/alert123');
  });

  it('escapes HTML in user-facing values', () => {
    const dirty = alertEmailHtml({
      title: '<script>alert(1)</script>',
      body: 'a & b',
      reason: '<img src=x>',
      consequence: 'safe',
      appUrl: 'https://app.example',
      alertId: 'a1',
    });
    expect(dirty).not.toContain('<script>alert(1)</script>');
    expect(dirty).toContain('&lt;script&gt;');
    expect(dirty).toContain('a &amp; b');
  });
});
