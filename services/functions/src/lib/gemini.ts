import { GoogleGenAI } from '@google/genai';
import type { z } from 'zod';
import { log } from './logger';

/**
 * The single doorway to Gemini. Every response is schema-validated before it
 * touches the pipeline: LLM output is untrusted input, and anything invalid
 * becomes `undefined` at the call site — never a stored fact.
 */

export interface GenerateArgs {
  apiKey: string;
  model: string;
  /** Short routing label for logs/tests, e.g. 'policy:Spotify:privacy'. */
  label: string;
  prompt: string;
}

/**
 * Raw-generation seam: produces the model's raw TEXT for a prompt. Tests swap
 * this to fake the model without network; the prompt arrives unmodified (test
 * fakes route on its prefix), and schema validation still runs on the result.
 */
type GenerateImpl = (args: GenerateArgs) => Promise<string>;

async function realGenerate(args: GenerateArgs): Promise<string> {
  const client = new GoogleGenAI({ apiKey: args.apiKey });
  const result = await client.models.generateContent({
    model: args.model,
    contents: args.prompt,
    config: { responseMimeType: 'application/json', temperature: 0.2 },
  });
  return result.text ?? '';
}

let generateImpl: GenerateImpl = realGenerate;

/** Install (or with undefined, remove) a fake model for tests. */
export function setGenerateImplForTests(impl: GenerateImpl | undefined): void {
  generateImpl = impl ?? realGenerate;
}

/**
 * Tolerant JSON extraction: models occasionally wrap output in ``` fences or
 * prose. Returns undefined when no parseable object can be found.
 */
export function parseJsonLoose(text: string): unknown {
  const trimmed = text.trim();
  const candidates = [trimmed];
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(trimmed);
  if (fenced?.[1]) candidates.unshift(fenced[1].trim());
  const braceStart = trimmed.indexOf('{');
  const braceEnd = trimmed.lastIndexOf('}');
  if (braceStart >= 0 && braceEnd > braceStart) {
    candidates.push(trimmed.slice(braceStart, braceEnd + 1));
  }
  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {
      /* try next */
    }
  }
  return undefined;
}

/**
 * Generate + validate. Returns the parsed, schema-validated value, or
 * undefined on any model/transport/validation failure (logged, never thrown).
 */
export async function generateStructured<S extends z.ZodTypeAny>(
  args: GenerateArgs & { schema: S },
): Promise<z.infer<S> | undefined> {
  let text: string;
  try {
    text = await generateImpl({
      apiKey: args.apiKey,
      model: args.model,
      label: args.label,
      prompt: args.prompt,
    });
  } catch (err) {
    log.warn('model call failed', { label: args.label, err: String(err) });
    return undefined;
  }
  const raw = parseJsonLoose(text);
  if (raw === undefined || raw === null) {
    log.warn('model returned no parseable output', { label: args.label });
    return undefined;
  }
  const parsed = args.schema.safeParse(raw);
  if (!parsed.success) {
    log.warn('model output failed schema validation', { label: args.label });
    return undefined;
  }
  return parsed.data;
}
