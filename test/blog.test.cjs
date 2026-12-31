/* Verifies blog structure: word counts, heading tree, meta fields, FAQ count,
   and that every internal link points at a file that exists. */
const fs = require('fs');
const path = require('path');

const BLOG = path.join(__dirname, '..', 'blog');
const files = fs.readdirSync(BLOG).filter(f => f.endsWith('.md') && f !== 'index.md');
const slugs = new Set(files.map(f => f.replace(/\.md$/, '')));

let pass = 0, fail = 0;
const ok = (l, c, d) => {
  if (c) { pass++; console.log(`  PASS  ${l}`); }
  else { fail++; console.log(`  FAIL  ${l}${d ? ' :: ' + d : ''}`); }
};

const words = s => (s.split(/\s+/).filter(w => /\w/.test(w))).length;

console.log(`=== ${files.length} posts ===\n`);

const EXPECTED = {
  'how-schools-decide-snow-day': 'How Do Schools Decide to Call a Snow Day? The Real Process',
  'how-accurate-snow-day-calculators': 'How Accurate Are Snow Day Calculators? What the Data Actually Shows',
  'how-much-snow-to-close-school': 'How Much Snow Does It Take to Close School? A Complete Breakdown',
  'snow-day-vs-delayed-start': 'Snow Day vs Delayed Start: What the Difference Actually Means for You',
  'why-schools-close-for-less-snow': 'Why Some Schools Close for Less Snow Than Others',
  'best-time-for-snowfall': 'The Best Time of Night for Snowfall to Guarantee a Snow Day',
  'wind-chill-and-school-closures': 'Wind Chill and School Closures: Why Cold Alone Can Cancel Class',
  'public-vs-private-snow-day-policies': 'Public vs Private School Snow Day Policies: Why They\'re Different',
  'how-to-use-snow-day-calculator': 'How to Use a Snow Day Calculator: A Step-by-Step Guide',
  'history-of-snow-days': 'The History of Snow Days: How Schools Decided Before Calculators',
  'snow-day-predictions-by-region': 'Snow Day Predictions by Region: Why the Northeast, Midwest, and South Are So Different',
  'makeup-days-explained': 'Unused Snow Days and Makeup Days, Explained',
  'why-rural-schools-close-more': 'Why Rural Schools Close More Often Than City Schools',
  'black-ice-and-school-closures': 'Black Ice and School Closures: The Hidden Danger',
  'how-bus-routes-affect-closures': 'How Bus Routes Affect Your District\'s Snow Day Decision',
  'snow-day-calculator-for-college-students': 'Snow Day Calculator for College Students: How It\'s Different',
  'surprise-snow-day-activities': 'What to Do on a Surprise Snow Day: Fun Activities for Kids',
  'psychology-of-checking-at-5am': 'The Psychology of Checking a Snow Day Calculator at 5 AM',
  'snowstorm-timing-explained': 'Snowstorm Timing: Why Morning Storms Close School',
  'climate-change-and-snow-days': 'Climate Change and Snow Days: Are They Becoming Less Common?'
};

for (const f of files) {
  const raw = fs.readFileSync(path.join(BLOG, f), 'utf8');
  const slug = f.replace(/\.md$/, '');
  console.log(`--- ${f} ---`);

  // word count 1000-1500
  const w = words(raw);
  ok(`word count ${w} in 1000..1500`, w >= 1000 && w <= 1500);

  // exactly one H1
  const h1s = raw.match(/^# .+$/gm) || [];
  ok(`exactly one H1 (found ${h1s.length})`, h1s.length === 1);
  ok('H1 matches the agreed title', h1s[0] === `# ${EXPECTED[slug]}`, h1s[0]);

  // meta title + description present and sane length
  // meta now lives in frontmatter, not bold body labels
  ok('has YAML frontmatter', /^---\n/.test(raw));
  const fm = (raw.match(/^---\n([\s\S]*?)\n---\n/) || [])[1] || '';
  const get = k => {
    const m = fm.match(new RegExp('^' + k + ':\\s*(.+)$', 'm'));
    if (!m) return null;
    return m[1].trim().replace(/^"(.*)"$/, '$1').replace(/\\"/g, '"');
  };
  const mt = get('title');
  const md = get('description');
  const dp = get('datePublished');
  ok('frontmatter has title', !!mt);
  ok(`meta title length ${mt ? mt.length : 0} in 30..70`, mt && mt.length >= 30 && mt.length <= 70);
  ok('frontmatter has description', !!md);
  ok(`meta description length ${md ? md.length : 0} in 80..165`, md && md.length >= 80 && md.length <= 165);
  ok('frontmatter has datePublished', !!dp && /^\d{4}-\d{2}-\d{2}$/.test(dp));
  ok('frontmatter has author', !!get('author'));
  ok('no bold meta labels left in body', !/\*\*Meta (title|description):\*\*/.test(raw));
  ok('no CRLF line endings', !/\r\n/.test(raw));

  // heading tree: H2 count, no H4+
  const h2s = raw.match(/^## .+$/gm) || [];
  ok(`has >=4 H2 sections (found ${h2s.length})`, h2s.length >= 4);
  const h4 = raw.match(/^####+ /gm) || [];
  ok('no H4 or deeper', h4.length === 0, `found ${h4.length}`);

  // FAQ: 3-6 questions (original 10 posts use 4-6, newer set uses 3-4)
  const faqSection = raw.split(/^## (?:Frequently [Aa]sked [Qq]uestions|Common [Qq]uestions)/m)[1] || '';
  const qs = faqSection.match(/^\*\*.+\?\*\*$/gm) || [];
  ok(`FAQ has 3-6 questions (found ${qs.length})`, qs.length >= 3 && qs.length <= 6);
  ok('FAQ heading is canonical "Frequently asked questions"',
    /^## Frequently asked questions$/m.test(raw));

  // bullet lists present (skimmability) — count any bullet, not just bold-led ones
  const bullets = raw.match(/^-( |$)/gm) || [];
  ok(`has bullet list items (${bullets.length})`, bullets.length >= 3);

  // internal links: exactly one tool CTA to "/", others to /blog/<slug>/
  const links = [...raw.matchAll(/\]\((\/blog\/[a-z0-9-]+\/|\/)\)/g)].map(m => m[1]);
  const toolLinks = links.filter(l => l === '/');
  ok(`links to the tool (${toolLinks.length})`, toolLinks.length >= 1);
  links.filter(l => l !== '/').forEach(l => {
    const target = l.replace('/blog/', '').replace(/\/$/, '');
    ok(`  link target exists: ${l}`, slugs.has(target), `known: ${[...slugs].join(', ')}`);
  });

  // no broken internal refs of any kind
  const anyInternal = [...raw.matchAll(/\]\((\/[^)]*)\)/g)].map(m => m[1]);
  const bad = anyInternal.filter(l => {
    if (l === '/') return false;
    if (l.startsWith('/blog/')) return !slugs.has(l.replace('/blog/', '').replace(/\/$/, ''));
    return true;
  });
  ok('no unknown internal paths', bad.length === 0, bad.join(', '));

  console.log('');
}

console.log(`=== cross-linking: every post linked from hub ===`);
const hub = fs.readFileSync(path.join(BLOG, 'index.md'), 'utf8');
for (const s of slugs) {
  ok(`hub links to ${s}`, hub.includes(`/blog/${s}/`));
}

console.log(`\n=== reciprocal linking (no orphans) ===`);
for (const f of files) {
  const raw = fs.readFileSync(path.join(BLOG, f), 'utf8');
  const outbound = [...raw.matchAll(/\]\(\/blog\/([a-z0-9-]+)\//g)].map(m => m[1]);
  ok(`${f.replace(/\.md$/, '')} links to >=1 other post`, outbound.length >= 1, `outbound=${outbound.length}`);
}

console.log(`\n${'='.repeat(50)}`);
console.log(`${pass} passed, ${fail} failed`);
console.log('='.repeat(50));
process.exit(fail > 0 ? 1 : 0);
