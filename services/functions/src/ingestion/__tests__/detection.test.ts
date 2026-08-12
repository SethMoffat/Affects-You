import type { MessageMeta } from '../queries';
import { detectServices, type CatalogEntryForDetection } from '../detection';

const NOW = Date.parse('2026-08-12T00:00:00Z');
const DAY = 86_400_000;

const CATALOG: CatalogEntryForDetection[] = [
  { id: 'spotify', name: 'Spotify', domains: ['spotify.com'], aliases: ['spotify ab'] },
  { id: 'netflix', name: 'Netflix', domains: ['netflix.com'], aliases: [] },
  { id: 'github', name: 'GitHub', domains: ['github.com'], aliases: [] },
];

function meta(overrides: Partial<MessageMeta>): MessageMeta {
  return {
    id: Math.random().toString(36).slice(2),
    from: 'Spotify <no-reply@spotify.com>',
    subject: 'Your receipt from Spotify',
    internalDate: NOW - 5 * DAY,
    ...overrides,
  };
}

describe('detectServices', () => {
  it('matches supported senders by registrable domain, including subdomains', () => {
    const result = detectServices(
      [
        meta({ from: 'Spotify <no-reply@mail.spotify.com>' }),
        meta({ from: 'Netflix <info@account.netflix.com>', subject: 'Your Netflix receipt' }),
      ],
      CATALOG,
      NOW,
    );
    expect(result.map((d) => d.serviceId).sort()).toEqual(['netflix', 'spotify']);
  });

  it('ignores unsupported senders entirely', () => {
    const result = detectServices(
      [meta({ from: 'Random Shop <billing@randomshop.io>', subject: 'Your receipt' })],
      CATALOG,
      NOW,
    );
    expect(result).toEqual([]);
  });

  it('falls back to display-name alias matching', () => {
    const result = detectServices(
      [meta({ from: '"Spotify AB" <billing@paymentsprocessor.example>', subject: 'Receipt' })],
      CATALOG,
      NOW,
    );
    expect(result.map((d) => d.serviceId)).toEqual(['spotify']);
  });

  it('ranks billing-ish, recent, frequent senders highest', () => {
    const result = detectServices(
      [
        // Spotify: 3 recent receipts
        meta({}),
        meta({ internalDate: NOW - 10 * DAY }),
        meta({ internalDate: NOW - 20 * DAY }),
        // GitHub: 1 old non-billing notification
        meta({
          from: 'GitHub <noreply@github.com>',
          subject: '[repo] new issue assigned to you',
          internalDate: NOW - 300 * DAY,
        }),
      ],
      CATALOG,
      NOW,
    );
    expect(result[0]!.serviceId).toBe('spotify');
    expect(result[0]!.evidenceCount).toBe(3);
    expect(result[0]!.score).toBeGreaterThan(result.find((d) => d.serviceId === 'github')!.score);
  });

  it('aggregates evidence and reports the newest sighting', () => {
    const newest = NOW - 2 * DAY;
    const result = detectServices(
      [meta({ internalDate: NOW - 40 * DAY }), meta({ internalDate: newest })],
      CATALOG,
      NOW,
    );
    expect(result[0]!.lastSeenAt).toBe(newest);
    expect(result[0]!.evidenceCount).toBe(2);
  });

  it('never returns more than 20 services', () => {
    const bigCatalog: CatalogEntryForDetection[] = Array.from({ length: 30 }, (_, i) => ({
      id: `svc${i}`,
      name: `Service ${i}`,
      domains: [`svc${i}.com`],
      aliases: [],
    }));
    const metas = bigCatalog.map((entry) =>
      meta({ from: `${entry.name} <billing@${entry.domains[0]}>`, subject: 'Receipt' }),
    );
    expect(detectServices(metas, bigCatalog, NOW)).toHaveLength(20);
  });

  it('multi-label ccTLD domains match exactly, not by suffix', () => {
    const catalog: CatalogEntryForDetection[] = [
      { id: 'amazon', name: 'Amazon', domains: ['amazon.com', 'amazon.co.uk'], aliases: [] },
    ];
    const result = detectServices(
      [
        meta({ from: 'Amazon <order-update@amazon.co.uk>', subject: 'Your receipt' }),
        // A random .co.uk shop must NOT be detected as Amazon.
        meta({ from: 'Corner Shop <billing@cornershop.co.uk>', subject: 'Your receipt' }),
      ],
      catalog,
      NOW,
    );
    expect(result).toHaveLength(1);
    expect(result[0]!.serviceId).toBe('amazon');
    expect(result[0]!.evidenceCount).toBe(1);
  });

  it('skips freemail senders even when the subject looks like billing', () => {
    const result = detectServices(
      [meta({ from: 'Totally Spotify <spotifybilling@gmail.com>', subject: 'Your receipt' })],
      CATALOG,
      NOW,
    );
    // gmail.com is not a catalog domain and the display name is not an alias.
    expect(result).toEqual([]);
  });
});
