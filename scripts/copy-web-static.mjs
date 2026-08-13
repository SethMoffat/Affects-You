/**
 * Copy the public legal/info pages into the Expo web export before deploy.
 *
 * They live in web-static/ (committed) rather than in the export directory,
 * which `expo export` wipes on every build. Runs as the hosting predeploy
 * step, so a deploy can never ship without them — the privacy policy is a
 * store requirement and the crawler page is a promise we make in every
 * request's User-Agent.
 */
import { cpSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(repoRoot, 'web-static');
const target = path.join(repoRoot, 'apps', 'mobile', 'dist');

if (!existsSync(source)) {
  console.error(`web-static/ is missing at ${source}`);
  process.exit(1);
}
if (!existsSync(target)) {
  // Nothing to merge into: the web app hasn't been exported yet.
  console.error(
    `No web export at ${target}.\nRun: npm --prefix apps/mobile run build:web  (or npx expo export --platform web)`,
  );
  process.exit(1);
}

mkdirSync(target, { recursive: true });
const files = readdirSync(source);
for (const file of files) {
  cpSync(path.join(source, file), path.join(target, file));
}
console.log(`Copied ${files.length} static page(s) into the web export: ${files.join(', ')}`);
