// Historical portfolio simulation: one account, fixed capital, a maximum number of positions, risk-based sizing,
// stops and time limits, costs, and a daily equity curve. Pure logic (no files, no network); tested in test/test_portfolio_sim.mjs.
//
// Rules that keep it honest (the same as the backtester):
//   - A signal uses bars up to and including day d's close. The trade fills at the OPEN of day d+1.
//   - Stops are checked intraday; a gap through the stop fills at the open.
//   - Size = the smaller of: the amount that risks riskPct of equity to the stop, and maxStockPct of equity.
//   - Costs: half the round-trip cost is charged on each side.
//   - When more signals arrive than there are free slots, the highest-ranked ones are taken. The rest are skipped.
//   - Equity is marked at each close: cash plus open positions at that close.
import { indicators } from "./strategy_core.mjs";

export const SIM_DEFAULTS = { capital: 1000000, maxPositions: 10, riskPct: 1, maxStockPct: 10, costPct: 0.3, minTurnoverRs: 2e7 };

// stocks: [{ key, sym, t: [ISO day], o, h, l, c, v, x (indicators), turnover60 }] one entry per continuous segment.
// rule: { id, entry(x,i), exit(x,i), maxHold?, stopAtr?, rank?(x,i) } from strategy_core. Higher rank is taken first.
export function simulate(stocks, rule, cfg = {}) {
  const C = Object.assign({}, SIM_DEFAULTS, cfg);
  const half = C.costPct / 200;                                  // each side pays half the round trip
  const days = [...new Set(stocks.flatMap((s) => s.t))].sort();
  const idx = new Map(stocks.map((s) => [s.key, new Map(s.t.map((d, i) => [d, i]))]));
  let cash = C.capital;
  const pos = new Map();          // key -> { key, sym, qty, entry, entryDay, stop, bars, rank }
  const pendingExit = new Set();  // keys whose exit signal fired yesterday
  let pendingEntry = [];          // [{ key, rank }] from yesterday's signals
  const trades = [], curve = [];
  let exposureSum = 0, exposureDays = 0, skipped = 0;
  const lastPx = new Map();        // key -> last close seen (for marking when a segment has no bar today)
  let equity = C.capital;

  const closeTrade = (p, px, day, reason) => {
    const proceeds = p.qty * px * (1 - half);
    cash += proceeds;
    const cost = p.qty * p.entry * (1 + half);
    trades.push({ sym: p.sym, entryDay: p.entryDay, exitDay: day, entryPx: +p.entry.toFixed(2), exitPx: +px.toFixed(2), qty: p.qty, netPct: +((proceeds / cost - 1) * 100).toFixed(2), days: p.bars, reason });
    pos.delete(p.key);
  };

  for (const d of days) {
    // a) fills at today's open: yesterday's exit signals first, then yesterday's entry signals
    for (const key of pendingExit) {
      const p = pos.get(key); const i = idx.get(key).get(d);
      if (!p || i == null) continue;
      closeTrade(p, stocks.find((s) => s.key === key).o[i], d, "signal");
    }
    pendingExit.clear();
    // b) intraday stops and time limits on today's bar
    for (const p of [...pos.values()]) {
      const s = stocks.find((z) => z.key === p.key); const i = idx.get(p.key).get(d);
      if (i == null) continue;
      p.bars++;
      if (p.stop != null && s.l[i] <= p.stop) { closeTrade(p, Math.min(s.o[i], p.stop), d, "stop"); continue; }
      if (rule.maxHold && p.bars >= rule.maxHold) { closeTrade(p, s.o[i], d, "time"); continue; }
    }
    // c) entries at today's open, best rank first, while there are free slots and cash
    const cands = pendingEntry.filter((c) => !pos.has(c.key) && idx.get(c.key).get(d) != null);
    cands.sort((a, b) => b.rank - a.rank);
    const eqStart = equityAt(d, false);
    for (const c of cands) {
      if (pos.size >= C.maxPositions) { skipped++; continue; }
      const s = stocks.find((z) => z.key === c.key); const i = idx.get(c.key).get(d);
      const j = i - 1;   // ATR and the stop use yesterday's data, as in the backtester
      const px = s.o[i];
      const atr = s.x.atr14[j];
      const stopDist = rule.stopAtr && atr ? rule.stopAtr * atr : null;
      let qty = Math.floor(Math.min(
        stopDist ? (eqStart * C.riskPct / 100) / stopDist : Infinity,
        (eqStart * C.maxStockPct / 100) / px,
        cash / (px * (1 + half))));
      if (!(qty > 0)) { skipped++; continue; }
      cash -= qty * px * (1 + half);
      pos.set(c.key, { key: c.key, sym: s.sym, qty, entry: px, entryDay: d, stop: stopDist ? px - stopDist : null, bars: 0, rank: c.rank });
    }
    pendingEntry = [];
    // d) mark to the close, and record the curve
    equity = equityAt(d, true);
    let invested = 0;
    for (const p of pos.values()) { const s = stocks.find((z) => z.key === p.key); const i = idx.get(p.key).get(d); invested += p.qty * (i != null ? s.c[i] : (lastPx.get(p.key) ?? p.entry)); }
    exposureSum += equity > 0 ? invested / equity : 0; exposureDays++;
    curve.push({ d, v: Math.round(equity) });
    // e) signals on today's close: exits for held positions, entries for the rest
    for (const p of pos.values()) {
      const s = stocks.find((z) => z.key === p.key); const i = idx.get(p.key).get(d);
      if (i == null) continue;
      if (rule.exit(s.x, i)) pendingExit.add(p.key);
    }
    for (const s of stocks) {
      const i = idx.get(s.key).get(d);
      if (i == null || pos.has(s.key) || !s.x.ok[i]) continue;
      if (s.turnover60 && s.turnover60[i] != null && s.turnover60[i] < C.minTurnoverRs) continue;
      if (rule.entry(s.x, i)) pendingEntry.push({ key: s.key, rank: rule.rank ? rule.rank(s.x, i) : 0 });
    }
    for (const s of stocks) { const i = idx.get(s.key).get(d); if (i != null) lastPx.set(s.key, s.c[i]); }
  }
  // close anything still open at the last close of its segment
  for (const p of [...pos.values()]) {
    const s = stocks.find((z) => z.key === p.key);
    closeTrade(p, s.c[s.c.length - 1], s.t[s.t.length - 1], "end");
  }
  if (curve.length) curve[curve.length - 1].v = Math.round(cash);
  return { config: C, curve, trades, skipped, exposure: exposureDays ? +(exposureSum / exposureDays * 100).toFixed(1) : null, finalEquity: Math.round(cash) };

  function equityAt(d, close) {
    let v = cash;
    for (const p of pos.values()) {
      const s = stocks.find((z) => z.key === p.key); const i = idx.get(p.key).get(d);
      const px = i != null && close ? s.c[i] : (i != null ? s.o[i] : (lastPx.get(p.key) ?? p.entry));
      v += p.qty * px;
    }
    return v;
  }
}

// Summary statistics for an equity curve and its trades. Benchmark: a Nifty close series on the same days.
export function summarise(result, niftyByDay) {
  const cv = result.curve;
  if (!cv.length) return null;
  const v0 = result.config.capital, vN = cv[cv.length - 1].v;
  const years = (Date.parse(cv[cv.length - 1].d) - Date.parse(cv[0].d)) / 31557600000;
  const rets = cv.slice(1).map((p, i) => p.v / cv[i].v - 1);
  const mean = rets.reduce((a, x) => a + x, 0) / Math.max(1, rets.length);
  const sd = Math.sqrt(rets.reduce((a, x) => a + (x - mean) ** 2, 0) / Math.max(1, rets.length - 1));
  let peak = -Infinity, dd = 0;
  for (const p of cv) { peak = Math.max(peak, p.v); dd = Math.min(dd, p.v / peak - 1); }
  const t = result.trades, wins = t.filter((x) => x.netPct > 0).length;
  const out = {
    startDay: cv[0].d, endDay: cv[cv.length - 1].d, years: +years.toFixed(2),
    totalReturnPct: +((vN / v0 - 1) * 100).toFixed(1),
    cagrPct: years > 0.25 ? +((Math.pow(vN / v0, 1 / years) - 1) * 100).toFixed(1) : null,
    maxDrawdownPct: +(dd * 100).toFixed(1),
    sharpe: sd > 0 ? +((mean / sd) * Math.sqrt(252)).toFixed(2) : null,
    trades: t.length, winRatePct: t.length ? +(wins / t.length * 100).toFixed(1) : null,
    avgTradeNetPct: t.length ? +(t.reduce((a, x) => a + x.netPct, 0) / t.length).toFixed(2) : null,
    avgExposurePct: result.exposure, skippedSignals: result.skipped,
    stopExits: t.filter((x) => x.reason === "stop").length,
  };
  if (niftyByDay) {
    const n0 = niftyByDay.get(cv[0].d), nN = niftyByDay.get(cv[cv.length - 1].d);
    if (n0 && nN) {
      out.niftyReturnPct = +((nN / n0 - 1) * 100).toFixed(1);
      out.niftyCagrPct = years > 0.25 ? +((Math.pow(nN / n0, 1 / years) - 1) * 100).toFixed(1) : null;
    }
  }
  return out;
}

// Builds the simulation's stock list from one history series: cut at corporate-action jumps, indicators per segment.
export function segmentsFrom(sym, bars, jump = 0.35, minBars = 260) {
  const out = [];
  const n = bars.c.length;
  let start = 0;
  const flush = (a, z) => {
    if (z - a < minBars) return;
    const sl = (arr) => arr.slice(a, z);
    const b = { t: sl(bars.t), o: sl(bars.o), h: sl(bars.h), l: sl(bars.l), c: sl(bars.c), v: sl(bars.v) };
    const x = indicators(b);
    const turnover60 = b.c.map((c, i) => { const k = Math.max(0, i - 59); let tt = 0, m = 0; for (let q = k; q <= i; q++) { tt += b.c[q] * b.v[q]; m++; } return m ? tt / m : 0; });
    out.push({ key: sym + "#" + a, sym, t: b.t.map((ts) => new Date(ts * 1000 + 19800000).toISOString().slice(0, 10)), o: b.o, h: b.h, l: b.l, c: b.c, v: b.v, x, turnover60 });
  };
  for (let i = 1; i < n; i++) {
    if (Math.abs(bars.c[i] / bars.c[i - 1] - 1) > jump || Math.abs(bars.o[i] / bars.c[i - 1] - 1) > jump) { flush(start, i); start = i; }
  }
  flush(start, n);
  return out;
}
