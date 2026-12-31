/* Zero-dependency static blog builder.
 *
 *   node build/build-blog.cjs
 *
 * Reads  blog/*.md  ->  writes  blog/<slug>/index.html
 * Also writes      blog/index.html  (listing page) and updates sitemap.xml.
 *
 * There is no npm dependency and no framework, matching the rest of the site.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const BLOG = path.join(ROOT, 'blog');
const SITE = 'https://snowdaycalc.netlify.app';

/* ---------------------------------------------------------------- helpers */

function parseFrontmatter(raw) {
  // Normalise line endings first. A CRLF file would otherwise defeat every
  // blank-line split below, silently merging paragraphs.
  raw = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const m = raw.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!m) return { data: {}, body: raw };
  const data = {};
  m[1].split('\n').forEach(line => {
    const i = line.indexOf(':');
    if (i === -1) return;
    const k = line.slice(0, i).trim();
    let v = line.slice(i + 1).trim();
    if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1).replace(/\\"/g, '"');
    data[k] = v;
  });
  return { data, body: raw.slice(m[0].length) };
}

const esc = s => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

/* inline: code, bold, italic, links */
function inline(s) {
  let out = esc(s);
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  // links: [text](/path) and [text](/path/) — internal only, no rel needed
  out = out.replace(/\[([^\]]+)\]\((\/[^)]*)\)/g,
    (_, t, href) => `<a href="${href}">${t}</a>`);
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/(^|[\s(])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  return out;
}

/* markdown -> html. Only the constructs these posts actually use. */
function markdownToHtml(md) {
  const lines = md.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const html = [];
  let i = 0;
  let listType = null;

  const closeList = () => { if (listType) { html.push(`</${listType}>`); listType = null; } };

  const flushPara = buf => {
    if (!buf.length) return;
    const text = buf.join(' ').trim();
    // A paragraph that opens with a bold question is a FAQ entry -> accordion
    const q = text.match(/^\*\*([^*\n]*\?)\*\*\s*([\s\S]+)$/);
    if (q) {
      html.push(
        `<details>\n  <summary>${inline(q[1])}</summary>\n` +
        `  <div class="faq-body"><p>${inline(q[2])}</p></div>\n</details>`
      );
    } else {
      html.push(`<p>${inline(text)}</p>`);
    }
    buf.length = 0;
  };

  const para = [];

  while (i < lines.length) {
    const line = lines[i];

    // fenced code (not used in the posts, but cheap to support)
    if (/^```/.test(line)) {
      flushPara(para); closeList();
      const lang = line.slice(3).trim();
      const buf = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) { buf.push(lines[i]); i++; }
      i++;
      html.push(`<pre><code${lang ? ` class="language-${lang}"` : ''}>${esc(buf.join('\n'))}</code></pre>`);
      continue;
    }

    // heading
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      flushPara(para); closeList();
      const lvl = h[1].length;
      const id = slugify(h[2]);
      html.push(`<h${lvl} id="${id}">${inline(h[2])}</h${lvl}>`);
      i++;
      continue;
    }

    // horizontal rule
    if (/^---+\s*$/.test(line)) { flushPara(para); closeList(); html.push('<hr>'); i++; continue; }

    // blockquote
    if (/^>\s?/.test(line)) {
      flushPara(para); closeList();
      const buf = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) { buf.push(lines[i].replace(/^>\s?/, '')); i++; }
      html.push(`<blockquote><p>${inline(buf.join(' '))}</p></blockquote>`);
      continue;
    }

    // table
    if (/^\|/.test(line) && /^\|[\s:|-]+\|?\s*$/.test(lines[i + 1] || '')) {
      flushPara(para); closeList();
      const cells = r => r.replace(/^\||\|$/g, '').split('|').map(c => c.trim());
      const head = cells(line);
      i += 2;
      const rows = [];
      while (i < lines.length && /^\|/.test(lines[i])) { rows.push(cells(lines[i])); i++; }
      html.push('<div class="table-wrap"><table><thead><tr>' +
        head.map(c => `<th>${inline(c)}</th>`).join('') +
        '</tr></thead><tbody>' +
        rows.map(r => '<tr>' + r.map(c => `<td>${inline(c)}</td>`).join('') + '</tr>').join('') +
        '</tbody></table></div>');
      continue;
    }

    // lists (- and 1.)
    const isUl = /^[-*]\s+/.test(line);
    const isOl = /^\d+\.\s+/.test(line);
    if (isUl || isOl) {
      flushPara(para);
      const want = isUl ? 'ul' : 'ol';
      if (listType !== want) { closeList(); html.push(`<${want}>`); listType = want; }
      const item = line.replace(isUl ? /^[-*]\s+/ : /^\d+\.\s+/, '');
      html.push(`<li>${inline(item)}</li>`);
      i++;
      continue;
    }

    // blank
    if (!line.trim()) { flushPara(para); closeList(); i++; continue; }

    para.push(line.trim());
    i++;
  }
  flushPara(para); closeList();
  return html.join('\n');
}

function slugify(s) {
  return String(s).toLowerCase()
    .replace(/[`*_]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'section';
}

/* ---- pull the FAQ block out and turn it into FAQPage JSON-LD ---- */

/* A FAQ entry is "**Question?**" on one line followed by the answer. They are
   separated by a single newline, so both live inside one paragraph. */
const FAQ_Q = /^\*\*([^*\n]*\?)\*\*\s*/;

/* Google renders schema answer text as plain text, so markdown has to be
   flattened here or "[text](/url)" and "*em*" show up literally in the
   SERP snippet. Links collapse to their anchor text. */
function flattenMd(s) {
  return s
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')   // [text](url) -> text
    .replace(/`([^`]+)`/g, '$1')                // `code` -> code
    .replace(/\*\*([^*]+)\*\*/g, '$1')          // **bold** -> bold
    .replace(/\*([^*\n]+)\*/g, '$1')            // *em* -> em
    .replace(/\s+/g, ' ')
    .trim();
}

function extractFaq(body) {
  const re = /^## (?:Frequently [Aa]sked [Qq]uestions|Common [Qq]uestions)[ \t]*$/m;
  const m = body.match(re);
  if (!m) return { faqData: [] };

  // Do NOT use m[0].length for the boundary: the trailing [ \t]* means m[0]
  // stops at the newline, so the FAQ block would begin with a blank line and
  // the following "## heading" would not be detected as a boundary.
  const headingEnd = m.index + m[0].length;
  const rest = body.slice(headingEnd);
  const next = rest.search(/\n##\s+/);
  const section = next === -1 ? rest : rest.slice(0, next);

  const faqData = [];
  for (const part of section.split(/\n{2,}/)) {
    const t = part.trim();
    if (!t) continue;
    const q = t.match(FAQ_Q);
    if (!q) continue;
    const answer = flattenMd(t.slice(q[0].length));
    if (!answer) continue;
    faqData.push({
      '@type': 'Question',
      name: flattenMd(q[1]),
      acceptedAnswer: { '@type': 'Answer', text: answer }
    });
  }
  return { faqData };
}

/* ---- page shell ---- */

function page({ title, description, canonical, jsonld, bodyHtml, extraHead, isArticle, data }) {
  const dp = (data && data.datePublished) || '2026-09-29';
  const dm = (data && data.dateModified) || dp;
  const author = (data && data.author) || 'Snow Day Calculator Team';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${canonical}">
<meta name="robots" content="index, follow, max-image-preview:large">
<meta name="theme-color" content="#123f6d">

<meta property="og:type" content="${isArticle ? 'article' : 'website'}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${canonical}">
<meta property="og:image" content="${SITE}/og-image.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Snow Day Calculator — will school be closed tomorrow?">
<meta property="og:site_name" content="Snow Day Calculator">
<meta property="og:locale" content="en_US">
${isArticle ? `<meta property="article:published_time" content="${esc(dp)}">
<meta property="article:modified_time" content="${esc(dm)}">
<meta property="article:author" content="${esc(author)}">` : ''}
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${SITE}/og-image.png">
${extraHead || ''}
<link rel="stylesheet" href="${isArticle ? '../../assets/css/styles.css' : '../assets/css/styles.css'}">
${isArticle ? '<link rel="stylesheet" href="../../assets/css/blog.css">' : '<link rel="stylesheet" href="../assets/css/blog.css">'}
<link rel="icon" href="${isArticle ? '../../assets/favicon.svg' : '../assets/favicon.svg'}" type="image/svg+xml">
${jsonld}
</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
<header class="site-header blog-header">
  <div class="wrap">
    <p class="blog-brand"><span aria-hidden="true" class="blog-flake"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M12 2v20M4.2 7l15.6 10M19.8 7L4.2 17"/><path d="M12 5.4l-2-2M12 5.4l2-2M12 18.6l-2 2M12 18.6l2 2"/><path d="M6.5 9.1L3.7 8.5M6.5 9.1l-.6-2.8M17.5 14.9l2.8.6M17.5 14.9l.6 2.8"/><path d="M17.5 9.1l2.8-.6M17.5 9.1l.6-2.8M6.5 14.9l-2.8.6M6.5 14.9l-.6 2.8"/></g></svg></span> Snow Day Calculator</p>
    <nav class="blog-nav" aria-label="Main">
      <a href="${isArticle ? '../../' : '../'}">Calculator</a>
      <a href="${isArticle ? '../' : './'}" aria-current="page">Guides</a>
    </nav>
  </div>
</header>
<main id="main" class="wrap">
${bodyHtml}
</main>
<footer class="site-footer">
  <div class="wrap">
    <nav class="blog-nav" aria-label="Footer">
      <a href="${isArticle ? '../../' : '../'}">Calculator</a>
      <a href="${isArticle ? '../' : './'}">Guides</a>
      <a href="${isArticle ? '../../about/' : '../about/'}">About</a>
      <a href="${isArticle ? '../../privacy/' : '../privacy/'}">Privacy</a>
      <a href="${isArticle ? '../../contact/' : '../contact/'}">Contact</a>
      <a href="${isArticle ? '../../disclaimer/' : '../disclaimer/'}">Disclaimer</a>
    </nav>
    <p><strong>Disclaimer:</strong> These guides are for informational purposes and are not a source of official closure information. Always confirm with your school district.</p>
    <p>&copy; 2026 Snow Day Calculator.</p>
  </div>
</footer>
</body>
</html>
`;
}

/* ---------------------------------------------------------------- build */

const slugs = [];
let built = 0;

for (const f of fs.readdirSync(BLOG).filter(x => x.endsWith('.md') && x !== 'index.md')) {
  const slug = f.replace(/\.md$/, '');
  const raw = fs.readFileSync(path.join(BLOG, f), 'utf8');
  const { data, body } = parseFrontmatter(raw);

  const title = data.title || slug;
  const description = data.description || '';
  const canonical = `${SITE}/blog/${slug}/`;
  const url = `/blog/${slug}/`;

  // strip the H1 from the body; the shell prints it
  const bodyNoH1 = body.replace(/^#\s+.*\n+/, '');
  const { faqData } = extractFaq(bodyNoH1);
  const contentHtml = markdownToHtml(bodyNoH1);

  const articleLd = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: title,
    description,
    datePublished: data.datePublished || '2026-09-29',
    dateModified: data.dateModified || data.datePublished || '2026-09-29',
    author: { '@type': 'Organization', name: data.author || 'Snow Day Calculator Team' },
    publisher: {
      '@type': 'Organization',
      name: 'Snow Day Calculator',
      url: `${SITE}/`
    },
    mainEntityOfPage: { '@type': 'WebPage', '@id': canonical },
    image: `${SITE}/og-image.png`
  };

  const faqLd = faqData.length ? {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqData
  } : null;

  const jsonld = [articleLd, faqLd].filter(Boolean)
    .map(o => `<script type="application/ld+json">\n${JSON.stringify(o, null, 2)}\n</script>`)
    .join('\n');

  const finalHtml = contentHtml;

  const bodyHtml = `  <article class="post">
    <h1>${inline(title)}</h1>
    <p class="post-meta">By ${esc(data.author || 'Snow Day Calculator Team')} · Updated ${esc(data.dateModified || '2026-09-29')}</p>
    <div class="post-body">
${finalHtml.split('\n').map(l => '      ' + l).join('\n')}
    </div>
  </article>
  <a class="cta" href="../../">
    <p class="cta-eyebrow">Check your odds</p>
    <p class="cta-title">Snow Day Calculator &#8594;</p>
    <p class="cta-desc">Enter your ZIP code for a live 0-100% probability, broken down by snowfall, timing, wind chill and ice.</p>
  </a>`;

  const dir = path.join(BLOG, slug);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), page({
    // The frontmatter title is written to SERP length already; appending the
    // brand suffix would push every page past Google's ~60 char truncation.
    title,
    description, canonical, jsonld, bodyHtml, isArticle: true, data
  }), 'utf8');

  slugs.push({ slug, title, description, h1: title });
  built++;
}

/* ---- listing page ---- */

const listingLd = {
  '@context': 'https://schema.org',
  '@type': 'CollectionPage',
  name: 'Snow Day Guides',
  description: 'Twenty practical guides on how schools decide to close, how much snow it takes, and how to read a snow day forecast.',
  url: `${SITE}/blog/`
};

const listItems = slugs.map((p, n) => `      <li>
        <a class="post-card" href="/blog/${p.slug}/">
          <span class="post-card-num">${String(n + 1).padStart(2, '0')}</span>
          <span class="post-card-body">
            <span class="post-card-title">${inline(p.title)}</span>
            <span class="post-card-desc">${esc(p.description)}</span>
          </span>
        </a>
      </li>`).join('\n');

const listingHtml = `  <div class="listing-head">
    <h1>Snow Day Guides</h1>
    <p>Everything worth knowing about how schools decide to close, what the numbers mean, and how to read a forecast without talking yourself into a lie at 6 a.m.</p>
  </div>
  <ol class="post-list">
${listItems}
  </ol>
  <a class="cta" href="../">
    <p class="cta-eyebrow">Ready to check?</p>
    <p class="cta-title">Snow Day Calculator &#8594;</p>
    <p class="cta-desc">Enter your ZIP code for a live 0-100% probability tonight.</p>
  </a>`;

fs.writeFileSync(path.join(BLOG, 'index.html'), page({
  title: 'Snow Day Guides & Snowfall FAQs | Snow Day Calculator',
  description: 'Twenty practical guides on how schools decide to close, how much snow it takes, and how to read a snow day forecast.',
  canonical: `${SITE}/blog/`,
  jsonld: `<script type="application/ld+json">\n${JSON.stringify(listingLd, null, 2)}\n</script>`,
  bodyHtml: listingHtml,
  isArticle: false
}), 'utf8');

/* ---- sitemap ---- */

const today = new Date().toISOString().slice(0, 10);
const urls = [
  { loc: `${SITE}/`, pri: '1.0' },
  { loc: `${SITE}/blog/`, pri: '0.8' },
  ...slugs.map(p => ({ loc: `${SITE}/blog/${p.slug}/`, pri: '0.7' })),
  ...['about','privacy','contact','disclaimer'].map(s => ({ loc: `${SITE}/${s}/`, pri: '0.3' }))
];
fs.writeFileSync(path.join(ROOT, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
  urls.map(u => `  <url>\n    <loc>${u.loc}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>monthly</changefreq>\n    <priority>${u.pri}</priority>\n  </url>`).join('\n') +
  `\n</urlset>\n`, 'utf8');

console.log(`built ${built} posts + 1 listing page`);
console.log(`sitemap: ${urls.length} URLs`);
