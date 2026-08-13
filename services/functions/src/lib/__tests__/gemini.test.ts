import { z } from 'zod';
import { generateStructured, setGenerateImplForTests } from '../gemini';

const schema = z.object({ value: z.number(), name: z.string() });
const opts = {
  apiKey: 'test',
  model: 'test-model',
  label: 'test',
  schema,
  prompt: 'irrelevant',
};

afterEach(() => {
  setGenerateImplForTests(async () => '{}');
});

describe('generateStructured', () => {
  it('returns validated output for good JSON', async () => {
    setGenerateImplForTests(async () => '{"value": 1, "name": "ok"}');
    expect(await generateStructured(opts)).toEqual({ value: 1, name: 'ok' });
  });

  it('handles fenced JSON', async () => {
    setGenerateImplForTests(async () => '```json\n{"value": 2, "name": "fenced"}\n```');
    expect(await generateStructured(opts)).toEqual({ value: 2, name: 'fenced' });
  });

  it('returns undefined for schema-invalid output — never partial data', async () => {
    setGenerateImplForTests(async () => '{"value": "not a number", "name": 3}');
    expect(await generateStructured(opts)).toBeUndefined();
  });

  it('returns undefined for non-JSON output', async () => {
    setGenerateImplForTests(async () => 'I cannot help with that.');
    expect(await generateStructured(opts)).toBeUndefined();
  });

  it('does NOT retry — one call in, one verdict out', async () => {
    // Retrying here would double the spend on a model that is confidently
    // wrong. The policy worker retries at the job level instead, where the
    // ledger can cap attempts and dead-letter.
    let calls = 0;
    setGenerateImplForTests(async () => {
      calls += 1;
      return 'garbage';
    });
    expect(await generateStructured(opts)).toBeUndefined();
    expect(calls).toBe(1);
  });

  it('survives transport errors and returns undefined', async () => {
    setGenerateImplForTests(async () => {
      throw new Error('network down');
    });
    expect(await generateStructured(opts)).toBeUndefined();
  });
});
