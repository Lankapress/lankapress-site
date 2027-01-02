import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';

const SITE_URL = 'https://www.lankapress.com';

function escapeHtml(str) {
  return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function cleanText(str) {
  return String(str || '')
    .replace(/&amp;nbsp;|&nbsp;|&#160;|&#xa0;|\u00a0/gi, ' ')
    .replace(/&rsquo;|&lsquo;/gi, "'").replace(/&rdquo;|&ldquo;/gi, '"')
    .replace(/&mdash;/gi, '—').replace(/&ndash;/gi, '–').replace(/&hellip;/gi, '...')
    .replace(/[ \t]{2,}/g, ' ').trim();
}

function formatInline(str) {
  return escapeHtml(cleanText(str)).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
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

function getLocalImageDimensions(relPath) {
  try {
    if (!relPath || /^https?:\/\//i.test(relPath)) return null;
    const cleanPath = relPath.replace(/^\/+/, '');
    if (!existsSync(cleanPath)) return null;
    const buf = readFileSync(cleanPath);
    if (buf.length < 24) return null;

    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) {
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
    if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) {
      return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
    }
    if (buf[0] === 0xFF && buf[1] === 0xD8) {
      let offset = 2;
      while (offset + 9 < buf.length) {
        if (buf[offset] !== 0xFF) { offset++; continue; }
        const marker = buf[offset + 1];
        if (marker === 0xD8 || marker === 0xD9 || marker === 0x01 || (marker >= 0xD0 && marker <= 0xD7)) {
          offset += 2;
          continue;
        }
        const len = buf.readUInt16BE(offset + 2);
        if (len < 2) break;
        const isSof = (marker >= 0xC0 && marker <= 0xC3) || (marker >= 0xC5 && marker <= 0xC7) ||
                      (marker >= 0xC9 && marker <= 0xCB) || (marker >= 0xCD && marker <= 0xCF);
        if (isSof && offset + 8 < buf.length) {
          return { height: buf.readUInt16BE(offset + 5), width: buf.readUInt16BE(offset + 7) };
        }
        offset += 2 + len;
      }
    }
    if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
      const chunk = buf.toString('ascii', 12, 16);
      if (chunk === 'VP8 ' && buf.length >= 30) {
        return { width: buf.readUInt16LE(26) & 0x3FFF, height: buf.readUInt16LE(28) & 0x3FFF };
      }
      if (chunk === 'VP8L' && buf.length >= 25) {
        const b0 = buf[21], b1 = buf[22], b2 = buf[23], b3 = buf[24];
        return { width: (b0 | ((b1 & 0x3F) << 8)) + 1, height: ((b1 >> 6) | (b2 << 2) | ((b3 & 0x0F) << 10)) + 1 };
      }
      if (chunk === 'VP8X' && buf.length >= 30) {
        return {
          width: (buf[24] | (buf[25] << 8) | (buf[26] << 16)) + 1,
          height: (buf[27] | (buf[28] << 8) | (buf[29] << 16)) + 1
        };
      }
    }
  } catch {}
  return null;
}

function renderEmbedHtml(rawUrl, flags) {
  const url = String(rawUrl || '').trim();
  if (!/^https?:\/\//i.test(url) || isUnsafeUri(url)) return '';

  const ytMatch = url.match(/^https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{6,20})/i);
  if (ytMatch) {
    return `<div class="embed-responsive"><iframe src="${escapeHtml(`https://www.youtube-nocookie.com/embed/${ytMatch[1]}`)}" title="YouTube video" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe></div>`;
  }

  const vimeoMatch = url.match(/^https?:\/\/(?:www\.)?vimeo\.com\/(\d+)/i);
  if (vimeoMatch) {
    return `<div class="embed-responsive"><iframe src="${escapeHtml(`https://player.vimeo.com/video/${vimeoMatch[1]}`)}" title="Vimeo video" loading="lazy" allowfullscreen></iframe></div>`;
  }

  if (/\.(?:mp4|webm|ogg)(?:\?.*)?$/i.test(url)) {
    return `<video class="article-video inline-video" controls preload="metadata"><source src="${escapeHtml(url)}" /></video>`;
  }

  const xMatch = url.match(/^https?:\/\/(?:www\.|m\.)?(?:twitter\.com|x\.com)\/([A-Za-z0-9_]+)\/status\/(\d+)/i);
  if (xMatch) {
    flags.hasTwitter = true;
    return `<div class="social-embed"><blockquote class="twitter-tweet" data-dnt="true"><a href="${escapeHtml(`https://twitter.com/${xMatch[1]}/status/${xMatch[2]}`)}">View post on X</a></blockquote></div>`;
  }

  const igMatch = url.match(/^https?:\/\/(?:www\.)?instagram\.com\/(p|reel|tv)\/([A-Za-z0-9_-]+)/i);
  if (igMatch) {
    flags.hasInstagram = true;
    const igUrl = `https://www.instagram.com/${igMatch[1].toLowerCase()}/${igMatch[2]}/`;
    return `<div class="social-embed"><blockquote class="instagram-media" data-instgrm-permalink="${escapeHtml(igUrl)}" data-instgrm-version="14"><a href="${escapeHtml(igUrl)}" target="_blank" rel="noopener noreferrer">View post on Instagram</a></blockquote></div>`;
  }

  const ttMatch = url.match(/^https?:\/\/(?:www\.)?tiktok\.com\/@([^/]+)\/video\/(\d+)/i);
  if (ttMatch) {
    flags.hasTikTok = true;
    const ttUrl = `https://www.tiktok.com/@${ttMatch[1]}/video/${ttMatch[2]}`;
    return `<div class="social-embed"><blockquote class="tiktok-embed" cite="${escapeHtml(ttUrl)}" data-video-id="${escapeHtml(ttMatch[2])}"><section><a href="${escapeHtml(ttUrl)}" target="_blank" rel="noopener noreferrer">View post on TikTok</a></section></blockquote></div>`;
  }

  if (/^https?:\/\/(?:www\.|m\.|web\.)?(?:facebook\.com|fb\.watch)\//i.test(url)) {
    const isFbPlugin = /\/plugins\/(?:post|video)\.php/i.test(url);
    const isFbVideo = /\/(?:videos|watch|reel)\b|fb\.watch/i.test(url);
    const pluginSrc = isFbPlugin ? url : `https://www.facebook.com/plugins/${isFbVideo ? 'video' : 'post'}.php?href=${encodeURIComponent(url)}&show_text=${isFbVideo ? 'false' : 'true'}&width=500`;
    return `<div class="${isFbVideo ? 'embed-responsive' : 'social-embed fb-embed'}"><iframe src="${escapeHtml(pluginSrc)}" title="Facebook post" loading="lazy" scrolling="no" frameborder="0" allowfullscreen="true" allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share"></iframe></div>`;
  }

  return `<div class="embed-link-card"><a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(url)} &rarr;</a></div>`;
}

function isTableSeparatorLine(line) {
  return /^\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)+\|?$/.test(line.trim());
}

function splitTableRow(line) {
  let t = line.trim();
  if (t.startsWith('|')) t = t.slice(1);
  if (t.endsWith('|')) t = t.slice(0, -1);
  return t.split('|').map((c) => c.trim());
}

function formatBodyHtml(text) {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  const blocks = [];
  let listItems = [];
  const flags = { hasTwitter: false, hasInstagram: false, hasTikTok: false };
  const flushList = () => { if (listItems.length) { blocks.push(`<ul>\n        ${listItems.join('\n        ')}\n      </ul>`); listItems = []; } };

  for (let i = 0; i < lines.length; i++) {
    const line = cleanText(lines[i]);
    if (!line) { flushList(); continue; }

    if (line.includes('|') && i + 1 < lines.length && isTableSeparatorLine(cleanText(lines[i + 1]))) {
      flushList();
      const headers = splitTableRow(line);
      i += 2;
      const bodyRows = [];
      while (i < lines.length) {
        const rowLine = cleanText(lines[i]);
        if (!rowLine || !rowLine.includes('|') || /^\[(?:image|embed):/i.test(rowLine)) { i--; break; }
        bodyRows.push(splitTableRow(rowLine));
        i++;
      }
      const ths = headers.map((h) => `<th>${formatInline(h)}</th>`).join('');
      const trs = bodyRows.map((row) => `<tr>${headers.map((_, colIdx) => `<td>${formatInline(row[colIdx] || '')}</td>`).join('')}</tr>`).join('');
      blocks.push(`<div class="table-wrap"><table class="article-table"><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table></div>`);
      continue;
    }

    const imgShortcode = line.match(/^\[image:\s*(https?:\/\/[^\]|\s]+)(?:\s*\|\s*([^\]]+))?\]$/i);
    const mdImg = line.match(/^!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)$/);
    if (imgShortcode || mdImg) {
      flushList();
      const src = imgShortcode ? imgShortcode[1] : mdImg[2];
      const caption = imgShortcode ? (imgShortcode[2] || '') : (mdImg[1] || '');
      if (!isUnsafeUri(src)) {
        blocks.push(`<figure class="article-figure"><img src="${escapeHtml(src)}" alt="${escapeHtml(caption || 'Article image')}" loading="lazy" onerror="this.style.display='none'" />${caption ? `<figcaption>${escapeHtml(caption.trim())}</figcaption>` : ''}</figure>`);
      }
      continue;
    }

    const embedShortcode = line.match(/^\[embed:\s*(https?:\/\/[^\]\s]+)\]$/i);
    if (embedShortcode) { flushList(); const html = renderEmbedHtml(embedShortcode[1], flags); if (html) blocks.push(html); continue; }

    if (/^https?:\/\/(?:www\.|m\.|web\.)?(?:youtube\.com|youtu\.be|vimeo\.com|x\.com|twitter\.com|instagram\.com|facebook\.com|fb\.watch|tiktok\.com)\/\S+$/i.test(line) || /^https?:\/\/\S+\.(?:mp4|webm|ogg)(?:\?\S*)?$/i.test(line)) {
      flushList(); const html = renderEmbedHtml(line, flags); if (html) blocks.push(html); continue;
    }

    const bulletMatch = line.match(/^[-*•]\s+(.+)$/);
    if (bulletMatch) listItems.push(`<li>${formatInline(bulletMatch[1])}</li>`);
    else { flushList(); blocks.push(`<p>${formatInline(line)}</p>`); }
  }

  flushList();
  return { html: blocks.join('\n      '), flags };
}

function makeSlug(item) {
  const base = String(item.slug || item.title || 'story').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
  return base || 'story';
}

function isPublished(item) {
  if (!item || item.withdrawn) return false;
  if (!item.date) return true;
  const ts = Date.parse(item.date);
  return Number.isNaN(ts) || ts <= Date.now();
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
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Colombo' }) + ' IST';
}

function getKeywords(item) {
  if (Array.isArray(item.keywords)) return item.keywords.map((k) => cleanText(k)).filter(Boolean);
  if (typeof item.keywords === 'string') return item.keywords.split(',').map((k) => cleanText(k)).filter(Boolean);
  return [];
}

function isVideoPath(path) { return /\.(?:mp4|webm|ogg)(?:\?.*)?$/i.test(String(path || '')); }

function getMostReadStories(allItems, currentSlug, limit = 5) {
  const candidates = allItems
    .filter((item) => item && item.title && isPublished(item))
    .map((item) => ({ item, slug: makeSlug(item) }))
    .filter((entry) => entry.slug !== currentSlug);

  candidates.sort((a, b) => {
    const viewsDiff = (Number(b.item.views) || 0) - (Number(a.item.views) || 0);
    if (viewsDiff !== 0) return viewsDiff;
    const mostReadDiff = (b.item.mostRead ? 1 : 0) - (a.item.mostRead ? 1 : 0);
    if (mostReadDiff !== 0) return mostReadDiff;
    const pinDiff = (b.item.pinned ? 1 : 0) - (a.item.pinned ? 1 : 0);
    return pinDiff !== 0 ? pinDiff : (Date.parse(b.item.date) || 0) - (Date.parse(a.item.date) || 0);
  });

  return candidates.slice(0, limit);
}

function renderWithdrawnHtml(item) {
  const note = cleanText(item.withdrawalNote || 'This report has been withdrawn by the editorial desk.');
  const withdrawnDate = item.withdrawnAt ? formatDate(item.withdrawnAt) : '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Story Withdrawn — Lankapress</title>
  <meta name="robots" content="noindex, nofollow" />
  <script async src="https://www.googletagmanager.com/gtm.js?id=G-VMSPY4RV3Q"></script>
  <script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());</script>
  <style>
    body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;background:#fffff8;color:#1f2937;margin:0;padding:0;line-height:1.6}
    .masthead{background:#fff;border-bottom:3px solid #5577cb;padding:12px 16px}
    .masthead-inner{max-width:760px;margin:0 auto;display:flex;justify-content:space-between;align-items:center}
    .box{max-width:760px;margin:32px auto;padding:24px;background:#fff;border:1px solid #d6dfed;border-left:5px solid #b45309;border-radius:8px}
    h1{color:#003366;font-size:1.35rem;margin-bottom:10px}
    .meta{font-size:12px;color:#556070;margin-bottom:12px;font-weight:700;text-transform:uppercase}
    a{color:#054bbb;font-weight:700;text-decoration:none}
    .footer{background:#003366;color:#dbeafe;padding:20px;font-size:13px;text-align:center;margin-top:48px}
    .footer a{color:#fff}
  </style>
</head>
<body>
  <header class="masthead"><div class="masthead-inner"><a href="../"><img src="../w.svg" alt="Lankapress" style="max-height:60px" /></a><a href="../">&larr; Back to Lankapress</a></div></header>
  <main class="box">
    <div class="meta">Editor&rsquo;s Notice${withdrawnDate ? ` &bull; ${escapeHtml(withdrawnDate)}` : ''}</div>
    <h1>Story Withdrawn</h1>
    <p>${escapeHtml(note)}</p>
    <p style="margin-top:16px"><a href="../">&larr; Return to Latest Sri Lanka News</a></p>
  </main>
  <footer class="footer"><p><a href="../">Home</a> &bull; <a href="../about.html">About</a> &bull; <a href="../contact.html">Contact</a> &bull; <a href="../privacy-policy.html">Privacy Policy</a> &bull; <a href="../terms.html">Terms</a></p></footer>
</body>
</html>`;
}

function renderArticleHtml(item, slug, allItems) {
  if (item.withdrawn) return renderWithdrawnHtml(item);

  const baseSite = SITE_URL.replace(/\/+$/, '');
  const pageUrl = `${baseSite}/articles/${slug}.html`;
  const title = cleanText(item.title || 'Lankapress Report');
  const rawSummary = cleanText(item.summary || '')
    .replace(/\[(?:image|embed):[^\]]+\]/gi, '')
    .replace(/^\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)+\|?\s*$/gm, '')
    .replace(/\|/g, ' ')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();

  const seoTitle = cleanText(item.seoTitle || title);
  const seoDescription = cleanText(item.seoDescription || rawSummary);
  const keywords = getKeywords(item);

  const rawSourceLabel = cleanText(item.sourceLabel || 'Lankapress');
  const sourceLabel = /^lankapress\s+exclusive$/i.test(rawSourceLabel) ? 'Lankapress' : rawSourceLabel;
  const publishDateRaw = item.publishedAt || item.date;
  const isoDate = toIsoDate(publishDateRaw);
  const dateText = formatDate(publishDateRaw);
  const isoModified = item.updatedAt ? toIsoDate(item.updatedAt) : isoDate;
  const updatedText = item.updatedAt ? formatDate(item.updatedAt) : '';

  const allImages = [];
  if (item.image && !isVideoPath(item.image)) allImages.push(item.image);
  if (Array.isArray(item.images)) {
    for (const src of item.images) { if (src && !isVideoPath(src) && !allImages.includes(src)) allImages.push(src); }
  }

  const allVideos = [];
  if (item.image && isVideoPath(item.image)) allVideos.push(item.image);
  if (Array.isArray(item.videos)) {
    for (const src of item.videos) { if (src && !allVideos.includes(src)) allVideos.push(src); }
  }

  const ogCandidates = [...allImages];
  if (!ogCandidates.length && item.fullText) {
    const inlineImg = String(item.fullText).match(/\[image:\s*(https?:\/\/[^\]|\s]+)/i);
    if (inlineImg) ogCandidates.push(inlineImg[1]);
  }

  const primaryOgRel = ogCandidates[0] || 'w.svg';
  const ogImage = toAbsoluteUrl(primaryOgRel) || `${baseSite}/w.svg`;
  const ogDims = getLocalImageDimensions(primaryOgRel);
  const ogDimsHtml = ogDims
    ? `\n  <meta property="og:image:width" content="${ogDims.width}" />\n  <meta property="og:image:height" content="${ogDims.height}" />`
    : '';
  const absoluteImages = allImages.map((src) => toAbsoluteUrl(src)).filter(Boolean);

  const imagesHtml = allImages.map((src) => toRelativeFromArticles(src)).filter(Boolean)
    .map((src) => `<img class="article-image" src="${escapeHtml(src)}" alt="${escapeHtml(title)}" onerror="this.style.display='none'" />`).join('\n      ');
  const videosHtml = allVideos.map((src) => toRelativeFromArticles(src)).filter(Boolean)
    .map((src) => `<video class="article-video" controls preload="metadata"><source src="${escapeHtml(src)}" /></video>`).join('\n      ');

  const { html: bodyHtml, flags } = formatBodyHtml(item.fullText || item.summary || '');
  const encodedUrl = encodeURIComponent(pageUrl);
  const encodedTitle = encodeURIComponent(title);

  const newsSchema = {
    '@context': 'https://schema.org', '@type': 'NewsArticle', headline: seoTitle, description: seoDescription,
    datePublished: isoDate, dateModified: isoModified,
    mainEntityOfPage: { '@type': 'WebPage', '@id': pageUrl },
    image: absoluteImages.length ? absoluteImages : [ogImage],
    ...(keywords.length ? { keywords: keywords.join(', ') } : {}),
    author: { '@type': 'Organization', name: sourceLabel },
    publisher: { '@type': 'NewsMediaOrganization', name: 'Lankapress', url: `${baseSite}/` }
  };
  const safeSchemaJson = JSON.stringify(newsSchema, null, 2).replace(/</g, '\\u003c');

  const keywordsMetaHtml = keywords.length ? `\n  <meta name="keywords" content="${escapeHtml(keywords.join(', '))}" />` : '';
  const modifiedMetaHtml = item.updatedAt ? `\n  <meta property="article:modified_time" content="${escapeHtml(isoModified)}" />` : '';
  const ogTagsHtml = keywords.map((tag) => `\n  <meta property="article:tag" content="${escapeHtml(tag)}" />`).join('');

  const mostReadEntries = getMostReadStories(allItems, slug, 5);
  const mostReadHtml = mostReadEntries.length
    ? `
      <section class="most-read-section" aria-label="Most Read Stories">
        <h2 class="most-read-heading">Most Read Stories</h2>
        <ol class="most-read-list">
          ${mostReadEntries.map(({ item: other, slug: otherSlug }, idx) => {
            const thumbSrc = other.image && !isVideoPath(other.image) ? toRelativeFromArticles(other.image) : '';
            const otherDate = formatDate(other.date);
            return `
          <li class="most-read-item">
            <span class="most-read-rank">${idx + 1}</span>
            ${thumbSrc ? `<a href="./${escapeHtml(otherSlug)}.html" class="most-read-thumb-link"><img class="most-read-thumb" src="${escapeHtml(thumbSrc)}" alt="${escapeHtml(cleanText(other.title))}" loading="lazy" onerror="this.style.display='none'" /></a>` : ''}
            <div class="most-read-info"><a href="./${escapeHtml(otherSlug)}.html">${escapeHtml(cleanText(other.title))}</a>${otherDate ? `<div class="most-read-date">${escapeHtml(otherDate)}</div>` : ''}</div>
          </li>`;
          }).join('')}
        </ol>
      </section>`
    : '';

  const embedScriptsHtml = [
    flags.hasTwitter ? '<script async src="https://platform.twitter.com/widgets.js" charset="utf-8"></script>' : '',
    flags.hasInstagram ? '<script async src="https://www.instagram.com/embed.js"></script>' : '',
    flags.hasTikTok ? '<script async src="https://www.tiktok.com/embed.js"></script>' : ''
  ].filter(Boolean).join('\n  ');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(seoTitle)} — Lankapress</title>
  <meta name="description" content="${escapeHtml(seoDescription)}" />${keywordsMetaHtml}
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1" />
  <link rel="canonical" href="${escapeHtml(pageUrl)}" />
  <meta property="og:type" content="article" />
  <meta property="og:site_name" content="Lankapress" />
  <meta property="og:title" content="${escapeHtml(seoTitle)}" />
  <meta property="og:description" content="${escapeHtml(seoDescription)}" />
  <meta property="og:url" content="${escapeHtml(pageUrl)}" />
  <meta property="og:image" content="${escapeHtml(ogImage)}" />${ogDimsHtml}
  <meta property="og:image:alt" content="${escapeHtml(seoTitle)}" />
  <meta property="article:published_time" content="${escapeHtml(isoDate)}" />${modifiedMetaHtml}${ogTagsHtml}
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeHtml(seoTitle)}" />
  <meta name="twitter:description" content="${escapeHtml(seoDescription)}" />
  <meta name="twitter:image" content="${escapeHtml(ogImage)}" />
  <meta name="twitter:image:alt" content="${escapeHtml(seoTitle)}" />
  <!-- Google tag -->
  <script async src="https://www.googletagmanager.com/gtm.js?id=G-VMSPY4RV3Q"></script>
  <script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());</script>
  <!-- Google AdSense -->
  <script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-2770513090551938"
     crossorigin="anonymous"></script>
  <script type="application/ld+json">
  ${safeSchemaJson}
  </script>
  <style>
    :root { --bg-page:#fffff8; --brand-dark:#003366; --brand-primary:#5577cb; --link-blue:#054bbb; --text-main:#1f2937; --text-muted:#556070; --border-color:#d6dfed; }
    * { box-sizing:border-box; margin:0; padding:0; }
    body { font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Verdana,Arial,sans-serif; background:var(--bg-page); color:var(--text-main); line-height:1.65; font-size:16px; }
    a { color:var(--link-blue); text-decoration:none; }
    a:hover { text-decoration:underline; }
    .container { max-width:820px; margin:0 auto; padding:0 16px; }
    .masthead { background:#fff; border-bottom:3px solid var(--brand-primary); padding:12px 0; }
    .masthead-inner { display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px; }
    .header-banner { display:block; max-height:70px; width:auto; max-width:100%; }
    .back-link { font-size:14px; font-weight:700; color:var(--brand-dark); }
    .article-card { background:#fff; border:1px solid var(--border-color); border-radius:8px; margin:24px 0 48px; overflow:hidden; box-shadow:0 1px 4px rgba(0,0,0,0.05); }
    .article-header { background:var(--brand-dark); color:#fff; padding:20px 24px; }
    .article-meta { font-size:12px; font-weight:700; text-transform:uppercase; color:#ffcccc; margin-bottom:8px; }
    .article-header h1 { font-size:1.65rem; line-height:1.3; }
    .article-image { width:100%; max-height:440px; object-fit:cover; object-position:center top; display:block; background:#e5ecf6; }
    .article-video { width:100%; max-height:460px; display:block; background:#000; }
    .inline-video { margin:18px 0; border-radius:6px; }
    .article-figure { margin:18px 0; }
    .article-figure img { width:100%; max-height:440px; object-fit:cover; object-position:center top; border-radius:6px; display:block; background:#e5ecf6; }
    .article-figure figcaption { font-size:13px; color:var(--text-muted); margin-top:6px; }
    .table-wrap { overflow-x:auto; margin:18px 0; border:1px solid var(--border-color); border-radius:6px; }
    .article-table { width:100%; border-collapse:collapse; font-size:14.5px; background:#fff; }
    .article-table th { background:var(--brand-dark); color:#fff; text-align:left; padding:9px 12px; font-weight:700; border-bottom:2px solid var(--brand-primary); }
    .article-table td { padding:9px 12px; border-bottom:1px solid #e5ebf5; }
    .article-table tr:nth-child(even) td { background:#f8fafd; }
    .embed-responsive { position:relative; padding-bottom:56.25%; height:0; overflow:hidden; margin:18px 0; border-radius:6px; background:#000; }
    .embed-responsive iframe { position:absolute; top:0; left:0; width:100%; height:100%; border:0; }
    .social-embed { margin:18px 0; display:flex; justify-content:center; }
    .fb-embed iframe { width:100%; max-width:500px; min-height:420px; border:none; overflow:hidden; }
    .embed-link-card { margin:16px 0; padding:12px 14px; background:#f4f7fc; border:1px solid var(--border-color); border-radius:6px; font-weight:600; word-break:break-all; }
    .article-body { padding:24px; }
    .article-body p { margin-bottom:16px; }
    .article-body ul { margin:0 0 16px 20px; padding-left:16px; list-style-type:disc; }
    .article-body li { margin-bottom:8px; }
    .article-body strong { font-weight:700; color:#111827; }
    .share-bar { margin-top:24px; padding-top:16px; border-top:1px solid var(--border-color); display:flex; flex-wrap:wrap; align-items:center; gap:10px; }
    .share-label { font-size:13px; font-weight:700; color:var(--text-muted); text-transform:uppercase; }
    .share-btn { display:inline-block; padding:7px 12px; border-radius:4px; font-size:13px; font-weight:700; color:#fff; border:none; cursor:pointer; font-family:inherit; }
    .share-fb { background:#1877f2; } .share-x { background:#111827; } .share-wa { background:#16a34a; } .share-copy { background:var(--brand-primary); }
    .share-btn:hover { opacity:0.9; text-decoration:none; }
    .most-read-section { margin-top:28px; padding-top:20px; border-top:2px solid var(--border-color); }
    .most-read-heading { font-size:16px; font-weight:700; text-transform:uppercase; letter-spacing:0.4px; color:var(--brand-dark); border-left:4px solid var(--brand-primary); padding-left:10px; margin-bottom:14px; }
    .most-read-list { list-style:none; display:flex; flex-direction:column; gap:12px; }
    .most-read-item { display:flex; align-items:center; gap:12px; padding:10px 12px; background:#f8fafd; border:1px solid var(--border-color); border-radius:6px; }
    .most-read-rank { width:26px; height:26px; border-radius:50%; background:var(--brand-dark); color:#fff; font-size:13px; font-weight:700; display:inline-flex; align-items:center; justify-content:center; flex-shrink:0; }
    .most-read-thumb-link { flex-shrink:0; }
    .most-read-thumb { width:56px; height:56px; object-fit:cover; object-position:center top; border-radius:4px; display:block; background:#e5ecf6; }
    .most-read-info { flex:1; min-width:0; }
    .most-read-info a { font-size:14.5px; font-weight:700; color:var(--brand-dark); line-height:1.35; display:block; }
    .most-read-date { font-size:11.5px; color:var(--text-muted); margin-top:3px; }
    .site-footer { background:var(--brand-dark); color:#dbeafe; padding:20px 0; font-size:13px; text-align:center; }
    .site-footer a { color:#fff; font-weight:600; }
    @media (max-width:600px) { .article-header h1{font-size:1.3rem} .article-body{padding:18px} }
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
        <div class="article-meta">${escapeHtml(sourceLabel)}${dateText ? ` &bull; <time datetime="${escapeHtml(isoDate)}">${escapeHtml(dateText)}</time>` : ''}${updatedText ? ` &bull; Updated <time datetime="${escapeHtml(isoModified)}">${escapeHtml(updatedText)}</time>` : ''}</div>
        <h1>${escapeHtml(title)}</h1>
      </div>
      ${imagesHtml}
      ${videosHtml}
      <div class="article-body">
        ${bodyHtml}
        <div class="share-bar">
          <span class="share-label">Share:</span>
          <a class="share-btn share-wa" href="https://api.whatsapp.com/send?text=${encodedTitle}%20${encodedUrl}" target="_blank" rel="noopener noreferrer">WhatsApp</a>
          <a class="share-btn share-fb" href="https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}" target="_blank" rel="noopener noreferrer">Facebook</a>
          <a class="share-btn share-x" href="https://twitter.com/intent/tweet?text=${encodedTitle}&url=${encodedUrl}" target="_blank" rel="noopener noreferrer">X / Twitter</a>
          <button class="share-btn share-copy" type="button" onclick="navigator.clipboard.writeText(window.location.href).then(() => { this.textContent = 'Copied!'; setTimeout(() => this.textContent = 'Copy Link', 2000); })">Copy Link</button>
        </div>
        ${mostReadHtml}
      </div>
    </article>
  </main>

  <footer class="site-footer">
    <div class="container">
      <p style="margin-bottom:8px;"><a href="../">Home</a> &bull; <a href="../about.html">About</a> &bull; <a href="../contact.html">Contact</a> &bull; <a href="../advertise.html">Advertise</a> &bull; <a href="../privacy-policy.html">Privacy Policy</a> &bull; <a href="../terms.html">Terms</a></p>
      <p>&copy; ${new Date().getFullYear()} Lankapress.com &bull; <a href="mailto:editor@lankapress.com">editor@lankapress.com</a></p>
    </div>
  </footer>
  ${embedScriptsHtml}
</body>
</html>`;
}

function buildSitemap(entries) {
  const baseSite = SITE_URL.replace(/\/+$/, '');
  const nowIso = new Date().toISOString();
  const urls = [
    `  <url>\n    <loc>${escapeHtml(baseSite + '/')}</loc>\n    <lastmod>${nowIso}</lastmod>\n    <changefreq>hourly</changefreq>\n    <priority>1.0</priority>\n  </url>`,
    ...entries.map((e) => `  <url>\n    <loc>${escapeHtml(e.url)}</loc>\n    <lastmod>${escapeHtml(e.lastmod)}</lastmod>\n    <changefreq>monthly</changefreq>\n    <priority>0.8</priority>\n  </url>`)
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}

function run() {
  const baseSite = SITE_URL.replace(/\/+$/, '');
  const sitemapEntries = [];
  const publishedItems = [];

  const prevPublishedMap = new Map();
  if (existsSync('my-news-published.json')) {
    try {
      const prev = JSON.parse(readFileSync('my-news-published.json', 'utf8'));
      if (Array.isArray(prev)) {
        for (const p of prev) {
          if (p && p.title) prevPublishedMap.set(makeSlug(p), p);
        }
      }
    } catch {}
  }

  if (existsSync('my-news.json')) {
    const list = JSON.parse(readFileSync('my-news.json', 'utf8'));
    if (!Array.isArray(list)) throw new Error('my-news.json must be a JSON array');
    mkdirSync('articles', { recursive: true });

    for (const item of list) {
      if (!item || !item.title) continue;
      if (!item.withdrawn && !isPublished(item)) continue;
      const slug = makeSlug(item);
      let effectiveItem = item;
      if (!item.withdrawn && item.scheduled) {
        const prevEntry = prevPublishedMap.get(slug);
        const liveDate = (prevEntry && prevEntry.date) ? prevEntry.date : new Date().toISOString();
        effectiveItem = {
          ...item,
          publishedAt: item.publishedAt || item.date,
          date: liveDate
        };
      }
      const outPath = `articles/${slug}.html`;
      writeFileSync(outPath, renderArticleHtml(effectiveItem, slug, list), 'utf8');
      if (!effectiveItem.withdrawn) {
        publishedItems.push(effectiveItem);
        sitemapEntries.push({ url: `${baseSite}/articles/${slug}.html`, lastmod: toIsoDate(effectiveItem.updatedAt || effectiveItem.date) });
      }
      console.log(`Built ${outPath}`);
    }
  } else {
    console.log('No my-news.json found; building homepage-only sitemap.');
  }

  writeFileSync('my-news-published.json', JSON.stringify(publishedItems, null, 2));
  writeFileSync('sitemap.xml', buildSitemap(sitemapEntries), 'utf8');
  console.log(`Generated ${sitemapEntries.length} article page(s), my-news-published.json, and sitemap.xml`);
}

run();
