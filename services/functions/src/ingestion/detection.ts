import {
  buildAliasIndex,
  domainKey,
  normalizeKey,
  type AliasEntry,
  type DetectedService,
} from '@affects-you/shared';
import { passesMetadataFilter, type MessageMeta } from './queries';

/**
 * Pure service detection over Gmail METADATA (sender + subject only — bodies
 * are never fetched, never stored). Detected senders are matched against the
 * supported-services catalog; anything unsupported is dropped on the floor.
 */

export interface CatalogEntryForDetection {
  id: string;
  name: string;
  domains: string[];
  aliases: string[];
}

const MAX_DETECTED = 20;

function parseFrom(from: string): { address: string; displayName: string } {
  const match = from.match(/^\s*(?:"?([^"<]*)"?\s*)?<([^>]+)>\s*$/);
  if (match) {
    return { displayName: (match[1] ?? '').trim(), address: match[2]!.trim() };
  }
  return { displayName: '', address: from.trim() };
}

/** Recency factor: fresh evidence is a stronger "I use this" signal. */
function recencyFactor(ageMs: number): number {
  const days = ageMs / 86_400_000;
  if (days <= 30) return 1.5;
  if (days <= 90) return 1.25;
  if (days <= 365) return 1;
  return 0.75;
}

export function detectServices(
  metas: MessageMeta[],
  catalog: CatalogEntryForDetection[],
  nowMs: number,
): DetectedService[] {
  const byDomain = new Map<string, CatalogEntryForDetection>();
  for (const entry of catalog) {
    for (const domain of entry.domains) {
      const key = domainKey(domain);
      if (key && !byDomain.has(key)) byDomain.set(key, entry);
    }
  }
  const aliasEntries: AliasEntry[] = catalog.map((entry) => ({
    id: entry.id,
    canonicalName: entry.name,
    keys: [entry.name, ...entry.aliases],
  }));
  const aliasIndex = buildAliasIndex(aliasEntries);
  const byId = new Map(catalog.map((entry) => [entry.id, entry]));

  const scores = new Map<string, { score: number; evidenceCount: number; lastSeenAt: number }>();

  for (const meta of metas) {
    const { address, displayName } = parseFrom(meta.from);
    if (!address.includes('@')) continue;

    let entry = byDomain.get(domainKey(address));
    if (!entry && displayName) {
      const alias = aliasIndex.get(normalizeKey(displayName));
      if (alias) entry = byId.get(alias.id);
    }
    if (!entry) continue; // unsupported sender — ignored by design

    const billingish = passesMetadataFilter(meta);
    const weight = (billingish ? 2 : 1) * recencyFactor(Math.max(0, nowMs - meta.internalDate));

    const agg = scores.get(entry.id) ?? { score: 0, evidenceCount: 0, lastSeenAt: 0 };
    agg.score += weight;
    agg.evidenceCount += 1;
    agg.lastSeenAt = Math.max(agg.lastSeenAt, meta.internalDate);
    scores.set(entry.id, agg);
  }

  return [...scores.entries()]
    .map(([serviceId, agg]) => ({
      serviceId,
      serviceName: byId.get(serviceId)!.name,
      score: Math.round(agg.score * 100) / 100,
      evidenceCount: agg.evidenceCount,
      lastSeenAt: agg.lastSeenAt,
    }))
    .sort((a, b) => b.score - a.score || b.lastSeenAt - a.lastSeenAt)
    .slice(0, MAX_DETECTED);
}
