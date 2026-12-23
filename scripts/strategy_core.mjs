// Strategy backtester (pure). No network and no files, so it is tested offline (test/test_strategy_core.mjs).
//
// Rules that keep the results honest:
//   - A signal uses bars up to and including day i's close. The trade fills at the OPEN of day i+1 (no look-ahead).
//   - Each stock holds one position at a time. Costs are charged on every round trip (COST_PCT).
//   - Results are split into in-sample (first 70% of the history) and out-of-sample (last 30%). A rule is trusted only if
//     it works out of sample, not just in the period it was chosen for.
//   - Pooled results are tested for significance with a correction for how many rules were tried.
//   - Win rates come with a 95% Wilson interval, so a 60% win rate on 10 trades is shown as the wide range it is.
// Nothing here predicts. It measures what a fixed rule did in past data, after costs.

export const COST_PCT = 0.3;          // round-trip cost in percent (brokerage, STT, exchange charges, slippage: an estimate)
export const OOS_START = 0.7;         // out-of-sample starts at 70% of the history

// ---------- indicators (each value uses only past and current bars) ----------
const sma = (a, n) => { const o = new Array(a.length).fill(null); let s = 0; for (let i = 0; i < a.length; i++) { s += a[i]; if (i >= n) s -= a[i - n]; if (i >= n - 1) o[i] = s / n; } return o; };
const ema = (a, n) => { const k = 2 / (n + 1), o = []; let e = a[0]; for (let i = 0; i < a.length; i++) { e = i ? e + k * (a[i] - e) : a[0]; o.push(e); } return o; };
function rsi(c, n) {
  const o = new Array(c.length).fill(null); let g = 0, l = 0;
  for (let i = 1; i < c.length; i++) {
    const d = c[i] - c[i - 1], up = Math.max(d, 0), dn = Math.max(-d, 0);
    if (i <= n) { g += up / n; l += dn / n; if (i === n) o[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); }
    else { g = (g * (n - 1) + up) / n; l = (l * (n - 1) + dn) / n; o[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); }
  }
  return o;
}
function atr(h, l, c, n) {
  const o = new Array(c.length).fill(null); let a = 0;
  for (let i = 1; i < c.length; i++) {
    const tr = Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1]));
    if (i <= n) { a += tr / n; if (i === n) o[i] = a; } else { a = (a * (n - 1) + tr) / n; o[i] = a; }
  }
  return o;
}
export function indicators(b) {
  const c = b.c, n = c.length;
  const sma20 = sma(c, 20), sd20 = c.map((_, i) => { if (i < 19) return null; let m = sma20[i], s = 0; for (let k = i - 19; k <= i; k++) s += (c[k] - m) ** 2; return Math.sqrt(s / 20); });
  const hh20 = new Array(n).fill(null), ll10 = new Array(n).fill(null);
  for (let i = 20; i < n; i++) { let m = -Infinity; for (let k = i - 20; k < i; k++) m = Math.max(m, b.h[k]); hh20[i] = m; }   // prior 20 highs, not today
  for (let i = 10; i < n; i++) { let m = Infinity; for (let k = i - 10; k < i; k++) m = Math.min(m, b.l[k]); ll10[i] = m; }    // prior 10 lows, not today
  const e12 = ema(c, 12), e26 = ema(c, 26), macd = c.map((_, i) => e12[i] - e26[i]), sig = ema(macd, 9);
  const s50 = sma(c, 50), s200 = sma(c, 200);
  const ok = c.map((_, i) => i >= 200 && s200[i] != null && sd20[i] != null && i >= 26);
  return { n, c, sma200: s200, sma50: s50, sma5: sma(c, 5), rsi2: rsi(c, 2), rsi14: rsi(c, 14), atr14: atr(b.h, b.l, c, 14), hh20, ll10, bbMid: sma20, bbLo: c.map((_, i) => (sd20[i] == null ? null : sma20[i] - 2 * sd20[i])), macdH: macd.map((v, i) => v - sig[i]), ok };
}

// ---------- strategies: each is a fixed rule, decided before looking at any results ----------
export const STRATEGIES = [
  { id: "buy_hold", name: "Buy and hold (benchmark)", entry: () => false, exit: () => false, benchmark: true },   // handled by its own branch in runStrategy
  { id: "golden_cross", name: "50/200 day trend", entry: (x, i) => x.sma50[i] > x.sma200[i] && x.sma50[i - 1] <= x.sma200[i - 1], exit: (x, i) => x.sma50[i] < x.sma200[i], stopAtr: 3 },
  { id: "pullback_uptrend", name: "Pullback in an uptrend (RSI 2)", entry: (x, i) => x.c[i] > x.sma200[i] && x.rsi2[i] < 10, exit: (x, i) => x.c[i] > x.sma5[i], maxHold: 10, stopAtr: 3 },
  { id: "rsi_reversion", name: "Oversold bounce (RSI 14)", entry: (x, i) => x.rsi14[i] < 30, exit: (x, i) => x.rsi14[i] > 55, maxHold: 20, stopAtr: 3 },
  { id: "breakout_20", name: "20 day breakout", entry: (x, i) => x.c[i] > x.hh20[i], exit: (x, i) => x.c[i] < x.ll10[i], stopAtr: 2.5 },
  { id: "bollinger_reversion", name: "Lower Bollinger band reversion", entry: (x, i) => x.c[i] < x.bbLo[i], exit: (x, i) => x.c[i] > x.bbMid[i], maxHold: 20, stopAtr: 3 },
  { id: "macd_turn", name: "MACD histogram turns up", entry: (x, i) => x.macdH[i] > 0 && x.macdH[i - 1] <= 0 && x.c[i] > x.sma200[i], exit: (x, i) => x.macdH[i] < 0, stopAtr: 3 },
];

// ---------- engine ----------
// Returns trades, each: { entryI, exitI, entryT, exitT, entryPx, exitPx, net, days, reason }.
export function runStrategy(b, S, costPct = COST_PCT, pre = null) {
  const x = pre || indicators(b), n = x.n, trades = [];
  let pos = null;
  const close = (exitI, px, reason) => {
    const gross = (px / pos.entryPx - 1) * 100;
    trades.push({ entryI: pos.entryI, exitI, entryT: b.t[pos.entryI], exitT: b.t[exitI], entryPx: pos.entryPx, exitPx: px, net: gross - costPct, days: exitI - pos.entryI, reason });
    pos = null;
  };
  if (S.benchmark) {
    if (n < 2) return trades;
    const entryI = 1;   // first day with a full history of the open
    trades.push({ entryI, exitI: n - 1, entryT: b.t[entryI], exitT: b.t[n - 1], entryPx: b.o[entryI], exitPx: b.c[n - 1], net: (b.c[n - 1] / b.o[entryI] - 1) * 100 - costPct, days: n - 1 - entryI, reason: "benchmark" });
    return trades;
  }
  for (let i = 0; i < n - 1; i++) {
    if (!pos) {
      if (x.ok[i] && S.entry(x, i)) {
        const e = i + 1;
        pos = { entryI: e, entryPx: b.o[e], stop: S.stopAtr ? b.o[e] - S.stopAtr * x.atr14[i] : null };
      }
      continue;
    }
    if (pos.stop != null && b.l[i] <= pos.stop) { close(i, Math.min(b.o[i], pos.stop), "stop"); continue; }   // gap-downs fill at the open
    if (S.maxHold && i - pos.entryI + 1 >= S.maxHold) { close(i + 1, b.o[i + 1], "time"); continue; }
    if (S.exit(x, i)) { close(i + 1, b.o[i + 1], "signal"); continue; }
  }
  if (pos) close(n - 1, b.c[n - 1], "end");
  return trades;
}

// ---------- statistics ----------
export function erf(z) {   // Abramowitz and Stegun 7.1.26, accurate to about 1e-7
  const s = Math.sign(z), a = Math.abs(z), t = 1 / (1 + 0.3275911 * a);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-a * a);
  return s * y;
}
export function wilson(k, n, z = 1.96) {
  if (!n) return { lo: null, hi: null };
  const p = k / n, d = 1 + z * z / n, c = (p + z * z / (2 * n)) / d, h = (z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / d;
  return { lo: +(c - h).toFixed(3), hi: +(c + h).toFixed(3) };
}
export const median = (a) => { if (!a.length) return null; const s = [...a].sort((p, q) => p - q), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
// Two-sided p-value that the mean net return is zero (normal approximation).
export function meanP(v) {
  const n = v.length; if (n < 2) return null;
  const m = v.reduce((a, x) => a + x, 0) / n, sd = Math.sqrt(v.reduce((a, x) => a + (x - m) ** 2, 0) / (n - 1));
  if (sd === 0) return m === 0 ? 1 : 0;
  const z = m / (sd / Math.sqrt(n));
  return +(1 - erf(Math.abs(z) / Math.SQRT2)).toFixed(6);
}
export function statsOf(trades) {
  const v = trades.map((t) => t.net), n = v.length, wins = v.filter((x) => x > 0).length;
  const gw = v.filter((x) => x > 0).reduce((a, x) => a + x, 0), gl = -v.filter((x) => x <= 0).reduce((a, x) => a + x, 0);
  const w = wilson(wins, n);
  return {
    n, wins, winRate: n ? +(wins / n).toFixed(3) : null, winLo: w.lo, winHi: w.hi,
    avgPct: n ? +(v.reduce((a, x) => a + x, 0) / n).toFixed(2) : null,
    medianPct: n ? +median(v).toFixed(2) : null,
    profitFactor: gl > 0 ? +(gw / gl).toFixed(2) : (gw > 0 ? null : null),
    avgDays: n ? +(trades.reduce((a, t) => a + t.days, 0) / n).toFixed(1) : null,
    p: meanP(v),
  };
}
// Full-run figures from the compounded trade equity: total return, annualised return, worst drawdown.
export function equityOf(trades, b) {
  if (!trades.length) return { total: null, cagr: null, maxDD: null };
  let eq = 1, peak = 1, maxDD = 0;
  for (const t of trades) { eq *= 1 + t.net / 100; peak = Math.max(peak, eq); maxDD = Math.min(maxDD, eq / peak - 1); }
  const years = (b.t[b.t.length - 1] - b.t[0]) / 31557600;
  return { total: +((eq - 1) * 100).toFixed(1), cagr: years > 0.5 ? +((Math.pow(eq, 1 / years) - 1) * 100).toFixed(1) : null, maxDD: +(maxDD * 100).toFixed(1) };
}

// Buy and hold over the out-of-sample period only, so rules are compared with the market over the same dates.
export function benchmarkOOS(b) {
  const n = b.c.length, entryI = Math.floor(n * OOS_START);
  if (n - 1 <= entryI + 1) return [];
  return [{ entryI, exitI: n - 1, entryT: b.t[entryI], exitT: b.t[n - 1], entryPx: b.o[entryI], exitPx: b.c[n - 1], net: (b.c[n - 1] / b.o[entryI] - 1) * 100 - COST_PCT, days: n - 1 - entryI, reason: "benchmark" }];
}

// Splits trades by entry date: in-sample and out-of-sample. A trade belongs to the period it entered in.
export function splitTrades(trades, b) {
  const cut = Math.floor(b.c.length * OOS_START);
  return { is: trades.filter((t) => t.entryI < cut), oos: trades.filter((t) => t.entryI >= cut) };
}

// Grade for one rule on one stock or pooled across stocks. T is the number of rules tested (for the correction).
export function gradeOf(is, oos, T = 1) {
  if (oos.n < 20) return "Too few out-of-sample trades";
  const pAdj = oos.p == null ? 1 : Math.min(1, oos.p * T);
  if (oos.avgPct > 0 && is.avgPct != null && is.avgPct > 0) return pAdj < 0.05 ? "Works in both periods, significant after correction" : "Works in both periods, not significant after correction";
  if (oos.avgPct > 0) return "Works recently, not in the older data";
  return "Did not work out of sample";
}

// ---------- batch 2: ranking that does not peek ----------
// Stocks are chosen with the in-sample period only, then judged on the out-of-sample period.
// rows: [{ sym, is: statsOf(...), oos: statsOf(...) }]. prior: the rule's pooled in-sample win rate.
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
export function rankByIS(rows, prior, K = 20, minN = 8) {
  return rows
    .filter((r) => r.is.n >= minN)
    .map((r) => ({
      sym: r.sym,
      isN: r.is.n, isWinRate: r.is.winRate, isWinLo: r.is.winLo, isAvgPct: r.is.avgPct,
      shrunkWinRate: +(((r.is.wins || 0) + K * prior) / (r.is.n + K)).toFixed(3),
      oosN: r.oos.n, oosWinRate: r.oos.winRate, oosWinLo: r.oos.winLo, oosAvgPct: r.oos.avgPct,
    }))
    .sort((a, b) => b.shrunkWinRate - a.shrunkWinRate || b.isN - a.isN);
}
// Does the in-sample pick hold up? Compares the picked stocks' out-of-sample average with every stock's.
// A positive gap is the only evidence that the ranking carries information. A gap near zero means it does not.
export function selectedCheck(all, picked) {
  const av = (rows) => rows.map((r) => r.oos.avgPct).filter((x) => x != null);
  const ok = (rows) => av(rows).length;
  const pa = av(picked), aa = av(all);
  return {
    pickedStocks: pa.length, allStocks: aa.length,
    pickedOOSAvgPct: pa.length ? +mean(pa).toFixed(2) : null,
    allOOSAvgPct: aa.length ? +mean(aa).toFixed(2) : null,
    gapPct: pa.length && aa.length ? +(mean(pa) - mean(aa)).toFixed(2) : null,
    pickedPositiveShare: pa.length ? +(pa.filter((x) => x > 0).length / pa.length).toFixed(2) : null,
    allPositiveShare: aa.length ? +(aa.filter((x) => x > 0).length / aa.length).toFixed(2) : null,
  };
}

// ---------- batch 3: current state ----------
// Which rules have their entry condition met at the latest close. A "met" condition is not a trade call:
// a backtested trade would fill at the next open, and the rule's past record is shown next to it.
export function currentStates(b, strategies = STRATEGIES, pre = null) {
  const x = pre || indicators(b), last = x.n - 1, armed = [];
  for (const S of strategies) {
    if (S.benchmark) continue;
    if (x.ok[last] && S.entry(x, last)) armed.push(S.id);
  }
  return { date: b.t[last], close: b.c[last], armed };
}
