import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const CSE_BASE = 'https://www.cse.lk/api';
const CURRENCIES = ['USD', 'EUR', 'GBP', 'AUD', 'CAD', 'SGD', 'INR'];

async function postCse(endpoint) {
  const res = await fetch(`${CSE_BASE}/${endpoint}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': 'Mozilla/5.0 (compatible; LankapressBot/1.0; +https://www.lankapress.com)'
    },
    body: '',
    signal: AbortSignal.timeout(10000)
  });
  if (!res.ok) throw new Error(`CSE ${endpoint} HTTP ${res.status}`);
  return res.json();
}

async function fetchCseData() {
  const [statusRes, aspiRes, snpRes, summaryRes, gainersRes] = await Promise.allSettled([
    postCse('marketStatus'),
    postCse('aspiData'),
    postCse('snpData'),
    postCse('marketSummery'),
    postCse('topGainers')
  ]);

  const statusObj = statusRes.status === 'fulfilled' ? statusRes.value : null;
  const aspiObj = aspiRes.status === 'fulfilled' ? aspiRes.value : null;
  const snpObj = snpRes.status === 'fulfilled' ? snpRes.value : null;
  const summaryObj = summaryRes.status === 'fulfilled' ? summaryRes.value : null;
  const gainersRaw = gainersRes.status === 'fulfilled' ? gainersRes.value : null;

  const normalizeIndex = (obj) => {
    if (!obj || typeof obj.value !== 'number') return null;
    return {
      value: Number(obj.value),
      change: Number(obj.change || 0),
      percentage: Number(obj.percentage || 0)
    };
  };

  const aspi = normalizeIndex(aspiObj);
  const snp = normalizeIndex(snpObj);
  if (!aspi && !snp) {
    throw new Error('CSE index endpoints returned no data');
  }

  const gainersList = Array.isArray(gainersRaw) ? gainersRaw : [];
  const topGainers = gainersList
    .filter((g) => g && g.symbol && Number.isFinite(Number(g.price)))
    .slice(0, 5)
    .map((g) => ({
      symbol: String(g.symbol).replace(/\.N0000$/i, ''),
      price: Number(g.price),
      changePercentage: Number(g.changePercentage || 0)
    }));

  return {
    status: (statusObj && statusObj.status) ? String(statusObj.status) : 'Market Closed',
    aspi,
    snp,
    turnover: summaryObj && Number.isFinite(Number(summaryObj.tradeVolume))
      ? Number(summaryObj.tradeVolume)
      : null,
    shareVolume: summaryObj && Number.isFinite(Number(summaryObj.shareVolume))
      ? Number(summaryObj.shareVolume)
      : null,
    topGainers
  };
}

async function fetchCbslViaFrankfurter() {
  const res = await fetch('https://api.frankfurter.dev/v2/providers/cbsl/rates', {
    signal: AbortSignal.timeout(10000)
  });
  if (!res.ok) throw new Error(`Frankfurter CBSL HTTP ${res.status}`);
  const rows = await res.json();
  if (!Array.isArray(rows) || !rows.length) throw new Error('Empty CBSL response');

  const base = String(rows[0].base || 'EUR').toUpperCase();
  const rateDate = rows[0].date || '';
  const map = { [base]: 1 };
  for (const r of rows) {
    if (r && r.quote && Number.isFinite(Number(r.rate))) {
      map[String(r.quote).toUpperCase()] = Number(r.rate);
    }
  }

  const lkrRates = {};
  if (base === 'LKR') {
    for (const c of CURRENCIES) {
      if (map[c]) lkrRates[c] = Number((1 / map[c]).toFixed(2));
    }
  } else if (map.LKR) {
    for (const c of CURRENCIES) {
      if (map[c]) lkrRates[c] = Number((map.LKR / map[c]).toFixed(2));
    }
  }

  if (!lkrRates.USD) throw new Error('CBSL USD/LKR rate missing');
  return { source: 'CBSL Indicative', date: rateDate, rates: lkrRates };
}

async function fetchOpenErApi() {
  const res = await fetch('https://open.er-api.com/v6/latest/USD', {
    signal: AbortSignal.timeout(10000)
  });
  if (!res.ok) throw new Error(`open.er-api HTTP ${res.status}`);
  const data = await res.json();
  if (data.result !== 'success' || !data.rates || !data.rates.LKR) {
    throw new Error('Missing LKR in open.er-api');
  }

  const usdToLkr = Number(data.rates.LKR);
  const lkrRates = {};
  for (const c of CURRENCIES) {
    if (c === 'USD') {
      lkrRates.USD = Number(usdToLkr.toFixed(2));
    } else if (data.rates[c]) {
      lkrRates[c] = Number((usdToLkr / Number(data.rates[c])).toFixed(2));
    }
  }

  return {
    source: 'Market Mid-Rate',
    date: data.time_last_update_utc || new Date().toISOString(),
    rates: lkrRates
  };
}

function readPreviousMarkets() {
  if (!existsSync('markets.json')) return null;
  try {
    return JSON.parse(readFileSync('markets.json', 'utf8'));
  } catch {
    return null;
  }
}

async function run() {
  const prev = readPreviousMarkets() || {};

  let cse = prev.cse || null;
  try {
    cse = await fetchCseData();
    console.log(`Fetched CSE: ${cse.status}, ASPI ${cse.aspi?.value ?? 'n/a'}`);
  } catch (err) {
    console.warn('CSE fetch failed, keeping previous data:', err.message);
  }

  let fx = prev.fx || null;
  try {
    fx = await fetchCbslViaFrankfurter();
    console.log(`Fetched CBSL FX: USD/LKR ${fx.rates.USD}`);
  } catch (err) {
    console.warn('CBSL Frankfurter failed, trying open.er-api:', err.message);
    try {
      fx = await fetchOpenErApi();
      console.log(`Fetched open.er-api FX: USD/LKR ${fx.rates.USD}`);
    } catch (err2) {
      console.warn('All FX fetches failed, keeping previous data:', err2.message);
    }
  }

  const payload = {
    updatedAt: new Date().toISOString(),
    cse,
    fx
  };

  writeFileSync('markets.json', JSON.stringify(payload, null, 2));
  console.log('Saved markets.json');
}

run();
