import { extractEmailText, focusRelevantContent, htmlToText } from '../email-content';

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');

describe('extractEmailText', () => {
  it('prefers text/plain parts', () => {
    const payload = {
      mimeType: 'multipart/alternative',
      parts: [
        { mimeType: 'text/plain', body: { data: b64('plain body') } },
        { mimeType: 'text/html', body: { data: b64('<p>html body</p>') } },
      ],
    };
    expect(extractEmailText(payload)).toBe('plain body');
  });

  it('falls back to stripped html', () => {
    const payload = {
      mimeType: 'text/html',
      body: { data: b64('<html><style>.x{}</style><body><p>Your plan: $9.99</p></body></html>') },
    };
    expect(extractEmailText(payload)).toContain('Your plan: $9.99');
    expect(extractEmailText(payload)).not.toContain('.x{}');
  });

  it('handles nested multiparts', () => {
    const payload = {
      mimeType: 'multipart/mixed',
      parts: [
        {
          mimeType: 'multipart/alternative',
          parts: [{ mimeType: 'text/plain', body: { data: b64('nested') } }],
        },
      ],
    };
    expect(extractEmailText(payload)).toBe('nested');
  });
});

describe('htmlToText', () => {
  it('removes scripts and collapses whitespace', () => {
    const text = htmlToText(
      '<div><script>evil()</script><h1>Receipt</h1>   <p>Total:&nbsp;  $12.00</p></div>',
    );
    expect(text).toContain('Receipt');
    expect(text).toContain('Total: $12.00');
    expect(text).not.toContain('evil');
  });
});

describe('focusRelevantContent', () => {
  it('returns short content unchanged', () => {
    expect(focusRelevantContent('short email')).toBe('short email');
  });

  it('keeps money/subscription lines from long content', () => {
    const filler = Array.from({ length: 300 }, (_, i) => `filler line ${i}`).join('\n');
    const important = 'Your Copilot Pro subscription renews for $10/month.';
    const text = `${filler}\n${important}\n${filler}`;
    const focused = focusRelevantContent(text, 2000);
    expect(focused).toContain(important);
    expect(focused.length).toBeLessThanOrEqual(2000);
  });
});
