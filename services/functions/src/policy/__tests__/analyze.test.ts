import { setGenerateImplForTests } from '../../lib/gemini';
import { analyzePolicyChange, buildPolicyPrompt } from '../analyze';

const ARGS = {
  apiKey: 'test-key',
  model: 'test-model',
  serviceName: 'Spotify',
  kind: 'Privacy Policy' as const,
  diffExcerpt: '[+] We may collect location data.\n[-] We do not collect location data.',
};

afterEach(() => setGenerateImplForTests(undefined));

describe('buildPolicyPrompt', () => {
  it('embeds the service, document kind, and diff', () => {
    const prompt = buildPolicyPrompt({
      serviceName: 'Spotify',
      kind: 'Privacy Policy',
      diffExcerpt: '[+] new clause',
    });
    expect(prompt).toContain('Privacy Policy of Spotify');
    expect(prompt).toContain('[+] new clause');
    expect(prompt).toContain('"meaningful"');
  });
});

describe('analyzePolicyChange', () => {
  it('returns validated analysis for well-formed model output', async () => {
    setGenerateImplForTests(async () =>
      JSON.stringify({
        meaningful: true,
        whatChanged: 'It added new language about how location information may be collected.',
        whyItMatters: 'Location collection expands what Spotify knows about you.',
        excerpts: [
          { before: 'We do not collect location data.', after: 'We may collect location data.' },
        ],
        confidence: 0.9,
      }),
    );
    const result = await analyzePolicyChange(ARGS);
    expect(result).toBeDefined();
    expect(result!.meaningful).toBe(true);
    expect(result!.excerpts).toHaveLength(1);
  });

  it('receives the full prompt (routing contract for fakes)', async () => {
    let seenPrompt = '';
    setGenerateImplForTests(async ({ prompt }) => {
      seenPrompt = prompt;
      return '{}';
    });
    await analyzePolicyChange(ARGS);
    expect(seenPrompt.startsWith('You review a change to the Privacy Policy of Spotify')).toBe(
      true,
    );
  });

  it.each([
    ['prose', 'The policy changed quite a bit I think!'],
    ['wrong types', '{"meaningful": "very", "whatChanged": 42, "confidence": "high"}'],
    ['empty', ''],
    ['empty object', '{}'],
    ['html error page', '<html>server error</html>'],
  ])('%s → undefined (never partial data)', async (_name, response) => {
    setGenerateImplForTests(async () => response);
    const result = await analyzePolicyChange(ARGS);
    expect(result).toBeUndefined();
  });

  it('truncates overlong strings instead of failing validation', async () => {
    setGenerateImplForTests(async () =>
      JSON.stringify({
        meaningful: true,
        whatChanged: 'x'.repeat(5000),
        whyItMatters: 'y'.repeat(5000),
        excerpts: [],
        confidence: 0.7,
      }),
    );
    const result = await analyzePolicyChange(ARGS);
    expect(result).toBeDefined();
    expect(result!.whatChanged.length).toBeLessThanOrEqual(280);
    expect(result!.whyItMatters.length).toBeLessThanOrEqual(500);
  });
});
