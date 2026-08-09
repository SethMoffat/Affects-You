import { parse, type HTMLElement } from 'node-html-parser';

/**
 * HTML → meaningful readable text, deterministically.
 *
 * The output feeds a content hash, so it must be STABLE across cosmetic
 * changes (markup refactors, class renames, attribute churn, script updates,
 * cookie banners, analytics values) and SENSITIVE to real content changes
 * (prices, plan names, policy wording).
 */

/** Elements that never contain user-material policy/pricing content. */
const STRIP_SELECTORS = [
  'script',
  'style',
  'noscript',
  'template',
  'iframe',
  'svg',
  'canvas',
  'video',
  'audio',
  'form',
  'input',
  'select',
  'nav',
  'footer',
  'aside',
  '[role="navigation"]',
  '[role="banner"]',
  '[role="contentinfo"]',
  '[role="dialog"]',
  '[aria-hidden="true"]',
];

/** id/class fragments that mark chrome and consent noise, not content. */
const NOISE_PATTERNS = [
  'cookie',
  'consent',
  'gdpr',
  'onetrust',
  'truste',
  'newsletter',
  'breadcrumb',
  'skip-link',
  'skiplink',
  'sr-only',
  'screen-reader',
  'social-share',
  'share-buttons',
  'chat-widget',
  'intercom',
  'zendesk',
  'survey',
  'promo-banner',
  'announcement-bar',
  'ad-slot',
  'advert',
];

function isNoiseElement(el: HTMLElement): boolean {
  const idClass = `${el.id ?? ''} ${el.getAttribute('class') ?? ''}`.toLowerCase();
  return NOISE_PATTERNS.some((p) => idClass.includes(p));
}

const BLOCK_TAGS = new Set([
  'p',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'li',
  'td',
  'th',
  'dt',
  'dd',
  'blockquote',
  'figcaption',
  'summary',
  'caption',
  'label',
]);

/**
 * Extract readable text blocks from an HTML document.
 * Optionally scoped to a CSS selector (Source.contentSelector).
 */
export function extractReadableText(html: string, contentSelector?: string): string {
  const root = parse(html, {
    blockTextElements: { script: false, style: false, noscript: false, pre: true },
  });

  let scope: HTMLElement = root as unknown as HTMLElement;
  if (contentSelector) {
    const scoped = root.querySelector(contentSelector);
    if (scoped) scope = scoped;
  } else {
    const main = root.querySelector('main') ?? root.querySelector('[role="main"]');
    if (main) scope = main;
  }

  for (const selector of STRIP_SELECTORS) {
    scope.querySelectorAll(selector).forEach((el) => el.remove());
  }
  scope.querySelectorAll('*').forEach((el) => {
    if (isNoiseElement(el as HTMLElement)) el.remove();
  });

  const blocks: string[] = [];
  const seenNodes = new Set<HTMLElement>();

  scope.querySelectorAll([...BLOCK_TAGS].join(',')).forEach((el) => {
    const element = el as HTMLElement;
    // Skip blocks nested inside an already-captured block (e.g. li > p).
    for (const ancestorTag of BLOCK_TAGS) {
      const ancestor = element.closest(ancestorTag);
      if (ancestor && ancestor !== element && seenNodes.has(ancestor as HTMLElement)) {
        return;
      }
    }
    const text = cleanInline(element.textContent);
    if (text.length > 0) {
      blocks.push(text);
      seenNodes.add(element);
    }
  });

  // Fallback for pages with no semantic blocks at all.
  if (blocks.length === 0) {
    const text = cleanInline(scope.textContent);
    if (text) blocks.push(text);
  }

  return normalizeText(blocks.join('\n'));
}

function cleanInline(raw: string): string {
  return raw
    .replace(/&nbsp;| /g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Line-level normalization: collapse whitespace, drop empties and dupes. */
export function normalizeText(text: string): string {
  const lines = text
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line.length > 0);

  const deduped: string[] = [];
  for (const line of lines) {
    if (deduped[deduped.length - 1] !== line) deduped.push(line);
  }
  return deduped.join('\n');
}
