// Two custom strategy tests on the stored history, with the filters you asked for, against a 0.30% round-trip cost hurdle.
//   T1  RSI(2) pullback, original rule (uptrend above 200 SMA, exit above 5 SMA, 10-day time stop, 3 ATR stop),
//       restricted to the top 100 stocks by trailing 60-day turnover, RSI(2) < 5, and only when Nifty 50 > its 200 SMA.
//   T2  50-day breakout (close above the prior 50-day high), with price above 200 SMA, Nifty 50 above 200 SMA,
//       20-day turnover at least Rs 20 crore, exit when close falls below the prior 20-day low (trailing exit).
// Each test has a baseline without the filters, so the effect of the filters is visible.
// Note: Nifty 100 and F&O membership are not in the stored data. "Top 100 by turnover" is the stand-in, recomputed each day.
import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { indicators, runStrategy, splitTrades, statsOf, wilson, meanP, COST_PCT } from "./strategy_core.mjs";

const ROOT = new URL("../", import.meta.url);
const HIST = new URL("history/", ROOT);
const COST = COST_PCT;                      // 0.30 round trip
const TURN_MIN = 2e8;                       // Rs 20 crore
const TOP_N = 100;

const istDay = (ts) => new Date(ts * 1000 + 19800000).toISOString().slice(0, 10);
const sma = (a, n) => { const o = new Array(a.length).fill(null); let s = 0; for (let i = 0; i < a.length; i++) { s += a[i]; if (i >= n) s -= a[i - n]; if (i >= n - 1) o[i] = s / n; } return o; };
const rollMean = (a, n) => { const o = new Array(a.length).fill(null); let s = 0; for (let i = 0; i < a.length; i++) { s += a[i]; if (i >= n) s -= a[i - n]; if (i >= n - 1) o[i] = s / n; } return o; };
const priorMax = (a, n) => { const o = new Array(a.length).fill(null); for (let i = n; i < a.length; i++) { let m = -Infinity; for (let k = i - n; k < i; k++) m = Math.max(m, a[k]); o[i] = m; } return o; };
const priorMin = (a, n) => { const o = new Array(a.length).fill(null); for (let i = n; i < a.length; i++) { let m = Infinity; for (let k = i - n; k < i; k++) m = Math.min(m, a[k]); o[i] = m; } return o; };

// Stored prices are not adjusted for splits, bonus issues or demergers. A one-day move beyond 35% is treated as a
// corporate action, not a trade: the series is cut there and each continuous piece is tested on its own.
const JUMP = 0.35, MIN_SEG = 400;
let JUMPS = 0;
function readStock(file) {
  try {
    const j = JSON.parse(gunzipSync(readFileSync(file)).toString());
    const b = j.bars; if (!b || !b.c || b.c.length < MIN_SEG) return null;
    const keep = b.c.map((_, i) => i).filter((i) => b.c[i] > 0 && b.o[i] > 0 && b.h[i] > 0 && b.l[i] > 0 && (i === 0 || b.t[i] > b.t[i - 1]));
    const p = (a) => keep.map((i) => a[i]);
    const full = { sym: String(j.sym || "").toUpperCase(), t: p(b.t), o: p(b.o), h: p(b.h), l: p(b.l), c: p(b.c), v: p(b.v || b.c) };
    return cutAtJumps(full);
  } catch (e) { return null; }
}
// Returns an array of continuous segments (each with at least MIN_SEG bars).
function cutAtJumps(f) {
  const cuts = [0];
  for (let i = 1; i < f.c.length; i++) {
    const r = Math.max(Math.abs(f.c[i] / f.c[i - 1] - 1), Math.abs(f.o[i] / f.c[i - 1] - 1));
    if (r > JUMP) { cuts.push(i); JUMPS++; }
  }
  cuts.push(f.c.length);
  const segs = [];
  for (let k = 0; k + 1 < cuts.length; k++) {
    const a = cuts[k], z = cuts[k + 1];
    if (z - a < MIN_SEG) continue;
    const sl = (arr) => arr.slice(a, z);
    segs.push({ sym: f.sym, t: sl(f.t), o: sl(f.o), h: sl(f.h), l: sl(f.l), c: sl(f.c), v: sl(f.v) });
  }
  return segs;
}
function listStocks(dir, acc = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) { if (!/^(bhav|daily|I)$/i.test(e.name)) listStocks(new URL(e.name + "/", dir), acc); }
    else if (e.name.endsWith(".json.gz") && !e.name.startsWith("IDX_")) acc.push(new URL(e.name, dir).pathname);
  }
  return acc;
}

// ---- Nifty 50 regime: close above its 200-day average, by date ----
const niftySegs = existsSync(new URL("I/IDX_NSEI.json.gz", HIST)) ? readStock(new URL("I/IDX_NSEI.json.gz", HIST).pathname) : null;
const nifty = niftySegs && niftySegs.length ? niftySegs.reduce((a, b) => (b.c.length > a.c.length ? b : a)) : null;
if (!nifty) { console.log("Nifty 50 series not found in history/I/IDX_NSEI.json.gz"); process.exit(1); }
const nS = sma(nifty.c, 200);
const regimeOn = new Map(nifty.t.map((t, i) => [istDay(t), nS[i] != null && nifty.c[i] > nS[i]]));

// ---- load all stocks, and the trailing 60-day turnover for the top-100 stand-in ----
const stocks = listStocks(HIST).flatMap((f) => readStock(f) || []);
const prep = stocks.map((b) => {
  const days = b.t.map(istDay);
  const turn = b.c.map((c, i) => c * b.v[i]);
  return { b, days, turn60: rollMean(turn, 60), turn20: rollMean(turn, 20) };
});
const topByDay = new Map();   // day -> Set of symbols in the top 100 by trailing 60-day turnover that day
{
  const byDay = new Map();
  for (const p of prep) p.days.forEach((d, i) => { if (p.turn60[i] == null) return; if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push([p.turn60[i], p.b.sym]); });
  for (const [d, arr] of byDay) { arr.sort((a, b) => b[0] - a[0]); topByDay.set(d, new Set(arr.slice(0, TOP_N).map((x) => x[1]))); }
}

// ---- strategies, built per stock ----
function buildTests(p) {
  const { b, days, turn20 } = p;
  const x = indicators(b);
  const hh50 = priorMax(b.h, 50), ll20 = priorMin(b.l, 20);
  const inTop = (i) => topByDay.get(days[i]) && topByDay.get(days[i]).has(b.sym);
  const regime = (i) => regimeOn.get(days[i]) === true;
  const pullbackExit = (xx, i) => xx.c[i] > xx.sma5[i];
  return {
    t1_base: { id: "t1_base", entry: (xx, i) => xx.c[i] > xx.sma200[i] && xx.rsi2[i] < 10, exit: pullbackExit, maxHold: 10, stopAtr: 3 },
    t1_filtered: { id: "t1_filtered", entry: (xx, i) => xx.c[i] > xx.sma200[i] && xx.rsi2[i] < 5 && regime(i) && inTop(i), exit: pullbackExit, maxHold: 10, stopAtr: 3 },
    t2_base: { id: "t2_base", entry: (xx, i) => b.c[i] > hh50[i], exit: (xx, i) => b.c[i] < ll20[i] },
    t2_filtered: { id: "t2_filtered", entry: (xx, i) => b.c[i] > hh50[i] && b.c[i] > xx.sma200[i] && regime(i) && turn20[i] != null && turn20[i] >= TURN_MIN, exit: (xx, i) => b.c[i] < ll20[i] },
    _x: x,
  };
}

const results = {};
const yearOf = (t) => new Date(t * 1000 + 19800000).getUTCFullYear();
for (const p of prep) {
  const tests = buildTests(p);
  for (const key of ["t1_base", "t1_filtered", "t2_base", "t2_filtered"]) {
    const S = tests[key];
    const tr = runStrategy(p.b, S, COST, tests._x);
    const sp = splitTrades(tr, p.b);
    const r = (results[key] ||= { is: [], oos: [], all: [] });
    r.all.push(...tr.map((t) => ({ ...t, sym: p.b.sym })));
    r.is.push(...sp.is); r.oos.push(...sp.oos);
  }
}

// ---- summaries ----
function summary(trades) {
  const s = statsOf(trades);
  const sorted = trades.slice().sort((a, b) => a.entryT - b.entryT);
  let eq = 1, peak = 1, dd = 0;
  for (const t of sorted) { eq *= 1 + t.net / 100; peak = Math.max(peak, eq); dd = Math.min(dd, eq / peak - 1); }
  const gross = trades.map((t) => t.net + COST);
  const perYear = {};
  for (const t of trades) { const y = yearOf(t.entryT); (perYear[y] ||= []).push(t.net); }
  const years = Object.entries(perYear).sort(([a], [b]) => a - b).map(([y, v]) => ({ year: +y, trades: v.length, winRate: +(v.filter((x) => x > 0).length / v.length).toFixed(3), avgNetPct: +(v.reduce((a, x) => a + x, 0) / v.length).toFixed(2) }));
  return {
    trades: s.n, winRate: s.winRate, winLo: s.winLo, winHi: s.winHi,
    expectancyNetPct: s.avgPct, medianNetPct: s.medianPct,
    avgGrossPct: trades.length ? +(gross.reduce((a, x) => a + x, 0) / trades.length).toFixed(2) : null,
    profitFactor: s.profitFactor, avgHoldDays: s.avgDays,
    // compounded return and drawdown are left out: chaining trades from many stocks in sequence is not a portfolio
    // result. A portfolio simulation (equal-weight, capital-limited) is the right test for those figures.
    pValue: s.p, years,
  };
}
const RUNS = {
  t1_base: "T1 baseline: RSI(2) < 10, uptrend, original exits",
  t1_filtered: "T1 filtered: RSI(2) < 5, top-100 turnover, Nifty above 200 SMA",
  t2_base: "T2 baseline: 50-day breakout, 20-day low exit",
  t2_filtered: "T2 filtered: + price above 200 SMA, Nifty above 200 SMA, turnover ≥ Rs 20 cr",
};
const out = { at: new Date().toISOString(), stocks: new Set(stocks.map((x) => x.sym)).size, segments: stocks.length, corporateActionCuts: JUMPS, jumpThresholdPct: JUMP * 100, costPct: COST, turnoverMinRs: TURN_MIN, topN: TOP_N, nifty50Days: nifty.t.length, tests: {} };
for (const [key, label] of Object.entries(RUNS)) {
  const r = results[key];
  const is = summary(r.is), oos = summary(r.oos), all = summary(r.all);
  out.tests[key] = { label, allPeriod: all, inSample: is, outOfSample: oos,
    hurdle: { costPct: COST, netPositive: all.expectancyNetPct != null && all.expectancyNetPct > 0 } };
}
// Transparency: the largest individual trades in each test, so any data problem is visible in the output.
for (const key of Object.keys(RUNS)) {
  const top = results[key].all.slice().sort((a, b) => b.net - a.net).slice(0, 5)
    .map((t) => ({ sym: t.sym, entry: istDay(t.entryT), exit: istDay(t.exitT), entryPx: +t.entryPx.toFixed(2), exitPx: +t.exitPx.toFixed(2), netPct: +t.net.toFixed(1), days: t.days }));
  out.tests[key].topTrades = top;
}
writeFileSync(new URL("public/custom-tests.json", ROOT), JSON.stringify(out, null, 1));
for (const [key, t] of Object.entries(out.tests)) {
  const a = t.allPeriod;
  console.log(`${key.padEnd(12)} trades ${a.trades}  win ${(a.winRate * 100).toFixed(1)}% (95% range ${(a.winLo * 100).toFixed(0)}-${(a.winHi * 100).toFixed(0)}%)  net expectancy ${a.expectancyNetPct}%  gross ${a.avgGrossPct}%  OOS expectancy ${t.outOfSample.expectancyNetPct}%  OOS win ${t.outOfSample.winRate != null ? (t.outOfSample.winRate * 100).toFixed(1) + "%" : "-"}  p ${a.pValue}`);
}
