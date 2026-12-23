// Weekly news evidence: does each headline confidence level move the stock the next trading day, after costs?
// Reads the last 120 days of the news archive from the portal's public route, prices from Yahoo, and writes public/news-evidence.json.
// Runs from .github/workflows/news-evidence.yml. Only public headlines and public stock mentions are used.
import { writeFileSync, mkdirSync } from "node:fs";
import { decodeDay, eventReturns, summarise } from "../public/newswatch-core.mjs";

const SITE = process.env.SITE || "https://dalallens.juinaturals.com";
const DAYS = 120, COST_PCT = 0.25, UA = "Mozilla/5.0 (compatible; DalalLens/1.0)";
const OUT = new URL("../public/news-evidence.json", import.meta.url);
const iso = (ms) => new Date(ms + 19800000).toISOString().slice(0, 10);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 1. Archive: one text file per day, returned already decompressed by the Worker
const archive = [];
let missing = 0;
for (let k = 0; k < DAYS; k++) {
  const day = iso(Date.now() - k * 864e5);
  try {
    const r = await fetch(`${SITE}/api/news/archive?day=${day}`, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) { missing++; continue; }
    archive.push(...decodeDay(await r.text()).items);
  } catch (e) { missing++; }
}
console.log(`archive: ${archive.length} headlines over ${DAYS - missing} days (${missing} days with none)`);

// 2. Prices: one year of daily closes per stock, and the Nifty index
async function closesFor(sym) {
  const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${sym}?range=1y&interval=1d`, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) return null;
  const j = await r.json(), res = j && j.chart && j.chart.result && j.chart.result[0];
  if (!res || !res.timestamp) return null;
  const q = res.indicators.quote[0].close || [];
  const rows = [];
  res.timestamp.forEach((t, i) => { if (q[i] != null) rows.push({ d: iso(t * 1000), c: q[i] }); });
  return rows.sort((a, b) => (a.d < b.d ? -1 : 1));
}
const syms = [...new Set(archive.flatMap((x) => x.syms))].slice(0, 400);
const closes = new Map();
for (let i = 0; i < syms.length; i += 6) {
  const batch = syms.slice(i, i + 6);
  const got = await Promise.all(batch.map((s) => closesFor(s + ".NS").catch(() => null)));
  batch.forEach((s, j) => { if (got[j]) closes.set(s, got[j]); });
  await sleep(300);
}
const nifty = (await closesFor("%5ENSEI").catch(() => null)) || [];
console.log(`prices: ${closes.size} of ${syms.length} stocks, nifty rows ${nifty.length}`);

// 3. Evidence
const rows = eventReturns(archive, closes, nifty, COST_PCT);
const summary = summarise(rows);
const out = {
  at: new Date().toISOString(),
  windowDays: DAYS,
  costPct: COST_PCT,
  headlines: archive.length,
  events: rows.length,
  groups: summary,        // one row per headline category and confidence, sorted by sample size
  note: "Next trading day move versus the Nifty, after a round-trip cost, grouped by headline category. Rule-based labels on wording, not forecasts. Educational only.",
};
mkdirSync(new URL("./", OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(out, null, 1));
console.log(JSON.stringify(summary));
