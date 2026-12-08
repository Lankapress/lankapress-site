import { writeFileSync } from 'node:fs';

const FEEDS = [
  // Sri Lanka Sources
  {
    url: 'https://economynext.com/feed/',
    source: 'economynext.com',
    label: 'EconomyNext',
    category: 'sri-lanka'
  },
  {
    url: 'https://www.newswire.lk/category/news/feed/',
    source: 'newswire.lk',
    label: 'Newswire',
    category: 'sri-lanka'
  },
  {
    url: 'https://island.lk/feed/',
    source: 'island.lk',
    label: 'The Island',
    category: 'sri-lanka'
  },
  {
    url: 'https://news.google.com/rss/search?q=site:adaderana.lk&hl=en-US&gl=US&ceid=US:en',
    source: 'adaderana.lk',
    label: 'Ada Derana',
    category: 'sri-lanka'
  },
  {
    url: 'https://news.google.com/rss/search?q=site:sundaytimes.lk&hl=en-US&gl=US&ceid=US:en',
    source: 'sundaytimes.lk',
    label: 'Sunday Times',
    category: 'sri-lanka'
  },
  {
    url: 'https://news.google.com/rss/search?q=site:monetabrief.com&hl=en-US&gl=US&ceid=US:en',
    source: 'monetabrief.com',
    label: 'MonetaBrief',
    category: 'sri-lanka'
  },
  {
    url: 'https://news.google.com/rss/search?q=Sri+Lanka&hl=en-US&gl=US&ceid=US:en',
    source: 'news.google.com',
    label: 'Sri Lanka Wire',
    category: 'sri-lanka'
  },

  // Breaking International Sources
  {
    url: 'https://feeds.bbci.co.uk/news/world/rss.xml',
    source: 'bbc.com',
    label: 'BBC World',
    category: 'international'
  },
  {
    url: 'https://www.aljazeera.com/xml/rss/all.xml',
    source: 'aljazeera.com',
    label: 'Al Jazeera',
    category: 'international'
  },
  {
    url: 'https://www.theguardian.com/world/rss',
    source: 'theguardian.com',
    label: 'The Guardian',
    category: 'international'
  }
];

function decodeEntities(str) {
  return String(str || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/(?:&amp;)*nbsp;|&#160;|&#xa0;|\u00a0/gi, ' ')
    .replace(/&rsquo;|&lsquo;/gi, "'")
    .replace(/&rdquo;|&ldquo;/gi, '"')
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–')
    .replace(/&hellip;/gi, '...');
}

function stripTags(html) {
  return decodeEntities(html)
    .replace(/<[^>]*>/g, ' ')
    .replace(/(?:&amp;)*nbsp;|&#160;|&#xa0;|\u00a0/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getTag(block, tag) {
  const match = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return match ? match[1].trim() : '';
}

function isValidImageUrl(url) {
  return Boolean(url) && /^https?:\/\//i.test(url) && !/\.(mp3|mp4|m4a|wav)(\?|$)/i.test(url);
}

function getImage(block) {
  const media = block.match(/<(?:media:content|media:thumbnail|enclosure)[^>]+url=["']([^"']+)["']/i);
  if (media && isValidImageUrl(media[1])) return media[1];
  const img = decodeEntities(block).match(/<img[^>]+src=["']([^"']+)["']/i);
  return img && isValidImageUrl(img[1]) ? img[1] : '';
}

function isNonArticleTitle(title) {
  return /\b(?:privacy policy|terms of service|terms and conditions|main categories|contact us|about us)\b/i.test(title);
}

function cleanGoogleTitle(title) {
  // Strip trailing " - SourceName" from Google News titles if desired, or keep clean spacing
  return title.replace(/\s+/g, ' ').trim();
}

async function run() {
  const responses = await Promise.all(
    FEEDS.map(async (feed) => {
      try {
        const res = await fetch(feed.url, {
          headers: { 'User-Agent': 'LankapressNewsBot/1.0 (+https://www.lankapress.com)' },
          signal: AbortSignal.timeout(10000)
        });
        if (!res.ok) {
          console.warn(`Skipped ${feed.label} (HTTP ${res.status})`);
          return { feed, xml: '' };
        }
        return { feed, xml: await res.text() };
      } catch (err) {
        console.error(`Failed feed ${feed.url}:`, err.message);
        return { feed, xml: '' };
      }
    })
  );

  const sriLankaArticles = [];
  const worldArticles = [];
  const seenLinks = new Set();
  const seenTitles = new Set();

  const byDateDesc = (a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0);

  for (const { feed, xml } of responses) {
    if (!xml) continue;
    const isGoogleFeed = feed.url.includes('news.google.com');
    const items = xml.match(/<item[\s\S]*?<\/item>/gi) || [];

    const parsedFeedItems = items.map((item) => {
      const rawTitle = stripTags(getTag(item, 'title'));
      const title = isGoogleFeed ? cleanGoogleTitle(rawTitle) : rawTitle;
      const link = decodeEntities(getTag(item, 'link')).trim();
      const rawDesc = getTag(item, 'description') || getTag(item, 'content:encoded');
      const cleanDesc = stripTags(rawDesc);

      let summary = cleanDesc.length > 210 ? cleanDesc.slice(0, 207) + '...' : cleanDesc;
      if (isGoogleFeed && cleanDesc.toLowerCase().startsWith(title.slice(0, 30).toLowerCase())) {
        summary = `Latest report from ${feed.label}.`;
      }

      const date = stripTags(getTag(item, 'pubDate'));
      const image = getImage(item);
      return { title, link, summary, date, image };
    });

    // Sort newest first per feed before capping at 5 items per source
    parsedFeedItems.sort(byDateDesc);

    let addedForFeed = 0;
    for (const parsed of parsedFeedItems) {
      if (addedForFeed >= 5) break;

      const titleKey = parsed.title.toLowerCase().replace(/\s+/g, ' ');
      if (
        !parsed.title ||
        parsed.title.length < 12 ||
        isNonArticleTitle(parsed.title) ||
        !/^https?:\/\//i.test(parsed.link) ||
        seenLinks.has(parsed.link) ||
        seenTitles.has(titleKey)
      ) {
        continue;
      }

      seenLinks.add(parsed.link);
      seenTitles.add(titleKey);
      addedForFeed++;

      const entry = {
        title: parsed.title,
        link: parsed.link,
        summary: parsed.summary,
        date: parsed.date,
        image: parsed.image,
        source: feed.source,
        sourceLabel: feed.label,
        category: feed.category
      };

      if (feed.category === 'international') {
        worldArticles.push(entry);
      } else {
        sriLankaArticles.push(entry);
      }
    }
  }

  sriLankaArticles.sort(byDateDesc);
  worldArticles.sort(byDateDesc);

  const topSriLanka = sriLankaArticles.slice(0, 35);
  const topWorld = worldArticles.slice(0, 12);

  const payload = {
    updatedAt: new Date().toISOString(),
    articles: [...topSriLanka, ...topWorld]
  };

  writeFileSync('news.json', JSON.stringify(payload, null, 2));
  console.log(`Saved ${payload.articles.length} articles (${topSriLanka.length} Sri Lanka, ${topWorld.length} World) to news.json`);
}

run();
