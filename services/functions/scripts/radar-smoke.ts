/**
 * Dev utility: run the radar fetch→extract→hash pipeline against a real URL
 * and print what the system would see. No Firestore, no Gemini, no writes.
 *
 *   npm run smoke:radar -- https://github.com/pricing
 */
import { fetchSourcePage } from '../src/radar/fetcher';
import { extractReadableText } from '../src/radar/normalize';
import { sha256 } from '../src/lib/ids';
import { diffSnapshots } from '../src/radar/diff';

const url = process.argv[2];
if (!url) {
  console.error('Usage: npm run smoke:radar -- <url>');
  process.exit(1);
}

const outcome = await fetchSourcePage(url);
if (!outcome.ok || !outcome.html) {
  console.error(`Fetch failed: HTTP ${outcome.status} ${outcome.error ?? ''}`);
  process.exit(2);
}

const text = extractReadableText(outcome.html);
console.log(`URL:            ${url}`);
console.log(`HTML size:      ${outcome.html.length.toLocaleString()} chars`);
console.log(
  `Extracted text: ${text.length.toLocaleString()} chars, ${text.split('\n').length} lines`,
);
console.log(`Content hash:   ${sha256(text)}`);
console.log('--- first 25 lines ---');
console.log(text.split('\n').slice(0, 25).join('\n'));

// Determinism check: extracting twice must produce the identical hash.
const second = extractReadableText(outcome.html);
console.log('--- determinism ---');
console.log(sha256(second) === sha256(text) ? 'OK: stable hash' : 'FAIL: unstable extraction!');

// Self-diff sanity: no changes against itself.
const diff = diffSnapshots(text, second);
console.log(diff.changed ? 'FAIL: self-diff reported changes' : 'OK: self-diff empty');
