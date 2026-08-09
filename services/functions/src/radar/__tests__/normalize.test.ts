import { sha256 } from '../../lib/ids';
import { extractReadableText, normalizeText } from '../normalize';

const PRICING_PAGE = (price: string, extraAttrs = '') => `
<html>
  <head>
    <title>Plans</title>
    <script>analytics.track({ts: ${Date.now()}})</script>
    <style>.plan { color: red; }</style>
  </head>
  <body>
    <nav><a href="/">Home</a><a href="/plans">Plans</a></nav>
    <div id="onetrust-consent-sdk"><p>We use cookies to improve your experience.</p></div>
    <main>
      <h1 ${extraAttrs}>Creative Cloud plans</h1>
      <p>Individual</p>
      <p class="price">US$${price}/mo</p>
      <li>All apps included</li>
    </main>
    <div class="newsletter-signup"><p>Subscribe to our newsletter!</p></div>
    <footer><p>© 2026 Adobe. All rights reserved.</p></footer>
  </body>
</html>`;

describe('extractReadableText', () => {
  it('keeps meaningful content and drops chrome', () => {
    const text = extractReadableText(PRICING_PAGE('59.99'));
    expect(text).toContain('Creative Cloud plans');
    expect(text).toContain('US$59.99/mo');
    expect(text).toContain('All apps included');
    expect(text).not.toContain('cookies');
    expect(text).not.toContain('newsletter');
    expect(text).not.toContain('analytics');
    expect(text).not.toContain('Home');
    expect(text).not.toContain('©');
  });

  it('is hash-stable across cosmetic markup changes', () => {
    const a = extractReadableText(PRICING_PAGE('59.99'));
    const b = extractReadableText(PRICING_PAGE('59.99', 'class="hero-v2" data-test="x"'));
    expect(sha256(a)).toBe(sha256(b));
  });

  it('is hash-stable across script/analytics churn', () => {
    // Date.now() in the script differs between calls — must not matter.
    const a = extractReadableText(PRICING_PAGE('59.99'));
    const b = extractReadableText(PRICING_PAGE('59.99'));
    expect(sha256(a)).toBe(sha256(b));
  });

  it('changes hash when the price actually changes', () => {
    const a = extractReadableText(PRICING_PAGE('59.99'));
    const b = extractReadableText(PRICING_PAGE('69.99'));
    expect(sha256(a)).not.toBe(sha256(b));
  });

  it('respects a content selector scope', () => {
    const html = `<html><body>
      <div id="sidebar"><p>Unrelated promo $1.00</p></div>
      <div id="content"><p>Plan price $10.00</p></div>
    </body></html>`;
    const text = extractReadableText(html, '#content');
    expect(text).toContain('Plan price');
    expect(text).not.toContain('promo');
  });

  it('survives pages without semantic blocks', () => {
    const text = extractReadableText(
      '<html><body><div>Just a div with $5 text</div></body></html>',
    );
    expect(text).toContain('Just a div with $5 text');
  });
});

describe('normalizeText', () => {
  it('collapses whitespace and drops empty/duplicate lines', () => {
    expect(normalizeText('a  b\n\n\na  b\nc')).toBe('a b\nc');
  });
});
