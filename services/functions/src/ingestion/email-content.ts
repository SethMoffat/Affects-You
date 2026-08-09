import { parse } from 'node-html-parser';

/**
 * Email body preparation — pure functions.
 * Goal: give Gemini the *relevant* ~4KB of an email, not the whole MIME tree.
 */

/** Decode a Gmail API base64url body chunk. */
export function decodeBody(data: string): string {
  return Buffer.from(data, 'base64').toString('utf8');
}

interface GmailPart {
  mimeType?: string;
  body?: { data?: string };
  parts?: GmailPart[];
}

/**
 * Walk a Gmail payload tree and pull the best text representation:
 * prefer text/plain, fall back to stripped text/html.
 */
export function extractEmailText(payload: GmailPart): string {
  const plain: string[] = [];
  const html: string[] = [];

  const walk = (part: GmailPart) => {
    if (part.body?.data) {
      if (part.mimeType === 'text/plain') plain.push(decodeBody(part.body.data));
      else if (part.mimeType === 'text/html') html.push(decodeBody(part.body.data));
    }
    part.parts?.forEach(walk);
  };
  walk(payload);

  if (plain.length > 0) return plain.join('\n');
  if (html.length > 0) return html.map(htmlToText).join('\n');
  return '';
}

/** Strip an HTML email to readable text. */
export function htmlToText(html: string): string {
  const root = parse(html, { blockTextElements: { script: false, style: false } });
  root.querySelectorAll('script,style,head').forEach((el) => el.remove());
  return root.textContent
    .replace(/ /g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
}

const RELEVANT_LINE =
  /[$€£¥]|USD|EUR|GBP|subscri|renew|plan|billing|billed|invoice|receipt|membership|payment|price|month|year|trial/i;

/**
 * Trim an email to the lines that matter, capped at maxChars.
 * Keeps a little surrounding context per relevant line so the model sees
 * "Your GitHub Copilot Pro subscription renews..." style sentences intact.
 */
export function focusRelevantContent(text: string, maxChars = 4000): string {
  if (text.length <= maxChars) return text;

  const lines = text.split('\n');
  const keep = new Set<number>();
  lines.forEach((line, i) => {
    if (RELEVANT_LINE.test(line)) {
      keep.add(i - 1);
      keep.add(i);
      keep.add(i + 1);
    }
  });

  const focused = lines.filter((_, i) => keep.has(i)).join('\n');
  const result = focused.length > 0 ? focused : text;
  return result.length > maxChars ? result.slice(0, maxChars) : result;
}
