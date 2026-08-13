import { OtaProvider, resetEndpointCacheForTests } from '../ota';

// Pin the endpoint so no collections.json discovery happens in tests.
jest.mock('../../config', () => ({
  OTA_API_BASE_URL: { value: () => 'http://ota.test/collection-api/v1' },
  OTA_COLLECTION_ID: { value: () => 'contrib' },
}));

const realFetch = global.fetch;
afterEach(() => {
  global.fetch = realFetch;
  resetEndpointCacheForTests();
});

function mockFetch(handler: (url: string) => { status: number; body?: unknown }): void {
  // Parameters<typeof fetch>[0] rather than the DOM's RequestInfo: this is a
  // Node project without the DOM lib, so the global type is the only one that
  // resolves in every TS/@types combination.
  global.fetch = jest.fn(async (input: Parameters<typeof fetch>[0]) => {
    const url = String(input);
    const { status, body } = handler(url);
    return {
      ok: status >= 200 && status < 300,
      status,
      text: async () => JSON.stringify(body ?? {}),
    } as Response;
  }) as unknown as typeof fetch;
}

describe('OtaProvider.getLatestVersion', () => {
  it('parses the latest-version response and URL-encodes the terms type', async () => {
    let requested = '';
    mockFetch((url) => {
      requested = url;
      return {
        status: 200,
        body: {
          id: '2aad4c76e90c2188',
          serviceId: 'Spotify',
          termsType: 'Terms of Service',
          fetchDate: '2026-08-01T07:41:32Z',
          isFirstRecord: false,
          content: '# Spotify Terms\n\nSome text.',
        },
      };
    });

    const provider = new OtaProvider();
    const version = await provider.getLatestVersion('Spotify', 'Terms of Service');

    expect(requested).toBe(
      'http://ota.test/collection-api/v1/version/Spotify/Terms%20of%20Service/latest',
    );
    expect(version).toBeDefined();
    expect(version!.versionId).toBe('2aad4c76e90c2188');
    expect(version!.fetchedAt).toBe(Date.parse('2026-08-01T07:41:32Z'));
    expect(version!.content).toContain('Spotify Terms');
    expect(version!.isFirstRecord).toBe(false);
    expect(version!.providerUrl).toContain('contrib-versions');
  });

  it('returns undefined for documents the provider does not track (404)', async () => {
    mockFetch(() => ({ status: 404 }));
    const provider = new OtaProvider();
    await expect(provider.getLatestVersion('Nobody', 'Privacy Policy')).resolves.toBeUndefined();
  });

  it('throws on transient server errors so the caller can back off', async () => {
    mockFetch(() => ({ status: 503 }));
    const provider = new OtaProvider();
    await expect(provider.getLatestVersion('Spotify', 'Privacy Policy')).rejects.toThrow('503');
  });

  it('throws on malformed responses (missing content)', async () => {
    mockFetch(() => ({ status: 200, body: { id: 'x', fetchDate: '2026-08-01T00:00:00Z' } }));
    const provider = new OtaProvider();
    await expect(provider.getLatestVersion('Spotify', 'Privacy Policy')).rejects.toThrow(
      'malformed',
    );
  });
});

describe('OtaProvider.getPolicySourceUrl', () => {
  it('reads the live URL from the service declaration', async () => {
    mockFetch((url) => {
      if (url.endsWith('/service/Spotify')) {
        return {
          status: 200,
          body: {
            id: 'Spotify',
            terms: [
              { type: 'Privacy Policy', fetch: 'https://www.spotify.com/legal/privacy-policy/' },
              {
                type: 'Terms of Service',
                fetch: 'https://www.spotify.com/legal/end-user-agreement/',
              },
            ],
          },
        };
      }
      return { status: 404 };
    });
    const provider = new OtaProvider();
    await expect(provider.getPolicySourceUrl('Spotify', 'Privacy Policy')).resolves.toBe(
      'https://www.spotify.com/legal/privacy-policy/',
    );
  });

  it('returns undefined (never throws) when the declaration lookup fails', async () => {
    mockFetch(() => ({ status: 500 }));
    const provider = new OtaProvider();
    await expect(provider.getPolicySourceUrl('Spotify', 'Privacy Policy')).resolves.toBeUndefined();
  });
});
