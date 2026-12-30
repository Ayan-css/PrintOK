/**
 * Writes each script's and stylesheet's version into the pages that load it:
 *
 *   href="/landing.css"  ->  href="/landing.css?v=1a2b3c4d"
 *
 * Browsers keep these files for hours, but never the pages. Without a version, a
 * returning visitor gets today's page with yesterday's styles. The version is a
 * hash of the file, so it changes exactly when the file does.
 *
 * Run it after changing any .css or .js in apps/customer-web/public:
 *   npm run stamp
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const site = join(dirname(fileURLToPath(import.meta.url)), '../apps/customer-web/public');
const version = (file) => createHash('sha256').update(readFileSync(join(site, file))).digest('hex').slice(0, 8);

for (const page of readdirSync(site).filter((f) => f.endsWith('.html'))) {
  const before = readFileSync(join(site, page), 'utf8');
  const after = before.replace(/\b(href|src)="\/([\w-]+\.(?:css|js))(?:\?v=\w+)?"/g,
    (_, attribute, file) => `${attribute}="/${file}?v=${version(file)}"`);
  if (after === before) continue;
  writeFileSync(join(site, page), after);
  console.log(`stamped ${page}`);
}
