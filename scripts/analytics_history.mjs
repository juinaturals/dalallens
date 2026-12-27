// Daily portfolio analytics from the stored price history. Writes public/analytics-history.json.
// Per stock: volatility, beta against the Nifty, maximum drawdown, returns over 1, 3, 6 and 12 months.
// For the 300 most liquid stocks: 52 weekly returns (used for correlations and portfolio risk in the browser).
// Per sector: an equal-weight index against the Nifty over the last 26 weeks (the rotation trail).
// Run: node scripts/analytics_history.mjs   (needs history/ unpacked and public/data-list.json)
import { readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { loadBrowserScript } from "./browser_loader.mjs";
const A = loadBrowserScript(new URL("../public/analytics-core.js", import.meta.url), "AnalyticsCore");

const ROOT = new URL("../", import.meta.url);
const HIST = new URL("history/", ROOT);
const OUT = new URL("public/analytics-history.json", ROOT);
const JUMP = 0.35, WINDOW = 252, WEEKS = 52, TRAIL = 26, LIQUID = 300;
const istDay = (ts) => new Date(ts * 1000 + 19800000).toISOString().slice(0, 10);
const weekKey = (d) => Math.floor((Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86400000 + 3) / 7);

function readSeries(file) {
  try {
    const j = JSON.parse(gunzipSync(readFileSync(file)).toString());
    const b = j.bars; if (!b || !b.c || b.c.length < 80) return null;
    const keep = b.c.map((_, i) => i).filter((i) => b.c[i] > 0 && b.o[i] > 0 && (i === 0 || b.t[i] > b.t[i - 1]));
    const p = (a) => keep.map((i) => a[i]);
    return { sym: String(j.sym || "").toUpperCase(), t: p(b.t), c: p(b.c), v: p(b.v || b.c) };
  } catch (e) { return null; }
}
function listFiles(dir, acc = []) {
  if (!existsSync(dir)) return acc;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) { if (!/^(bhav|daily)$/i.test(e.name)) listFiles(new URL(e.name + "/", dir), acc); }
    else if (e.name.endsWith(".json.gz")) acc.push(new URL(e.name, dir).pathname);
  }
  return acc;
}

// daily returns by date, with corporate-action days removed
function returnsByDay(s) {
  const m = new Map();
  for (let i = 1; i < s.c.length; i++) {
    const r = s.c[i] / s.c[i - 1] - 1;
    m.set(istDay(s.t[i]), Math.abs(r) > JUMP ? null : r);
  }
  return m;
}
// last trading day of each week, as the weekly levels and returns
function weekly(s) {
  const last = new Map();
  s.t.forEach((ts, i) => last.set(weekKey(istDay(ts)), { d: istDay(ts), c: s.c[i] }));
  return [...last.values()].sort((a, b) => (a.d < b.d ? -1 : 1));
}

const dl = JSON.parse(readFileSync(new URL("public/data-list.json", ROOT), "utf8"));
const sectorOf = new Map((dl.stocks || []).map((x) => [x.symbol, x.sector || "Unknown"]));
const nseg = readSeries(new URL("I/IDX_NSEI.json.gz", HIST).pathname);
if (!nseg) { console.log("Nifty 50 series not found"); process.exit(1); }
const niftyRet = returnsByDay(nseg);
const niftyDays = [...niftyRet.keys()].slice(-WINDOW);
const niftyR = niftyDays.map((d) => niftyRet.get(d));

const stocks = listFiles(HIST).filter((f) => !/IDX_/.test(f)).map(readSeries).filter((s) => s && s.sym);
const out = { asOf: null, weeks: [], stocks: {}, sectors: {}, nifty: {}, liquidCount: 0, note: "" };

// liquidity: average turnover over the last 60 sessions, for the weekly-history set
const liq = stocks.map((s) => { const k = Math.max(0, s.c.length - 60); let t = 0, n = 0; for (let i = k; i < s.c.length; i++) { t += s.c[i] * s.v[i]; n++; } return { sym: s.sym, t: n ? t / n : 0 }; }).sort((a, b) => b.t - a.t);
const liquidSet = new Set(liq.slice(0, LIQUID).map((x) => x.sym));
out.liquidCount = liquidSet.size;

// per stock
const dailyBySym = new Map();
for (const s of stocks) {
  const rd = returnsByDay(s);
  const days = [...rd.keys()].slice(-WINDOW);
  const r = days.map((d) => rd.get(d));
  const sector = sectorOf.get(s.sym) || "Unknown";
  const cover = (n) => { const x = r.slice(-n); return A.cumReturn(x.map((v) => (v == null ? 0 : v))); };
  // index path over the window (for drawdown); corporate-action days count as no move
  const path = [1]; r.forEach((v) => path.push(path[path.length - 1] * (1 + (v == null ? 0 : v))));
  const alignedMkt = days.map((d) => niftyRet.get(d) ?? null);
  const rec = {
    sector, vol: A.annualVol(r.filter((v) => v != null)),
    beta: A.beta(r, alignedMkt), mdd: A.maxDrawdown(path),
    r1m: +cover(21).toFixed(2), r3m: +cover(63).toFixed(2), r6m: +cover(126).toFixed(2), r12m: +cover(252).toFixed(2),
  };
  if (liquidSet.has(s.sym)) {
    const w = weekly(s).slice(-(WEEKS + 1));
    const wr = [];
    for (let i = 1; i < w.length; i++) wr.push(+(w[i].c / w[i - 1].c - 1).toFixed(4));
    // a week with a corporate-action day is not usable
    const bad = new Set(); const weekOfDay = new Map(s.t.map((ts, i) => [i, weekKey(istDay(ts))]));
    for (let i = 1; i < s.c.length; i++) if (Math.abs(s.c[i] / s.c[i - 1] - 1) > JUMP) bad.add(weekOfDay.get(i));
    const weeksLbl = w.slice(1).map((x) => x.d);
    rec.weekly = wr.map((v, i) => (bad.has(weekKey(weeksLbl[i])) ? null : v));
    rec.weeklySd = +(A.sd(rec.weekly.filter((v) => v != null)) || 0).toFixed(5) || null;
    if (!out.weeks.length) out.weeks = weeksLbl;
  }
  out.stocks[s.sym] = rec;
  dailyBySym.set(s.sym, { rd, sector });
  if (!out.asOf || (days.length && days[days.length - 1] > out.asOf)) out.asOf = days[days.length - 1] || out.asOf;
}

// Nifty figures
{
  const path = [1]; niftyR.forEach((v) => path.push(path[path.length - 1] * (1 + (v == null ? 0 : v))));
  const cover = (n) => A.cumReturn(niftyR.slice(-n).map((v) => (v == null ? 0 : v)));
  out.nifty = { vol: A.annualVol(niftyR.filter((v) => v != null)), mdd: A.maxDrawdown(path), r3m: +cover(63).toFixed(2), r12m: +cover(252).toFixed(2) };
}

// sector trails: equal-weight index of the day's returns, sampled at week ends, against the Nifty
const sectors = new Map();
for (const [sym, { sector }] of dailyBySym) { if (!sectors.has(sector)) sectors.set(sector, []); sectors.get(sector).push(sym); }
const dayList = niftyDays;
for (const [name, syms] of sectors) {
  if (name === "Unknown" || syms.length < 3) continue;
  const lvl = [1];
  for (const d of dayList) {
    const vals = syms.map((sy) => dailyBySym.get(sy).rd.get(d)).filter((v) => v != null);
    lvl.push(lvl[lvl.length - 1] * (1 + (vals.length >= 3 ? A.mean(vals) : 0)));
  }
  // week ends for the trail
  const idx = []; let lastWk = null;
  dayList.forEach((d, i) => { const wk = weekKey(d); if (wk !== lastWk) { idx.push(i); lastWk = wk; } });
  const ends = idx.map((i) => i + 1);   // index into lvl (lvl[0] is the base)
  const pick = (arr) => ends.map((e) => arr[e]);
  const sLvl = pick(lvl).slice(-TRAIL), nLvl = pick(niftyLevels()).slice(-TRAIL);   // one point per week, the same length as the dates
  const trailDates = idx.map((i) => dayList[i]).slice(-TRAIL);
  const secR = syms.map((sy) => { const x = dailyBySym.get(sy).rd; return dayList.map((d) => x.get(d) ?? null); });
  const meanRet = dayList.map((_, i) => { const v = secR.map((row) => row[i]).filter((x) => x != null); return v.length >= 3 ? A.mean(v) : null; });
  out.sectors[name] = {
    n: syms.length,
    vol: A.annualVol(meanRet.filter((v) => v != null)),
    r3m: +A.cumReturn(meanRet.slice(-63).map((v) => (v == null ? 0 : v))).toFixed(2),
    r12m: +A.cumReturn(meanRet.map((v) => (v == null ? 0 : v))).toFixed(2),
    trailDates, trail: sLvl.length === nLvl.length && sLvl.length ? A.trail(sLvl, nLvl) : [],
  };
}
function niftyLevels() { const l = [1]; for (const v of niftyR) l.push(l[l.length - 1] * (1 + (v == null ? 0 : v))); return l; }

// month-end closes for the benchmark comparison: the last 61 months, Nifty and the weekly-history stocks
{
  const monthEnd = (ser) => { const m = new Map(); ser.t.forEach((ts, i) => m.set(istDay(ts).slice(0, 7), ser.c[i])); return m; };
  const nm = monthEnd(nseg);
  const months = [...nm.keys()].sort().slice(-61);
  const stocksM = {};
  for (const s2 of stocks) if (liquidSet.has(s2.sym)) { const m = monthEnd(s2); stocksM[s2.sym] = months.map((k) => (m.has(k) ? +m.get(k).toFixed(2) : null)); }
  out.monthly = { months, nifty: months.map((k) => +nm.get(k).toFixed(2)), stocks: stocksM };
}
out.note = "Figures from the stored history over the last 252 sessions. Beta is against the Nifty 50. Weekly returns are for the 300 most liquid stocks. Educational only.";
out.at = new Date().toISOString();
writeFileSync(OUT, JSON.stringify(out));
console.log(`stocks ${Object.keys(out.stocks).length}, weekly history ${out.liquidCount}, sectors ${Object.keys(out.sectors).length}, as of ${out.asOf}`);
