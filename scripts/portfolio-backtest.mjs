// Batch B: tests the portfolio rules this app uses for Buy, Hold, Trim and Exit, over history.
//   node scripts/portfolio-backtest.mjs     -> writes public/portfolio-backtest.json (needs internet)
// The engine (runBacktest) is pure and is imported by test/test_portfolio_backtest.mjs.
//
// What is tested, and what is not:
//   TESTED (trend and chart only, computed point-in-time with public/engine.js on the history up to each decision):
//     SELL ALL  : weekly AND monthly trend down (the trend-based EXIT rule in the README).
//     TRIM 1/3  : weekly trend down AND top-reversal grade A or B (the REDUCE rule in myx.js).
//     BUY       : weekly AND monthly trend up, strongest six-month return first (a point-in-time stand-in for "healthy").
//     HOLD      : anything else.
//   NOT TESTED: business score, results warnings, valuation, sector caps and the target-weight tiers. The app keeps only
//     today's fundamentals, not past ones, so these cannot be replayed honestly. The report says so.
//
// Timing: decisions are taken every `rebalanceEvery` trading days using only data up to that day. Each decision is
// carried out at the close of the NEXT decision day. Costs are charged on every buy and sell.
import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { existingFileFor, fileFor, findMisplaced, legacyFileFor, loadProgress } from "./fetch_history.mjs";
import { pathToFileURL } from "node:url";
import "../public/engine.js";

export const DEFAULTS = {
  maxPositions: 20,
  rebalanceEvery: 5,      // trading days between decisions (about one week)
  warmup: 260,            // bars needed before the first decision (about one year: the monthly trend needs it)
  costs: { buyBps: 20, sellBps: 30 },   // assumptions: brokerage, STT, exchange fees, slippage. Set your own.
  costMultiplier: 1,
  riskFree: 0.065,
  trimFraction: 1 / 3,
  // Guards. 0 or false switches one off.
  minTradedValue: 5e7,    // buy only if the median daily traded value over 60 days is at least Rs 5 crore
  minPrice: 20,           // buy only at Rs 20 or more
  marketFilter: true,     // no new buys while the Nifty is below its 200-day average
  rankBy: "smooth",       // buy the steadiest risers first (six-month return divided by daily volatility)
  delistHaircut: 0.5,     // share of the last price lost when a holding delists
  stopPct: 25,            // sell all when the close is this far below the highest close since buying
};

// Pure rule. dirs: { W, M } trend directions from -2 (strong down) to +2 (strong up). bear: top-reversal grade or "".
export function decide({ held, dirs, bear, offPeak = 0, stopPct = 0 }) {
  if (held) {
    if (stopPct > 0 && offPeak * 100 >= stopPct) return "SELL_ALL";
    if (dirs.W <= -1 && dirs.M <= -1) return "SELL_ALL";
    if (dirs.W <= -1 && (bear === "A" || bear === "B")) return "TRIM";
    return "HOLD";
  }
  if (dirs.W >= 1 && dirs.M >= 1) return "BUY";
  return "NONE";
}

export function metrics(eq, dates, rf) {
  if (!eq || eq.length < 3) return null;
  const years = (Date.parse(dates.at(-1)) - Date.parse(dates[0])) / (365.25 * 864e5);
  const rets = []; for (let i = 1; i < eq.length; i++) rets.push(eq[i] / eq[i - 1] - 1);
  const m = rets.reduce((a, b) => a + b, 0) / rets.length;
  const sd = Math.sqrt(rets.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, rets.length - 1));
  const vol = sd * Math.sqrt(252);
  const cagr = years > 0 ? Math.pow(eq.at(-1) / eq[0], 1 / years) - 1 : 0;
  let pk = -Infinity, dd = 0; for (const v of eq) { pk = Math.max(pk, v); dd = Math.min(dd, v / pk - 1); }
  return {
    totalReturnPct: +((eq.at(-1) / eq[0] - 1) * 100).toFixed(1),
    cagrPct: +(cagr * 100).toFixed(2),
    volPct: +(vol * 100).toFixed(2),
    sharpe: vol > 0 ? +((cagr - rf) / vol).toFixed(2) : null,
    maxDrawdownPct: +(dd * 100).toFixed(1),
    years: +years.toFixed(2),
  };
}

// Can a stock be bought on bar b? Uses only bars up to b.
export function tradable(S, b, o) {
  if (o.minPrice && S.c[b] < o.minPrice) return false;
  if (!o.minTradedValue) return true;
  const v = []; for (let i = Math.max(0, b - 59); i <= b; i++) v.push(S.c[i] * S.v[i]);
  v.sort((x, y) => x - y);
  return v[v.length >> 1] >= o.minTradedValue;
}
// Standard deviation of daily returns over the last 120 bars up to b (used to rank steady risers first).
export function steadiness(c, b) {
  const r = []; for (let i = Math.max(1, b - 119); i <= b; i++) r.push(c[i] / c[i - 1] - 1);
  const m = r.reduce((a, x) => a + x, 0) / Math.max(1, r.length);
  return Math.sqrt(r.reduce((a, x) => a + (x - m) ** 2, 0) / Math.max(1, r.length)) || 1;
}
// True when the Nifty's close on day d is at or above its 200-day average.
export function marketOk(closes, d) {
  const from = Math.max(0, d - 199); let sum = 0;
  for (let i = from; i <= d; i++) sum += closes[i];
  return closes[d] >= sum / (d - from + 1);
}

// The chart reading of a stock on a given bar does not depend on costs or on what the book holds, so it is worked out once
// per input and reused by the cost-sensitivity reruns (analyse() runs the strategy four times). Same numbers, a quarter of the time.
const READINGS = new WeakMap();

// stocks: { SYM: { t:[unix seconds], o, h, l, c, v } } (each sorted, own history). bench: { t, c } for the Nifty.
// Trading days are the Nifty's days. A stock acts only on a day it has a close.
export function runBacktest(input, options = {}) {
  const o = { ...DEFAULTS, ...options, costs: { ...DEFAULTS.costs, ...(options.costs || {}) } };
  const day = (ts) => new Date(ts * 1000).toISOString().slice(0, 10);
  const dates = input.bench.t.map(day);
  const n = dates.length;
  const buyCost = (o.costs.buyBps * o.costMultiplier) / 1e4, sellCost = (o.costs.sellBps * o.costMultiplier) / 1e4;

  // per stock: index of each master day -> its own bar, and forward-filled close for valuation
  const syms = Object.keys(input.stocks).sort();
  const barOf = {}, fwd = {};
  for (const s of syms) {
    const S = input.stocks[s], m = new Map();
    S.t.forEach((ts, i) => m.set(day(ts), i));
    barOf[s] = dates.map((d) => (m.has(d) ? m.get(d) : null));
    const f = new Array(n).fill(null); let last = null;
    for (let i = 0; i < n; i++) { const b = barOf[s][i]; if (b != null) last = S.c[b]; f[i] = last; }
    fwd[s] = f;
  }

  const benchFwd = []; { let last = null; for (let i = 0; i < n; i++) { if (input.bench.c[i] != null) last = input.bench.c[i]; benchFwd.push(last); } }
  const decisionDays = []; for (let d = o.warmup; d < n; d += o.rebalanceEvery) decisionDays.push(d);
  const startDay = decisionDays[0] ?? n;

  let cash = 100;
  const pos = new Map();        // sym -> { shares, buyPrice, buyDay, peak }
  let pending = [];             // decided at the previous decision day
  const trades = [], counts = { SELL_ALL: 0, TRIM: 0, BUY: 0, HOLD: 0, NONE: 0 };
  const equity = new Array(n).fill(null), held = new Array(n).fill(0);
  let turnover = 0;
  let costPaid = 0;                  // every buy and sell cost, in the same units as equity
  const cumCost = new Array(n).fill(0);

  const mark = (i) => { let v = cash; for (const [s, p] of pos) v += p.shares * (fwd[s][i] ?? p.buyPrice); return v; };

  const decisionSet = new Set(decisionDays);
  for (let d = 0; d < n; d++) {
    if (decisionSet.has(d)) {
    // 1. carry out last decision's orders at today's close
    for (const ord of pending) {
      const b = barOf[ord.sym][d]; if (b == null) continue;
      const px = input.stocks[ord.sym].c[b];
      if (ord.kind === "SELL_ALL" || ord.kind === "TRIM") {
        const p = pos.get(ord.sym); if (!p) continue;
        const sh = ord.kind === "SELL_ALL" ? p.shares : p.shares * o.trimFraction;
        cash += sh * px * (1 - sellCost); turnover += sh * px; costPaid += sh * px * sellCost;
        trades.push({ sym: ord.sym, buyDate: dates[p.buyDay], sellDate: dates[d], kind: ord.kind, ret: +(((px * (1 - sellCost)) / (p.buyPrice * (1 + buyCost)) - 1) * 100).toFixed(2), days: d - p.buyDay });
        if (ord.kind === "SELL_ALL") pos.delete(ord.sym); else p.shares -= sh;
      }
    }
    const buys = pending.filter((x) => x.kind === "BUY");
    for (const ord of buys) {
      if (pos.size >= o.maxPositions || pos.has(ord.sym)) continue;
      const b = barOf[ord.sym][d]; if (b == null) continue;
      const px = input.stocks[ord.sym].c[b];
      const slot = mark(d) / o.maxPositions, spend = Math.min(cash, slot);
      const sh = spend / (px * (1 + buyCost)); if (!(sh > 0)) continue;
      cash -= sh * px * (1 + buyCost); turnover += sh * px; costPaid += sh * px * buyCost;
      pos.set(ord.sym, { shares: sh, buyPrice: px, buyDay: d, peak: px });
    }
    pending = [];

    // 2. decide for the next period, using only history up to today
    const cands = [];
    for (const s of syms) {
      const b = barOf[s][d]; if (b == null) continue;
      const prefix = (k) => ({ t: input.stocks[s].t.slice(0, k), o: input.stocks[s].o.slice(0, k), h: input.stocks[s].h.slice(0, k), l: input.stocks[s].l.slice(0, k), c: input.stocks[s].c.slice(0, k), v: input.stocks[s].v.slice(0, k) });
      if (b + 1 < o.warmup) continue;
      const isHeld = pos.has(s);
      // A stock that is not held and cannot be bought needs no chart reading.
      if (!isHeld && !tradable(input.stocks[s], b, o)) continue;
      let memo = READINGS.get(input); if (!memo) READINGS.set(input, (memo = new Map()));
      const key = s + ":" + b;
      let rd = memo.get(key);
      if (rd === undefined) {
        const a = globalThis.Engine.analyse(prefix(b + 1));
        rd = a && a.ctx ? { dirs: { W: a.ctx.dirs.W, M: a.ctx.dirs.M }, bear: (a.rev && a.rev.bear && a.rev.bear.grade) || "", ret6m: a.ret6m ?? -Infinity } : null;
        memo.set(key, rd);
      }
      if (!rd) continue;
      const dirs = rd.dirs, bear = rd.bear;
      let offPeak = 0;
      if (isHeld) { const p = pos.get(s), c = input.stocks[s].c[b]; p.peak = Math.max(p.peak, c); offPeak = 1 - c / p.peak; }
      const k = decide({ held: isHeld, dirs, bear, offPeak, stopPct: o.stopPct });
      counts[k]++;
      if (k === "SELL_ALL" || k === "TRIM") pending.push({ kind: k, sym: s });
      if (k === "BUY") cands.push({ sym: s, ret6m: o.rankBy === "smooth" ? rd.ret6m / steadiness(input.stocks[s].c, b) : rd.ret6m });
    }
    cands.sort((x, y) => y.ret6m - x.ret6m || (x.sym < y.sym ? -1 : 1));
    const open = !o.marketFilter || marketOk(benchFwd, d);
    const slots = open ? Math.max(0, o.maxPositions - pos.size) : 0;
    for (const c of cands.slice(0, slots)) pending.push({ kind: "BUY", sym: c.sym });
    }
    // A delisted holding is sold after its last trading day, at half the last price (an assumption).
    for (const [s, p] of pos) {
      const S = input.stocks[s];
      if (!S.delisted || day(S.t.at(-1)) >= dates[d]) continue;
      const px = S.c.at(-1) * (1 - o.delistHaircut);
      cash += p.shares * px * (1 - sellCost);
      trades.push({ sym: s, buyDate: dates[p.buyDay], sellDate: dates[d], kind: "DELISTED", ret: +(((px * (1 - sellCost)) / (p.buyPrice * (1 + buyCost)) - 1) * 100).toFixed(2), days: d - p.buyDay });
      pos.delete(s);
    }
    // mark the book at the end of this day, using the positions held on this day only
    if (d >= startDay) { equity[d] = mark(d); held[d] = pos.size; cumCost[d] = costPaid; }
  }

  // open positions are marked at the end (shown, not hidden)
  for (const [s, p] of pos) trades.push({ sym: s, buyDate: dates[p.buyDay], sellDate: dates[n - 1] + " (open, marked)", kind: "OPEN", ret: +(((fwd[s][n - 1] ?? p.buyPrice) * (1 - sellCost) / (p.buyPrice * (1 + buyCost)) - 1) * 100).toFixed(2), days: (n - 1) - p.buyDay });

  const eqDays = dates.slice(startDay), eqSlice = equity.slice(startDay);
  // Cost drag inside ONE run: the same trades with the costs added back to cash. Exact for this run, and
  // unaffected by how cost changes the path of later trades (which is what breaks the cost sensitivity rows).
  const grossSlice = eqSlice.map((e, i) => e + cumCost[startDay + i]);
  const netSum = metrics(eqSlice, eqDays, o.riskFree), grossSum = metrics(grossSlice, eqDays, o.riskFree);
  const yrsCost = netSum?.years || 1, avgEqCost = eqSlice.reduce((a, b) => a + b, 0) / Math.max(1, eqSlice.length);
  const costsOut = {
    paidTotal: +costPaid.toFixed(2),
    paidPerYearPctOfEquity: +((costPaid / Math.max(1e-9, avgEqCost)) / Math.max(1e-9, yrsCost) * 100).toFixed(2),
    netCagrPct: netSum?.cagrPct ?? null,
    grossCagrPct: grossSum?.cagrPct ?? null,
    dragPts: netSum && grossSum ? +(grossSum.cagrPct - netSum.cagrPct).toFixed(2) : null,
  };
  const wins = trades.filter((t) => t.ret > 0).length;
  const yrs = metrics(eqSlice, eqDays, o.riskFree)?.years || 1;
  const avgEq = eqSlice.reduce((a, b) => a + b, 0) / Math.max(1, eqSlice.length);
  return {
    dates: eqDays, equity: eqSlice, equityFull: equity, startDay,
    summary: metrics(eqSlice, eqDays, o.riskFree),
    costs: costsOut,
    trades: { count: trades.length, winRatePct: trades.length ? +((wins / trades.length) * 100).toFixed(1) : null, avgReturnPct: trades.length ? +(trades.reduce((a, t) => a + t.ret, 0) / trades.length).toFixed(2) : null, avgDays: trades.length ? Math.round(trades.reduce((a, t) => a + t.days, 0) / trades.length) : null },
    exposurePct: +(held.slice(startDay).filter((x) => x > 0).length / Math.max(1, eqSlice.length) * 100).toFixed(1),
    maxConcurrent: Math.max(0, ...held.slice(startDay)),
    turnoverXEquityPerYear: +((turnover / Math.max(1e-9, avgEq)) / Math.max(1e-9, yrs)).toFixed(2),
    ruleCounts: counts,
    tradeLog: trades,
  };
}

function bench(input, startDay, rf) {
  const day = (ts) => new Date(ts * 1000).toISOString().slice(0, 10);
  const dates = input.bench.t.map(day), eq = []; let base = null, last = null;
  for (let i = startDay; i < dates.length; i++) { if (input.bench.c[i] != null) { last = input.bench.c[i]; base = base ?? last; } if (last != null && base) eq.push(last / base * 100); }
  return metrics(eq, dates.slice(startDay, startDay + eq.length), rf);
}
function equalWeight(input, startDay, rf) {
  const day = (ts) => new Date(ts * 1000).toISOString().slice(0, 10);
  const dates = input.bench.t.map(day), n = dates.length;
  const syms = Object.keys(input.stocks);
  const fwd = {}; const base = {};
  for (const s of syms) {
    const S = input.stocks[s], m = new Map(); S.t.forEach((ts, i) => m.set(day(ts), i));
    const f = new Array(n).fill(null); let last = null;
    for (let i = 0; i < n; i++) { const j = m.get(dates[i]); if (j != null) last = S.c[j]; f[i] = last; }
    fwd[s] = f; if (f[startDay] != null) base[s] = f[startDay];
  }
  const use = Object.keys(base); if (!use.length) return null;
  const eq = [];
  for (let i = startDay; i < n; i++) { let v = 0, k = 0; for (const s of use) if (fwd[s][i] != null) { v += fwd[s][i] / base[s]; k++; } if (k) eq.push(v / use.length * 100); }
  return metrics(eq, dates.slice(startDay, startDay + eq.length), rf);
}

export function analyse(input, options = {}) {
  const o = { ...DEFAULTS, ...options };
  const full = runBacktest(input, o);
  const cut = Math.floor(full.equity.length * 0.6);
  const sens = [0, 1, 2].map((m) => { const r = runBacktest(input, { ...o, costMultiplier: m }); return { costMultiplier: m, cagrPct: r.summary?.cagrPct ?? null, sharpe: r.summary?.sharpe ?? null, maxDrawdownPct: r.summary?.maxDrawdownPct ?? null }; });
  return {
    period: { from: full.dates[0], to: full.dates.at(-1), years: full.summary?.years ?? null },
    assumptions: { maxPositions: o.maxPositions, rebalanceEveryTradingDays: o.rebalanceEvery, warmupBars: o.warmup, costs: o.costs, costMultiplier: o.costMultiplier, guards: { minTradedValue: o.minTradedValue, minPrice: o.minPrice, marketFilter: o.marketFilter, stopPct: o.stopPct, rankBy: o.rankBy }, timing: "decide on day t using history up to t; trade at the close of the next decision day" },
    strategy: { ...full.summary, ...full.trades, exposurePct: full.exposurePct, maxConcurrent: full.maxConcurrent, turnoverXEquityPerYear: full.turnoverXEquityPerYear, costs: full.costs },
    ruleCounts: full.ruleCounts,
    nifty: bench(input, full.startDay, o.riskFree),
    equalWeightHold: equalWeight(input, full.startDay, o.riskFree),
    outOfSampleSplit: { note: "The guards were chosen after seeing this history, so the later 40% is not an untouched test. Both parts are shown to check that the result does not rest on one period.", first60: metrics(full.equity.slice(0, cut), full.dates.slice(0, cut), o.riskFree), last40: metrics(full.equity.slice(cut), full.dates.slice(cut), o.riskFree) },
    costSensitivity: sens,
    costSensitivityNote: "Each row reruns the whole strategy at that cost level. A cost changes which buys are possible (cash runs out sooner), so each row is a different path and the rows need not be in order. Use strategy.costs.dragPts for the cost effect within one run.",
    recentTrades: full.tradeLog.slice(-20),
    caveats: [
      "Only trend and chart rules are tested. Business score, results warnings, valuation, sector caps and target-weight tiers are not, because past snapshots of fundamentals were not kept.",
      "Survivorship bias: the stock list is today's list. Companies that failed or left the index are missing, which flatters the results.",
      "Decisions are weekly (every five trading days) and trades are carried out at the next decision day's close, so results will differ from daily trading.",
      "Trims and sells follow the rules, not a judgement of news or results. Real costs, taxes and slippage vary.",
      "The guards (liquidity, price floor, market filter, stop) were added after seeing the earlier result on this same history, so treat the improvement as optimistic.",
      "The yearly return depends on which day the weekly decisions fall, and several rule variants were tried on this history. Expect less in future.",
      "Past results do not predict future results. Use this to see how the rules behaved, not as a forecast.",
    ],
  };
}

// ---------- CLI: fetches prices from Yahoo (needs internet) ----------
const UA = { "user-agent": "Mozilla/5.0 (compatible; DalalLens/1.0)" };
async function bars(sym) {
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(`https://query${1 + (i % 2)}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=10y&interval=1d`, { headers: UA, signal: AbortSignal.timeout(25000) });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error("HTTP " + r.status);
      const x = (await r.json())?.chart?.result?.[0];
      if (!x || !x.timestamp) return null;
      const q = x.indicators.quote[0], keep = x.timestamp.map((_, k) => k).filter((k) => q.close[k] > 0);
      const pick = (a) => keep.map((k) => a[k]);
      return { t: pick(x.timestamp), o: pick(q.open), h: pick(q.high), l: pick(q.low), c: pick(q.close), v: pick(q.volume).map((x) => x || 0) };
    } catch { await new Promise((z) => setTimeout(z, 1000 * (i + 1))); }
  }
  return null;
}
// Raw exchange prices are not adjusted. An overnight fall that matches a split or bonus ratio is scaled out. Any
// overnight rise above 35% is scaled out too (consolidations, relistings), so no unexplained jump earns money.
// Other falls are kept as real losses.
const RATIOS = [1 / 10, 1 / 5, 1 / 4, 1 / 3, 2 / 5, 1 / 2, 3 / 5, 2 / 3];
export function adjustBars(rows, tally = { adjusted: 0 }) {
  const out = { t: [], o: [], h: [], l: [], c: [], v: [] };
  let f = 1;
  for (let i = rows.length - 1; i >= 0; i--) {
    const [d, o, h, l, c, v] = rows[i];
    out.t.push(Date.parse(d) / 1000); out.o.push(o * f); out.h.push(h * f); out.l.push(l * f); out.c.push(c * f); out.v.push(v / f);
    if (i > 0) {
      const gap = o / rows[i - 1][4];
      const r = gap > 1.35 ? gap : gap < 0.75 ? RATIOS.find((x) => Math.abs(gap / x - 1) < 0.06) : null;
      if (r) { f *= r; tally.adjusted++; }
    }
  }
  for (const k of Object.keys(out)) out[k].reverse();
  return out;
}
// Company shares have ISINs starting INE (funds and ETFs start INF). The first nine characters stay the same
// through a rename or a face-value split, so they identify the company.
export const companyKey = (isin) => (/^INE/.test(isin || "") ? isin.slice(0, 9) : "");
const safeName = (sym) => sym.replace(/[^A-Za-z0-9_-]/g, (c) => "_" + c.charCodeAt(0).toString(16));
export async function loadDelisted(stocks, root = "history") {
  const info = { added: 0, adjusted: 0, renamed: 0, funds: 0, needsRefetch: false };
  let index = {};
  try { index = JSON.parse(await readFile(`${root}/bhav_index.json`, "utf8")).index; } catch { return info; }
  if (!Object.values(index).some((x) => x.isin)) { info.needsRefetch = true; return info; }
  const groups = new Map();
  for (const [sym, x] of Object.entries(index)) {
    const key = companyKey(x.isin);
    if (!key) { if (x.delisted) info.funds++; continue; }
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push([sym, x]);
  }
  for (const list of groups.values()) {
    // still listed under any of its names: not a delisted company
    if (list.some(([sym, x]) => !x.delisted || stocks[sym])) { info.renamed += list.filter(([, x]) => x.delisted).length; continue; }
    const byDay = new Map();
    list.sort((a, b) => a[1].last.localeCompare(b[1].last));
    for (const [sym] of list) {
      const n = safeName(sym), c = n[0].toUpperCase(), dir = /[A-Z]/.test(c) ? c : /[0-9]/.test(c) ? "0-9" : "_";
      const file = `${root}/bhav/${dir}/${n}.json.gz`;
      if (!existsSync(file)) continue;
      for (const row of JSON.parse(gunzipSync(await readFile(file)).toString()).bars || []) byDay.set(row[0], row);
    }
    const rows = [...byDay.values()].sort((a, b) => a[0].localeCompare(b[0]));
    info.renamed += list.length - 1;
    if (rows.length <= DEFAULTS.warmup + 50) continue;
    stocks[list.at(-1)[0]] = { ...adjustBars(rows, info), delisted: true }; info.added++;
  }
  return info;
}

// Reads the history saved by scripts/fetch_history.mjs (Stage 1). Nothing is fetched live here.
async function loadBars(sym) {
  const f = existingFileFor(sym, "history");
  if (!f) return null;
  return JSON.parse(gunzipSync(await readFile(f)).toString()).bars;
}
async function loadAll() {
  const prog = await loadProgress("history");
  const stocks = {};
  for (const sym of prog.done || []) {
    if (sym === "^NSEI") continue;
    const b = await loadBars(sym);
    if (b && b.t.length > DEFAULTS.warmup + 50) stocks[sym] = b;
  }
  return stocks;
}
// Lists what is actually in history/, so a missing file shows up in the log instead of a bare message.
async function historyReport() {
  const { readdir } = await import("node:fs/promises");
  const lines = [];
  lines.push("history/ exists: " + existsSync("history"));
  lines.push("history/progress.json exists: " + existsSync("history/progress.json"));
  lines.push("Nifty tried: " + fileFor("^NSEI", "history") + ", " + legacyFileFor("^NSEI", "history") + " and every other folder in history/");
  lines.push("Nifty found in another folder: " + (findMisplaced("^NSEI", "history") || "no"));
  if (existsSync("history")) {
    const top = await readdir("history");
    lines.push("entries directly in history/: " + top.length + " (first: " + top.slice(0, 8).join(", ") + ")");
    if (existsSync("history/I")) lines.push("entries in history/I/: " + (await readdir("history/I")).length);
  }
  return lines.join("\n");
}

async function main() {
  const nifty = await loadBars("^NSEI");
  if (!nifty) throw new Error("no Nifty history in history/. Run the history fetch first.\n" + await historyReport());
  const stocks = await loadAll();
  if (Object.keys(stocks).length < 20) throw new Error("too few stocks in history/ (" + Object.keys(stocks).length + "). Run the history fetch first.\n" + await historyReport());
  const dl = await loadDelisted(stocks), delisted = dl.added;
  const result = analyse({ stocks, bench: { t: nifty.t, c: nifty.c } });
  result.generated = new Date().toISOString();
  result.stockCount = Object.keys(stocks).length;
  result.delistedIncluded = delisted;
  result.dataCheck = { ...dl, warnings: [] };
  if (dl.needsRefetch) result.dataCheck.warnings.push("Delisted stocks are left out: run the bhav-universe workflow again so that company IDs are saved.");
  if (result.equalWeightHold && result.equalWeightHold.cagrPct > 35) result.dataCheck.warnings.push("Equal-weight hold is above 35% a year, which points to bad prices. Do not rely on these figures.");
  if (delisted) result.delistedAtLastPrice = runBacktest({ stocks, bench: { t: nifty.t, c: nifty.c } }, { delistHaircut: 0 }).summary;
  if (delisted) result.caveats[1] = delisted + " delisted stocks are included, from raw exchange files. Splits are estimated from price gaps, unexplained jumps upward are removed, and a delisted or merged holding is sold at half its last price.";
  result.universe = {
    source: "history/ folder, filled by the Stage 1 fetch (every listed NSE stock that returned at least 10 years of prices)",
    stocksTested: Object.keys(stocks).length,
    caveat: delisted ? "Today's listings plus delisted companies from exchange files. Mergers count as delistings, which understates them." : "Today's listings only. Delisted companies are missing, which biases results upward.",
  };
  await writeFile("public/portfolio-backtest.json", JSON.stringify(result));
  console.log("Portfolio backtest written:", result.stockCount, "stocks,", result.period.from, "to", result.period.to);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error(e.message); process.exitCode = 1; });
}
