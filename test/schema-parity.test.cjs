/* Google requires FAQPage schema text to match the visible page content.
   This asserts every schema Question.name equals its visible <summary>,
   and every Answer.text equals the visible accordion body. */
const fs = require('fs');
const path = require('path');

const BLOG = path.join(__dirname, '..', 'blog');
const slugs = fs.readdirSync(BLOG).filter(f => f.endsWith('.md') && f !== 'index.md')
  .map(f => f.replace(/\.md$/, ''));

let pass = 0, fail = 0;
const ok = (l, c, d) => {
  if (c) { pass++; console.log(`  PASS  ${l}`); }
  else { fail++; console.log(`  FAIL  ${l}${d ? ' :: ' + d : ''}`); }
};

const stripTags = s => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();

for (const s of slugs) {
  const html = fs.readFileSync(path.join(BLOG, s, 'index.html'), 'utf8');
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map(m => JSON.parse(m[1]));
  const faq = blocks.find(b => b['@type'] === 'FAQPage');
  const article = blocks.find(b => b['@type'] === 'Article');

  const summaries = [...html.matchAll(/<summary>([\s\S]*?)<\/summary>/g)].map(m => stripTags(m[1]));
  const bodies = [...html.matchAll(/<div class="faq-body"><p>([\s\S]*?)<\/p><\/div>/g)].map(m => stripTags(m[1]));

  ok(`${s}: FAQPage exists`, !!faq);
  if (!faq) continue;

  const qs = faq.mainEntity;
  ok(`  ${qs.length} questions`, qs.length === summaries.length);
  ok(`  ${qs.length} visible summaries`, summaries.length === qs.length);
  ok(`  ${bodies.length} visible answers`, bodies.length === qs.length);

  let qMatch = 0, aMatch = 0;
  qs.forEach((q, i) => {
    if (summaries[i] === q.name.trim()) qMatch++;
    if (bodies[i] === q.acceptedAnswer.text.trim()) aMatch++;
  });
  ok(`  all ${qMatch}/${qs.length} question texts match visible summary`,
    qMatch === qs.length);
  ok(`  all ${aMatch}/${qs.length} answer texts match visible body`,
    aMatch === qs.length);

  // Article headline must match the visible H1
  const h1 = stripTags((html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1] || '');
  ok(`  Article.headline matches visible <h1>`, article && article.headline === h1,
    article ? `schema="${article.headline}" h1="${h1}"` : 'no Article');

  // Article description must match the meta description
  const metaDesc = (html.match(/<meta name="description" content="([^"]*)"/) || [])[1] || '';
  ok(`  Article.description matches meta description`,
    article && article.description === metaDesc);

  // no FAQ answers that are suspiciously short (Google wants real answers)
  const tooShort = qs.filter(q => q.acceptedAnswer.text.trim().length < 50);
  ok(`  no thin answers (${tooShort.length} under 50 chars)`, tooShort.length === 0);
}

console.log(`\n${'='.repeat(52)}`);
console.log(`${pass} passed, ${fail} failed`);
console.log('='.repeat(52));
process.exit(fail > 0 ? 1 : 0);
