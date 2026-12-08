import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';

// Change this to 'https://lankapress.github.io/lankapress-site' if you are not on lankapress.com yet
const SITE_URL = 'https://www.lankapress.com';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function cleanText(str) {
  return String(str || '')
    .replace(/&amp;nbsp;|&nbsp;|&#160;|&#xa0;|\u00a0/gi, ' ')
    .replace(/&rsquo;|&lsquo;/gi, "'")
    .replace(/&rdquo;|&ldquo;/gi, '"')
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–')
    .replace(/&hellip;/gi, '...')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function formatInline(str) {
  const safe = escapeHtml(cleanText(str));
  return safe.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
}

function formatBodyHtml(text) {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  const blocks = [];
  let listItems = [];

  const flushList = () => {
    if (listItems.length) {
      blocks.push(`<ul>\n        ${listItems.join('\n        ')}\n      </ul>`);
      listItems = [];
    }
  };

  for (const rawLine of lines) {
    const line = cleanText(rawLine);
    if (!line) {
      flushList();
      continue;
    }

    const bulletMatch = line.match(/^[-*•]\s+(.+)$/);
    if (bulletMatch) {
      listItems.push(`<li>${formatInline(bulletMatch[1])}</li>`);
    } else {
      flushList();
      blocks.push(`<p>${formatInline(line)}</p>`);
    }
  }

  flushList();
  return blocks.join('\n      ');
}

function makeSlug(item) {
  const base = String(item.slug || item.title || 'story')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return base || 'story';
}

function toIsoDate(dateStr) {
  if (!dateStr) return new Date().toISOString();
  const d = new Date(dateStr);
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

function formatDate(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Colombo'
  }) + ' IST';
}

function isUnsafeUri(path) {
  return /^(javascript|data|vbscript):/i.test(String(path || '').trim());
}

function toRelativeFromArticles(path) {
  if (!path || isUnsafeUri(path)) return '';
  if (/^https?:\/\//i.test(path)) return path;
  return '../' + path.replace(/^\/+/, '');
}

function toAbsoluteUrl(path) {
  if (!path || isUnsafeUri(path)) return '';
  if (/^https?:\/\//i.test(path)) return path;
  return `${SITE_URL.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}

function renderArticleHtml(item, slug) {
  const baseSite = SITE_URL.replace(/\/+$/, '');
  const pageUrl = `${baseSite}/articles/${slug}.html`;
  const title = cleanText(item.title || 'Lankapress Report');
  const summary = cleanText(item.summary || '').replace(/\*\*(.+?)\*\*/g, '$1');
  const rawSourceLabel = cleanText(item.sourceLabel || 'Lankapress');
  const sourceLabel = /^lankapress\s+exclusive$/i.test(rawSourceLabel) ? 'Lankapress' : rawSourceLabel;
  const isoDate = toIsoDate(item.date);
  const dateText = formatDate(item.date);

  const allImages = [];
  if (item.image) allImages.push(item.image);
  if (Array.isArray(item.images)) {
    for (const src of item.images) {
      if (src && !allImages.includes(src)) allImages.push(src);
    }
  }

  const ogImage = toAbsoluteUrl(allImages[0] || 'w.svg') || `${baseSite}/w.svg`;
  const absoluteImages = allImages.map((src) => toAbsoluteUrl(src)).filter(Boolean);

  const imagesHtml = allImages
    .map((src) => toRelativeFromArticles(src))
    .filter(Boolean)
    .map((src) => `<img class="article-image" src="${escapeHtml(src)}" alt="${escapeHtml(title)}" onerror="this.style.display='none'" />`)
    .join('\n      ');

  const bodyHtml = formatBodyHtml(item.fullText || item.summary || '');

  const encodedUrl = encodeURIComponent(pageUrl);
  const encodedTitle = encodeURIComponent(title);

  const newsSchema = {
    '@context': 'https://schema.org',
    '@type': 'NewsArticle',
    headline: title,
    description: summary,
    datePublished: isoDate,
    dateModified: isoDate,
    mainEntityOfPage: {
      '@type': 'WebPage',
      '@id': pageUrl
    },
    image: absoluteImages.length ? absoluteImages : [ogImage],
    author: {
      '@type': 'Organization',
      name: sourceLabel
    },
    publisher: {
      '@type': 'NewsMediaOrganization',
      name: 'Lankapress',
      url: `${baseSite}/`
    }
  };
  const safeSchemaJson = JSON.stringify(newsSchema, null, 2).replace(/</g, '\\u003c');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)} — Lankapress</title>
  <meta name="description" content="${escapeHtml(summary)}" />
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1" />
  <link rel="canonical" href="${escapeHtml(pageUrl)}" />

  <!-- Open Graph / Facebook / WhatsApp -->
  <meta property="og:type" content="article" />
  <meta property="og:site_name" content="Lankapress" />
  <meta property="og:title" content="${escapeHtml(title)}" />
  <meta property="og:description" content="${escapeHtml(summary)}" />
  <meta property="og:url" content="${escapeHtml(pageUrl)}" />
  <meta property="og:image" content="${escapeHtml(ogImage)}" />
  <meta property="article:published_time" content="${escapeHtml(isoDate)}" />

  <!-- X / Twitter -->
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeHtml(title)}" />
  <meta name="twitter:description" content="${escapeHtml(summary)}" />
  <meta name="twitter:image" content="${escapeHtml(ogImage)}" />

  <!-- NewsArticle Structured Data -->
  <script type="application/ld+json">
  ${safeSchemaJson}
  </script>

  <style>
    :root {
      --bg-page: #fffff8;
      --brand-dark: #003366;
      --brand-primary: #5577cb;
      --link-blue: #054bbb;
      --text-main: #1f2937;
      --text-muted: #556070;
      --border-color: #d6dfed;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Verdana, Arial, sans-serif;
      background: var(--bg-page);
      color: var(--text-main);
      line-height: 1.65;
      font-size: 16px;
    }
    a { color: var(--link-blue); text-decoration: none; }
    a:hover { text-decoration: underline; }
    .container { max-width: 820px; margin: 0 auto; padding: 0 16px; }
    .masthead {
      background: #ffffff;
      border-bottom: 3px solid var(--brand-primary);
      padding: 12px 0;
    }
    .masthead-inner {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 12px;
    }
    .header-banner { display: block; max-height: 70px; width: auto; max-width: 100%; }
    .back-link {
      font-size: 14px;
      font-weight: 700;
      color: var(--brand-dark);
    }
    .article-card {
      background: #ffffff;
      border: 1px solid var(--border-color);
      border-radius: 8px;
      margin: 24px 0 48px;
      overflow: hidden;
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.05);
    }
    .article-header {
      background: var(--brand-dark);
      color: #ffffff;
      padding: 20px 24px;
    }
    .article-meta {
      font-size: 12px;
      font-weight: 700;
      text-transform: uppercase;
      color: #ffcccc;
      margin-bottom: 8px;
    }
    .article-header h1 {
      font-size: 1.65rem;
      line-height: 1.3;
    }
    .article-image {
      width: 100%;
      max-height: 440px;
      object-fit: cover;
      object-position: center top;
      display: block;
      background: #e5ecf6;
    }
    .article-body {
      padding: 24px;
    }
    .article-body p {
      margin-bottom: 16px;
    }
    .article-body ul {
      margin: 0 0 16px 20px;
      padding-left: 16px;
      list-style-type: disc;
    }
    .article-body li {
      margin-bottom: 8px;
    }
    .article-body strong {
      font-weight: 700;
      color: #111827;
    }
    .share-bar {
      margin-top: 24px;
      padding-top: 16px;
      border-top: 1px solid var(--border-color);
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px;
    }
    .share-label {
      font-size: 13px;
      font-weight: 700;
      color: var(--text-muted);
      text-transform: uppercase;
    }
    .share-btn {
      display: inline-block;
      padding: 7px 12px;
      border-radius: 4px;
      font-size: 13px;
      font-weight: 700;
      color: #ffffff;
      border: none;
      cursor: pointer;
      font-family: inherit;
    }
    .share-fb { background: #1877f2; }
    .share-x { background: #111827; }
    .share-wa { background: #16a34a; }
    .share-copy { background: var(--brand-primary); }
    .share-btn:hover { opacity: 0.9; text-decoration: none; }
    .site-footer {
      background: var(--brand-dark);
      color: #dbeafe;
      padding: 20px 0;
      font-size: 13px;
      text-align: center;
    }
    .site-footer a { color: #ffffff; font-weight: 600; }
    @media (max-width: 600px) {
      .article-header h1 { font-size: 1.3rem; }
      .article-body { padding: 18px; }
    }
  </style>
</head>
<body>
  <header class="masthead">
    <div class="container masthead-inner">
      <a href="../"><img class="header-banner" src="../w.svg" alt="LankaPress" /></a>
      <a class="back-link" href="../">&larr; Back to All Sri Lanka News</a>
    </div>
  </header>

  <main class="container">
    <article class="article-card">
      <div class="article-header">
        <div class="article-meta">${escapeHtml(sourceLabel)}${dateText ? ` &bull; <time datetime="${escapeHtml(isoDate)}">${escapeHtml(dateText)}</time>` : ''}</div>
        <h1>${escapeHtml(title)}</h1>
      </div>

      ${imagesHtml}

      <div class="article-body">
        ${bodyHtml}

        <div class="share-bar">
          <span class="share-label">Share:</span>
          <a class="share-btn share-wa" href="https://api.whatsapp.com/send?text=${encodedTitle}%20${encodedUrl}" target="_blank" rel="noopener noreferrer">WhatsApp</a>
          <a class="share-btn share-fb" href="https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}" target="_blank" rel="noopener noreferrer">Facebook</a>
          <a class="share-btn share-x" href="https://twitter.com/intent/tweet?text=${encodedTitle}&url=${encodedUrl}" target="_blank" rel="noopener noreferrer">X / Twitter</a>
          <button class="share-btn share-copy" type="button" onclick="navigator.clipboard.writeText(window.location.href).then(() => { this.textContent = 'Copied!'; setTimeout(() => this.textContent = 'Copy Link', 2000); })">Copy Link</button>
        </div>
      </div>
    </article>
  </main>

  <footer class="site-footer">
    <div class="container">
      <p>&copy; ${new Date().getFullYear()} Lankapress.com &bull; <a href="../">Home</a> &bull; <a href="mailto:editor@lankapress.com">editor@lankapress.com</a></p>
    </div>
  </footer>
</body>
</html>
`;
}

function buildSitemap(entries) {
  const baseSite = SITE_URL.replace(/\/+$/, '');
  const nowIso = new Date().toISOString();

  const urls = [
    `  <url>\n    <loc>${escapeHtml(baseSite + '/')}</loc>\n    <lastmod>${nowIso}</lastmod>\n    <changefreq>hourly</changefreq>\n    <priority>1.0</priority>\n  </url>`,
    ...entries.map(
      (e) =>
        `  <url>\n    <loc>${escapeHtml(e.url)}</loc>\n    <lastmod>${escapeHtml(e.lastmod)}</lastmod>\n    <changefreq>monthly</changefreq>\n    <priority>0.8</priority>\n  </url>`
    )
  ];

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}

function run() {
  const baseSite = SITE_URL.replace(/\/+$/, '');
  const sitemapEntries = [];

  if (existsSync('my-news.json')) {
    const list = JSON.parse(readFileSync('my-news.json', 'utf8'));
    if (!Array.isArray(list)) {
      throw new Error('my-news.json must be a JSON array');
    }

    mkdirSync('articles', { recursive: true });

    for (const item of list) {
      if (!item || !item.title) continue;
      const slug = makeSlug(item);
      const outPath = `articles/${slug}.html`;
      writeFileSync(outPath, renderArticleHtml(item, slug), 'utf8');
      sitemapEntries.push({
        url: `${baseSite}/articles/${slug}.html`,
        lastmod: toIsoDate(item.date)
      });
      console.log(`Built ${outPath}`);
    }
  } else {
    console.log('No my-news.json found; building homepage-only sitemap.');
  }

  writeFileSync('sitemap.xml', buildSitemap(sitemapEntries), 'utf8');
  console.log(`Generated ${sitemapEntries.length} article page(s) and sitemap.xml`);
}

run();
