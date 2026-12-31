/* Rewrites the canonical domain everywhere it is hardcoded, then rebuilds.
 *
 * The domain appears in four kinds of place:
 *   - build/build-blog.cjs  -> SITE constant (drives sitemap + all blog meta)
 *   - index.html            -> canonical, og:image, twitter:image, JSON-LD url
 *   - assets/og-image.svg   -> the wordmark printed on the social card
 *   - robots.txt            -> Sitemap line
 *
 * Usage:  node build/set-domain.cjs snowdaycalc.com
 *         node build/set-domain.cjs example.org
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const CURRENT_BARE = 'snowdaycalc.com';
const CURRENT_URL = 'https://snowdaycalc.com';

const arg = process.argv[2];
if (!arg) {
  console.error('Usage: node build/set-domain.cjs <domain-without-scheme>');
  process.exit(1);
}

const bare = arg
  .trim()
  .replace(/^https?:\/\//, '')
  .replace(/\/+$/, '');

if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(bare)) {
  console.error(`Not a valid domain: ${bare}`);
  process.exit(1);
}

const NEXT = `https://${bare}`;

if (bare === 'snowdaycalc.com') {
  console.log('Domain already set to snowdaycalc.com — nothing to do.');
  process.exit(0);
}

const targets = [
  'build/build-blog.cjs',
  'index.html',
  'assets/og-image.svg',
  'assets/js/app.js',
  'robots.txt'
];

let total = 0;
for (const rel of targets) {
  const p = path.join(ROOT, rel);
  if (!fs.existsSync(p)) {
    console.log(`  skip (not found)  ${rel}`);
    continue;
  }
  const before = fs.readFileSync(p, 'utf8');
  // Match the bare domain so scheme-prefixed URLs and the SVG wordmark
  // (which is bare, with no https://) are both caught.
  const after = before.split(CURRENT_BARE).join(bare);
  const n = before.split(CURRENT_BARE).length - 1;
  if (n === 0) {
    console.log(`  no match          ${rel}`);
    continue;
  }
  fs.writeFileSync(p, after);
  total += n;
  console.log(`  ${String(n).padStart(3)} replaced        ${rel}`);
}

console.log(`\n${CURRENT_URL} -> ${NEXT}  (${total} occurrences)`);
console.log('Now re-render the social card, then rebuild:');
console.log('  node build/render-og.cjs');
console.log('  node build/build-blog.cjs');
