import { writeFileSync } from 'node:fs';

const FEEDS = [
  {
    url: 'https://news.google.com/rss/search?q=site:monetabrief.com&hl=en-US&gl=US&ceid=US:en',
    source: 'monetabrief.com',
    label: 'MonetaBrief'
  },
  {
    url: 'https://news.google.com/rss/search?q=Sri+Lanka&hl=en-US&gl=US&ceid=US:en',
    source: 'news.google.com',
    label: 'Sri Lanka Wire'
  }
];

function decodeEntities(str) {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)));
}

function stripTags(html) {
  return decodeEntities(html).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

function getTag(block, tag) {
  const match = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return match ? match[1].trim() : '';
}

function getImage(block) {
  const media = block.match(/<(?:media:content|enclosure)[^>]+url=["']([^"']+)["']/i);
  if (media) return media[1];
  const img = decodeEntities(block).match(/<img[^>]+src=["']([^"']+)["']/i);
  return img ? img[1] : '';
}

async function run() {
  const articles = [];
  const seenLinks = new Set();

  for (const feed of FEEDS) {
    try {
      const res = await fetch(feed.url, {
        headers: { 'User-Agent': 'LankapressNewsBot/1.0 (+https://www.lankapress.com)' }
      });
      if (!res.ok) continue;
      const xml = await res.text();
      const items = xml.match(/<item[\s\S]*?<\/item>/gi) || [];

      for (const item of items.slice(0, 10)) {
        const title = stripTags(getTag(item, 'title'));
        const link = decodeEntities(getTag(item, 'link')).trim();
        const rawDesc = getTag(item, 'description') || getTag(item, 'content:encoded');
        const cleanDesc = stripTags(rawDesc);
        const summary = cleanDesc.length > 220 ? cleanDesc.slice(0, 217) + '...' : cleanDesc;
        const date = stripTags(getTag(item, 'pubDate'));
        const image = getImage(item);

        if (!title || !link || seenLinks.has(link)) continue;
        seenLinks.add(link);

        articles.push({
          title,
          link,
          summary,
          date,
          image,
          source: feed.source,
          sourceLabel: feed.label
        });
      }
    } catch (err) {
      console.error(`Failed feed ${feed.url}:`, err.message);
    }
  }

  if (!articles.length) {
    console.error('No articles fetched; skipping update.');
    return;
  }

  articles.sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0));

  const payload = {
    updatedAt: new Date().toISOString(),
    articles: articles.slice(0, 18)
  };

  writeFileSync('news.json', JSON.stringify(payload, null, 2));
  console.log(`Saved ${payload.articles.length} articles to news.json`);
}

run();
