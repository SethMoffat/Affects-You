/**
 * Source page fetcher — plain HTTPS GET with timeout, size cap, and honest
 * browser-ish headers. No JS rendering in the MVP; monitored pages are chosen
 * (curated) to be server-rendered or content-complete.
 */

const FETCH_TIMEOUT_MS = 30_000;
const MAX_BYTES = 2 * 1024 * 1024; // 2MB

export interface FetchOutcome {
  ok: boolean;
  status: number;
  html?: string;
  error?: string;
}

export async function fetchSourcePage(url: string): Promise<FetchOutcome> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (compatible; AffectsYouRadar/1.0; +https://affectsyou.app/radar)',
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'en-US,en;q=0.8',
      },
    });

    if (!res.ok) {
      return { ok: false, status: res.status, error: `HTTP ${res.status}` };
    }

    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.includes('html') && !contentType.includes('text')) {
      return { ok: false, status: res.status, error: `Unsupported content-type: ${contentType}` };
    }

    const reader = res.body?.getReader();
    if (!reader) {
      const text = await res.text();
      return { ok: true, status: res.status, html: text.slice(0, MAX_BYTES) };
    }

    const chunks: Uint8Array[] = [];
    let received = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        received += value.byteLength;
        chunks.push(value);
        if (received >= MAX_BYTES) {
          await reader.cancel();
          break;
        }
      }
    }
    const html = Buffer.concat(chunks).toString('utf8');
    return { ok: true, status: res.status, html };
  } catch (err) {
    const message = String(err);
    return {
      ok: false,
      status: 0,
      error: message.includes('abort') ? `Timeout after ${FETCH_TIMEOUT_MS}ms` : message,
    };
  } finally {
    clearTimeout(timer);
  }
}
