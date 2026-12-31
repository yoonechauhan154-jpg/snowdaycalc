/* Validates the BUILT output: every route exists, every internal link resolves,
   every post has Article + FAQPage schema, and the FAQ schema matches the
   visible <details> count. Run after `node build/build-blog.cjs`. */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const BLOG = path.join(ROOT, 'blog');

// Read SITE from the build script so `set-domain.cjs` never desyncs the tests.
const buildSrc = fs.readFileSync(path.join(ROOT, 'build', 'build-blog.cjs'), 'utf8');
const SITE = (buildSrc.match(/const SITE\s*=\s*'([^']+)'/) || [])[1];
if (!SITE) {
  console.error('Could not read SITE from build/build-blog.cjs');
  process.exit(1);
}
const SITE_HOST = SITE.replace(/^https?:\/\//, '');

let pass = 0, fail = 0;
const ok = (l, c, d) => {
  if (c) { pass++; console.log(`  PASS  ${l}`); }
  else { fail++; console.log(`  FAIL  ${l}${d ? ' :: ' + d : ''}`); }
};

const slugs = fs.readdirSync(BLOG).filter(f => f.endsWith('.md') && f !== 'index.md')
  .map(f => f.replace(/\.md$/, ''));

/* resolve a site-absolute path to a file on disk, the way a static host would */
function resolves(route) {
  const clean = route.replace(/[?#].*$/, '');
  if (clean === '/' || clean === '') return fs.existsSync(path.join(ROOT, 'index.html'));
  if (clean.endsWith('/')) return fs.existsSync(path.join(ROOT, clean, 'index.html'));
  return fs.existsSync(path.join(ROOT, clean));
}

console.log('=== build output ===\n');

/* 1. every post produced a directory + index.html */
for (const s of slugs) {
  const p = path.join(BLOG, s, 'index.html');
  ok(`built /blog/${s}/`, fs.existsSync(p));
}
ok('built /blog/ listing', fs.existsSync(path.join(BLOG, 'index.html')));

/* 2. per-post HTML checks */
for (const s of slugs) {
  const html = fs.readFileSync(path.join(BLOG, s, 'index.html'), 'utf8');
  console.log(`--- /blog/${s}/ ---`);

  ok('  doctype + lang', /^<!DOCTYPE html>\s*<html lang="en">/.test(html));

  // title / description / canonical
  const title = (html.match(/<title>([^<]*)<\/title>/) || [])[1] || '';
  const desc = (html.match(/<meta name="description" content="([^"]*)"/) || [])[1] || '';
  const canon = (html.match(/<link rel="canonical" href="([^"]*)"/) || [])[1] || '';
  ok(`  title length ${title.length} in 30..75`, title.length >= 30 && title.length <= 75);
  ok(`  description length ${desc.length} in 80..165`, desc.length >= 80 && desc.length <= 165);
  ok(`  canonical = ${SITE}/blog/${s}/`, canon === `${SITE}/blog/${s}/`, canon);
  ok('  og:type=article', /property="og:type" content="article"/.test(html));

  // exactly one h1
  const h1s = html.match(/<h1[\s>]/g) || [];
  ok(`  exactly one <h1> (${h1s.length})`, h1s.length === 1);

  // stylesheets resolve from /blog/<slug>/
  ok('  styles.css linked at ../../assets', /href="\.\.\/\.\.\/assets\/css\/styles\.css"/.test(html));
  ok('  blog.css linked', /blog\.css"/.test(html));

  // JSON-LD
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map(m => JSON.parse(m[1]));
  ok(`  2 JSON-LD blocks parsed (${blocks.length})`, blocks.length === 2);

  const article = blocks.find(b => b['@type'] === 'Article');
  const faq = blocks.find(b => b['@type'] === 'FAQPage');
  ok('  Article schema present', !!article);
  ok('  FAQPage schema present', !!faq);
  if (article) {
    ok(`  Article.headline set`, typeof article.headline === 'string' && article.headline.length > 10);
    ok('  Article.datePublished is a date', /^\d{4}-\d{2}-\d{2}$/.test(article.datePublished || ''));
    ok('  Article.dateModified is a date', /^\d{4}-\d{2}-\d{2}$/.test(article.dateModified || ''));
    ok('  Article.author set', !!(article.author && article.author.name));
    ok('  Article.publisher set', !!(article.publisher && article.publisher.name));
    ok('  Article.mainEntityOfPage matches canonical',
      article.mainEntityOfPage && article.mainEntityOfPage['@id'] === canon);
  }
  if (faq) {
    const qs = faq.mainEntity || [];
    ok(`  FAQPage has 3-6 questions (${qs.length})`, qs.length >= 3 && qs.length <= 6);
    const wellFormed = qs.every(q =>
      q['@type'] === 'Question' && typeof q.name === 'string' && q.name.endsWith('?') &&
      q.acceptedAnswer && q.acceptedAnswer['@type'] === 'Answer' &&
      typeof q.acceptedAnswer.text === 'string' && q.acceptedAnswer.text.length > 20);
    ok('  every Question has a real Answer', wellFormed);
  }

  // schema count must equal visible accordion count
  const details = (html.match(/<details>/g) || []).length;
  const schemaQ = faq ? (faq.mainEntity || []).length : 0;
  ok(`  schema questions match visible <details> (${schemaQ} vs ${details})`, schemaQ === details);

  // internal links all resolve
  const hrefs = [...html.matchAll(/href="(\/[^"#]*)"/g)].map(m => m[1]);
  const bad = hrefs.filter(h => !resolves(h));
  ok(`  all ${hrefs.length} internal links resolve`, bad.length === 0, bad.join(', '));

  // no leftover markdown artifacts
  ok('  no unconverted ** bold markers in HTML body', !/\*\*[^*]+\*\*/.test(html.replace(/<script[\s\S]*?<\/script>/g, '')));
  ok('  no markdown headings (#) in body', !/<p>#[^<]/.test(html));
}

/* 3. listing page */
console.log('--- /blog/ ---');
{
  const html = fs.readFileSync(path.join(BLOG, 'index.html'), 'utf8');
  const cards = [...html.matchAll(/href="\/blog\/([a-z0-9-]+)\/"/g)].map(m => m[1]);
  const unique = [...new Set(cards)];
  ok(`  links to all ${slugs.length} posts (found ${unique.length})`, slugs.every(s => unique.includes(s)));
  ok('  has a title', /<h1>[\s\S]*?<\/h1>/.test(html));
  ok('  has a description', /<meta name="description" content="[^"]{60,}"/.test(html));
  ok('  canonical = /blog/', html.includes(`<link rel="canonical" href="${SITE}/blog/">`));
  const bad = [...html.matchAll(/href="(\/[^"#]*)"/g)].map(m => m[1]).filter(h => !resolves(h));
  ok('  all internal links resolve', bad.length === 0, bad.join(', '));
  ok('  has CollectionPage schema', /"@type": "CollectionPage"/.test(html));
}

/* 4. sitemap */
console.log('--- sitemap.xml ---');
{
  const sm = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
  const locs = [...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
  // derived: homepage + /blog/ + one per post
  const expectedUrls = slugs.length + 6; // home + blog + 4 trust pages
  ok(`  ${locs.length} URLs present (expected ${expectedUrls})`, locs.length === expectedUrls);
  ok('  homepage in sitemap', locs.includes(`${SITE}/`));
  ok('  /blog/ in sitemap', locs.includes(`${SITE}/blog/`));
  slugs.forEach(s => ok(`  /blog/${s}/ in sitemap`, locs.includes(`${SITE}/blog/${s}/`)));
  ok('  no duplicate URLs', new Set(locs).size === locs.length);
  ok('  valid XML shape', /^<\?xml version="1\.0" encoding="UTF-8"\?>\s*<urlset/.test(sm));
}

/* 5. homepage links into the blog */
console.log('--- homepage ---');
{
  const home = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  ok('  links to /blog/', /href="blog\/"/.test(home));
  ok('  loads blog.css for the nav', /href="assets\/css\/blog\.css"/.test(home));
}

/* 6. social preview image */
console.log('--- og-image ---');
{
  const png = path.join(ROOT, 'og-image.png');
  ok('og-image.png exists at the site root', fs.existsSync(png));
  if (fs.existsSync(png)) {
    const b = fs.readFileSync(png);
    const isPng = b.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    ok('  is a valid PNG', isPng);
    ok(`  is exactly 1200x630 (${b.readUInt32BE(16)}x${b.readUInt32BE(20)})`,
      b.readUInt32BE(16) === 1200 && b.readUInt32BE(20) === 630);
    ok(`  not a blank file (${(b.length / 1024).toFixed(0)} KB)`, b.length > 8000);
    // must be small enough that platforms do not reject it (many cap at 5MB)
    ok('  under 5MB', b.length < 5 * 1024 * 1024);
  }
  ok('source SVG kept for regeneration', fs.existsSync(path.join(ROOT, 'assets', 'og-image.svg')));

  // every page must reference the image and declare the card type
  const pages = [path.join(ROOT, 'index.html'), path.join(BLOG, 'index.html'),
    ...slugs.map(s => path.join(BLOG, s, 'index.html'))];
  pages.forEach(p => {
    const rel = p.replace(ROOT + path.sep, '').replace(/\\/g, '/');
    const h = fs.readFileSync(p, 'utf8');
    ok(`  ${rel} has og:image`, h.includes(`property="og:image" content="${SITE}/og-image.png"`));
    ok(`  ${rel} has og:image:width/height`, /og:image:width" content="1200"/.test(h) && /og:image:height" content="630"/.test(h));
    ok(`  ${rel} has twitter:card=summary_large_image`, /name="twitter:card" content="summary_large_image"/.test(h));
    ok(`  ${rel} has twitter:image`, /name="twitter:image"/.test(h));
  });

  // article pages need published_time
  slugs.forEach(s => {
    const h = fs.readFileSync(path.join(BLOG, s, 'index.html'), 'utf8');
    ok(`  /blog/${s}/ has article:published_time`, /property="article:published_time" content="\d{4}-\d{2}-\d{2}"/.test(h));
  });

  // the image referenced by every page must be the one we generated
  const home = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const m = home.match(/property="og:image" content="([^"]+)"/);
  ok('  homepage og:image URL maps to the real file',
    m && path.basename(m[1]) === 'og-image.png' && fs.existsSync(path.join(ROOT, 'og-image.png')));
}

/* 7. no stray CRLF in generated HTML */
console.log('--- encoding ---');
{
  let crlf = [];
  const allHtml = [path.join(BLOG, 'index.html'), ...slugs.map(s => path.join(BLOG, s, 'index.html'))];
  allHtml.forEach(p => {
    const b = fs.readFileSync(p);
    for (let i = 0; i < b.length - 1; i++) {
      if (b[i] === 13 && b[i + 1] === 10) { crlf.push(p); break; }
    }
    if (b[0] === 0xEF) crlf.push(p + ' (BOM)');
  });
  ok('  no CRLF or BOM in generated HTML', crlf.length === 0, crlf.join(', '));
}

console.log(`\n${'='.repeat(52)}`);
console.log(`${pass} passed, ${fail} failed`);
console.log('='.repeat(52));
process.exit(fail > 0 ? 1 : 0);
