import { OTA_API_BASE_URL, OTA_COLLECTION_ID } from '../config';
import { log } from '../lib/logger';
import type { ChangeDataProvider, ProviderVersion } from './types';
import type { PolicyKind } from '@affects-you/shared';

/**
 * Open Terms Archive collection API adapter.
 *
 * Endpoint discovery: OTA collections run on their own servers (bare IPs that
 * do move), and the authoritative registry is opentermsarchive.org's
 * collections.json. We resolve the endpoint at runtime from that registry and
 * cache it; OTA_API_BASE_URL overrides discovery entirely (tests, pinning).
 *
 * The API is HTTP-only and CORS-less by design — server-side use only, which
 * is exactly what this module is. Data license: ODC-By (attribution to Open
 * Terms Archive contributors — surfaced in the app's change-detail screen).
 */

const COLLECTIONS_REGISTRY_URL = 'https://opentermsarchive.org/collections.json';
const FETCH_TIMEOUT_MS = 30_000;
const MAX_RESPONSE_BYTES = 4 * 1024 * 1024; // policies are tens of KB; 4MB is generous
const ENDPOINT_CACHE_TTL_MS = 60 * 60_000;

let cachedEndpoint: { url: string; at: number } | undefined;

async function fetchJson(url: string): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        accept: 'application/json',
        'user-agent': 'AffectsYou/1.0 (+https://affectsyou.app)',
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
    const text = await res.text();
    if (text.length > MAX_RESPONSE_BYTES) throw new Error(`Response too large from ${url}`);
    return JSON.parse(text);
  } finally {
    clearTimeout(timer);
  }
}

/** Resolve the collection API base URL (no trailing slash). */
export async function resolveEndpoint(): Promise<string> {
  const pinned = OTA_API_BASE_URL.value();
  if (pinned) return pinned.replace(/\/$/, '');

  if (cachedEndpoint && Date.now() - cachedEndpoint.at < ENDPOINT_CACHE_TTL_MS) {
    return cachedEndpoint.url;
  }

  const registry = (await fetchJson(COLLECTIONS_REGISTRY_URL)) as Array<{
    id?: string;
    endpoint?: string;
  }>;
  const collectionId = OTA_COLLECTION_ID.value() || 'contrib';
  const entry = Array.isArray(registry) ? registry.find((c) => c.id === collectionId) : undefined;
  if (!entry?.endpoint) {
    throw new Error(`OTA collection '${collectionId}' not found in collections registry.`);
  }
  const url = entry.endpoint.replace(/\/$/, '');
  cachedEndpoint = { url, at: Date.now() };
  return url;
}

/** For tests. */
export function resetEndpointCacheForTests(): void {
  cachedEndpoint = undefined;
}

interface OtaLatestVersionResponse {
  id?: string;
  serviceId?: string;
  termsType?: string;
  fetchDate?: string;
  isFirstRecord?: boolean;
  content?: string;
}

interface OtaServiceResponse {
  id?: string;
  name?: string;
  terms?: Array<{
    type?: string;
    // Declaration shapes vary across engine versions; be tolerant.
    fetch?: string;
    sourceDocuments?: Array<{ location?: string }>;
  }>;
}

function versionsRepoUrl(collectionId: string, serviceId: string, kind: string): string {
  // Human-viewable archived copy. Convention verified for contrib; other
  // collections follow <collection>-versions naming.
  const repo = `${collectionId}-versions`;
  return `https://github.com/OpenTermsArchive/${repo}/blob/main/${encodeURIComponent(
    serviceId,
  )}/${encodeURIComponent(kind)}.md`;
}

export class OtaProvider implements ChangeDataProvider {
  readonly name = 'ota';

  async getLatestVersion(
    providerServiceId: string,
    kind: PolicyKind,
  ): Promise<ProviderVersion | undefined> {
    const base = await resolveEndpoint();
    const url = `${base}/version/${encodeURIComponent(providerServiceId)}/${encodeURIComponent(
      kind,
    )}/latest`;

    let raw: unknown;
    try {
      raw = await fetchJson(url);
    } catch (err) {
      // 404 means the provider doesn't track this document — permanent, not
      // an outage. Everything else is transient and should be retried.
      if (String(err).includes('HTTP 404')) {
        log.warn('ota: document not tracked', { providerServiceId, kind });
        return undefined;
      }
      throw err;
    }

    const version = raw as OtaLatestVersionResponse;
    if (!version.id || typeof version.content !== 'string' || version.content.length === 0) {
      throw new Error(`ota: malformed latest-version response for ${providerServiceId}/${kind}`);
    }
    const fetchedAt = version.fetchDate ? Date.parse(version.fetchDate) : NaN;

    return {
      versionId: version.id,
      fetchedAt: Number.isFinite(fetchedAt) ? fetchedAt : Date.now(),
      content: version.content,
      isFirstRecord: version.isFirstRecord === true,
      providerUrl: versionsRepoUrl(OTA_COLLECTION_ID.value() || 'contrib', providerServiceId, kind),
    };
  }

  async getPolicySourceUrl(
    providerServiceId: string,
    kind: PolicyKind,
  ): Promise<string | undefined> {
    const base = await resolveEndpoint();
    try {
      const raw = (await fetchJson(
        `${base}/service/${encodeURIComponent(providerServiceId)}`,
      )) as OtaServiceResponse;
      const term = raw.terms?.find((t) => t.type === kind);
      const candidate = term?.fetch ?? term?.sourceDocuments?.[0]?.location;
      if (candidate && /^https?:\/\//.test(candidate)) return candidate;
      return undefined;
    } catch (err) {
      log.warn('ota: service declaration lookup failed', {
        providerServiceId,
        err: String(err),
      });
      return undefined;
    }
  }
}
