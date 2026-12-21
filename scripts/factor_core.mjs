// Factor lab (pure, no files, no network): which simple, rule-based stock rankings have worked across the whole market, after costs,
// and did they keep working when the choice was made only from earlier years (walk-forward).
//
// At each month-end every eligible stock is ranked on a factor and split into five equal groups. Group 5 is "top" on that factor.
// The result for the next month is the plain average of the stocks in the group (equal weight), less a cost for the stocks that changed.
//   mom12_1   price change from 12 months ago to 1 month ago (skips the last month)
//   mom6      price change over 6 months
//   hi52      how close the price is to its 52-week high
//   lowvol    low volatility: smaller daily swings over 6 months rank higher
//   rev1m     short-term reversal: the biggest 1-month fallers rank highest
//   trend200  price above its own 200-day average
// Eligible: price at least minPrice, a full year of prices, and median traded value of at least minTovCr crore a day over 20 days.
//
// Limits that matter (they are written into the output): only stocks listed today are in the history, so stocks that failed are missing and
// results are flattered; equal weight and monthly trading are not how you trade; costs are a flat round-trip figure on what changed.
// Educational only. Past results, not a forecast.
export const FACTORS = [
  { id: "mom12_1", label: "12-month momentum (skip last month)" },
  { id: "mom6", label: "6-month momentum" },
  { id: "hi52", label: "Near 52-week high" },
  { id: "lowvol", label: "Low volatility" },
  { id: "rev1m", label: "1-month reversal" },
  { id: "trend200", label: "Above 200-day average" },
];
const DEFAULTS = { minPrice: 20, minTovCr: 5, roundTripCostPct: 0.6, warm: 260, minPriorMonths: 36, quintiles: 5 };
const iso = (t) => new Date(t * 1000).toISOString().slice(0, 10);
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN);
const sd = (a) => { if (a.length < 2) return NaN; const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) * (x - m), 0) / (a.length - 1)); };
const r2 = (x) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : null);
const compound = (rs) => rs.reduce((p, r) => p * (1 + r), 1);
const cagr = (rs, months) => (months > 0 && rs.length ? (Math.pow(compound(rs), 12 / months) - 1) * 100 : NaN);

// series: [{ sym, t: [unix seconds], c: [close], v: [volume] }]; bench: { t, c }
export function runLab(series, bench, userOpts) {
  const O = { ...DEFAULTS, ...(userOpts || {}) };
  const dates = bench.t.map(iso), N = dates.length;
  const dIdx = new Map(dates.map((d, i) => [d, i]));
  // align every stock to the benchmark's trading days
  const S = [];
  for (const s of series) {
    const c = new Float64Array(N).fill(NaN), v = new Float64Array(N).fill(0);
    let n = 0;
    for (let k = 0; k < s.t.length; k++) { const i = dIdx.get(iso(s.t[k])); if (i != null && s.c[k] > 0) { c[i] = s.c[k]; v[i] = s.v ? s.v[k] || 0 : 0; n++; } }
    if (n >= O.warm + 40) S.push({ sym: s.sym, c, v });
  }
  // month-end rebalance days
  const ends = []; for (let i = 0; i < N; i++) if (i === N - 1 || dates[i].slice(0, 7) !== dates[i + 1].slice(0, 7)) ends.push(i);
  const reb = ends.filter((i) => i >= O.warm);
  const bn = (a, b) => bench.c[b] / bench.c[a] - 1;

  // The six factor values for one stock on day r, or null when the stock is not eligible that day.
  const feat = (s, r) => {
    const c = s.c;
    if (!(c[r] >= O.minPrice)) return null;
    let valid = 0, hi = 0, sum200 = 0, n200 = 0;
    for (let k = r - 251; k <= r; k++) if (c[k] > 0) { valid++; if (c[k] > hi) hi = c[k]; }
    if (valid < 240 || !(c[r - 21] > 0) || !(c[r - 126] > 0) || !(c[r - 251] > 0)) return null;
    const tv = []; for (let k = r - 19; k <= r; k++) tv.push(c[k] * s.v[k] || 0);
    tv.sort((a, b) => a - b); if ((tv[9] + tv[10]) / 2 < O.minTovCr * 1e7) return null;
    for (let k = r - 199; k <= r; k++) if (c[k] > 0) { sum200 += c[k]; n200++; }
    const rets = []; for (let k = r - 125; k <= r; k++) if (c[k] > 0 && c[k - 1] > 0) rets.push(c[k] / c[k - 1] - 1);
    return { mom12_1: c[r - 21] / c[r - 251] - 1, mom6: c[r] / c[r - 126] - 1, hi52: c[r] / hi, lowvol: -sd(rets), rev1m: -(c[r] / c[r - 21] - 1), trend200: n200 ? c[r] / (sum200 / n200) - 1 : NaN };
  };
  const lastValid = (c, i) => { while (i > 0 && !(c[i] > 0)) i--; return i; };
  const months = [];       // one entry per rebalance with a following month
  for (let m = 0; m + 1 < reb.length; m++) {
    const r = reb[m], nx = reb[m + 1];
    const elig = [], f = Object.fromEntries(FACTORS.map((x) => [x.id, []]));
    for (const s of S) {
      const ft = feat(s, r); if (!ft) continue;
      const end = lastValid(s.c, nx), fwd = s.c[end] / s.c[r] - 1;
      if (!Number.isFinite(fwd) || Math.abs(fwd) > 3) continue;       // a one-month move beyond +300% / -300% is treated as bad data
      elig.push({ sym: s.sym, fwd });
      for (const F of FACTORS) f[F.id].push(ft[F.id]);
    }
    if (elig.length < 60) continue;
    months.push({ r, nx, from: dates[r], to: dates[nx], elig, f, uni: mean(elig.map((e) => e.fwd)), nifty: bn(r, nx) });
  }

  const Q = O.quintiles, out = [];
  const prevTop = Object.fromEntries(FACTORS.map((x) => [x.id, null]));
  const perFactor = Object.fromEntries(FACTORS.map((x) => [x.id, []]));
  for (const mo of months) {
    for (const F of FACTORS) {
      const vals = mo.f[F.id], idx = mo.elig.map((_, i) => i).filter((i) => Number.isFinite(vals[i])).sort((a, b) => vals[a] - vals[b]);
      if (idx.length < Q * 10) { perFactor[F.id].push(null); continue; }
      const sz = idx.length / Q, qm = [], tops = [];
      for (let q = 0; q < Q; q++) {
        const grp = idx.slice(Math.round(q * sz), Math.round((q + 1) * sz));
        qm.push(mean(grp.map((i) => mo.elig[i].fwd)));
        if (q === Q - 1) for (const i of grp) tops.push(mo.elig[i].sym);
      }
      const pt = prevTop[F.id], kept = pt ? tops.filter((s) => pt.has(s)).length : 0;
      const turnover = pt ? 1 - kept / tops.length : 1;
      prevTop[F.id] = new Set(tops);
      const net = qm[Q - 1] - (turnover * O.roundTripCostPct) / 100;
      perFactor[F.id].push({ q: qm, topGross: qm[Q - 1], topNet: net, turnover, excess: net - mo.uni });
    }
  }

  const total = months.length, yearsSpan = total / 12;
  const byYear = (rows) => {
    const y = {};
    rows.forEach((x, i) => { if (!x) return; const k = months[i].to.slice(0, 4); (y[k] = y[k] || { net: [], uni: [], nifty: [] }); y[k].net.push(x.topNet); y[k].uni.push(months[i].uni); y[k].nifty.push(months[i].nifty); });
    return Object.entries(y).sort().map(([k, v]) => ({ year: +k, months: v.net.length, topPct: r2((compound(v.net) - 1) * 100), universePct: r2((compound(v.uni) - 1) * 100), niftyPct: r2((compound(v.nifty) - 1) * 100) }));
  };
  const factors = FACTORS.map((F) => {
    const rows = perFactor[F.id], ok = rows.map((x, i) => (x ? i : -1)).filter((i) => i >= 0);
    const net = ok.map((i) => rows[i].topNet), uni = ok.map((i) => months[i].uni), nif = ok.map((i) => months[i].nifty), ex = ok.map((i) => rows[i].excess);
    const t = ex.length > 2 ? (mean(ex) / (sd(ex) / Math.sqrt(ex.length))) : NaN;
    const years = byYear(rows), beat = years.filter((y) => y.topPct > y.universePct).length;
    const qmeans = Array.from({ length: Q }, (_, q) => r2(mean(ok.map((i) => rows[i].q[q])) * 100));
    const exCagr = cagr(net, ok.length) - cagr(uni, ok.length);
    const hit = ex.filter((x) => x > 0).length / (ex.length || 1);
    let status = "nodata";
    if (ok.length >= 36) status = exCagr <= 0 || mean(ex) <= 0 ? "demoted" : t >= 2 && beat / (years.length || 1) >= 0.6 ? "supported" : "marginal";
    return { id: F.id, label: F.label, months: ok.length, topCagrPct: r2(cagr(net, ok.length)), universeCagrPct: r2(cagr(uni, ok.length)), niftyCagrPct: r2(cagr(nif, ok.length)), excessCagrPts: r2(exCagr), hitRatePct: r2(hit * 100), tStat: r2(t), avgTurnoverPct: r2(mean(ok.map((i) => rows[i].turnover)) * 100), quintileAvgMonthlyPct: qmeans, monotonic: qmeans.every((x, i) => i === 0 || x >= qmeans[i - 1] - 0.05), years, yearsBeatUniverse: beat, status };
  });


  // Who ranks in the top fifth today, per factor (eligible stocks only). Information, not a recommendation.
  const nowRank = {};
  if (N > O.warm) {
    const r = N - 1, rows = [];
    for (const s of S) { const ft = feat(s, lastValid(s.c, r) === r ? r : -1); if (ft) rows.push({ sym: s.sym, px: s.c[r], tovCr: Math.round(((() => { let a = 0; for (let k = r - 19; k <= r; k++) a += s.c[k] * s.v[k] || 0; return a / 20; })()) / 1e5) / 100, ft }); }
    for (const F of FACTORS) {
      const v = rows.filter((x) => Number.isFinite(x.ft[F.id])).sort((a, b) => b.ft[F.id] - a.ft[F.id]), top = v.slice(0, Math.max(1, Math.round(v.length / Q)));
      nowRank[F.id] = { eligible: v.length, topFifth: top.length, top: top.slice(0, 40).map((x) => ({ sym: x.sym, px: r2(x.px), tovCr: x.tovCr, value: r2(x.ft[F.id] * (F.id === "hi52" ? 100 : F.id === "lowvol" ? -100 : 100)) })) };
    }
  }

  // ---- walk-forward: each year, use the factor with the best average monthly excess over months that had ENDED before that year began ----
  const wf = { picks: [], rows: [] };
  const firstYear = months.length ? +months[0].to.slice(0, 4) : 0, lastYear = months.length ? +months[months.length - 1].to.slice(0, 4) : 0;
  for (let Y = firstYear + 1; Y <= lastYear; Y++) {
    const prior = (i) => months[i].to < Y + "-01-01", cur = (i) => months[i].to.startsWith(String(Y));
    let best = null, bestEx = -Infinity;
    for (const F of FACTORS) {
      const ex = []; perFactor[F.id].forEach((x, i) => { if (x && prior(i)) ex.push(x.excess); });
      if (ex.length >= O.minPriorMonths && mean(ex) > bestEx) { bestEx = mean(ex); best = F.id; }
    }
    if (best == null) continue;                                    // not enough history yet to choose
    const useFactor = bestEx > 0 ? best : null;                    // nothing beat the market before this year: hold the market
    wf.picks.push({ year: Y, factor: useFactor, priorAvgMonthlyExcessPct: r2(bestEx * 100), chosenFrom: months.filter((_, i) => prior(i)).length });
    months.forEach((mo, i) => { if (!cur(i)) return; const x = useFactor ? perFactor[useFactor][i] : null; wf.rows.push({ to: mo.to, net: x ? x.topNet : mo.uni, uni: mo.uni, nifty: mo.nifty }); });
  }
  const walkForward = wf.rows.length ? (() => {
    const n = wf.rows.length, net = wf.rows.map((x) => x.net), uni = wf.rows.map((x) => x.uni), nif = wf.rows.map((x) => x.nifty);
    const yrs = {}; wf.rows.forEach((x) => { const k = x.to.slice(0, 4); (yrs[k] = yrs[k] || { a: [], u: [], n: [] }); yrs[k].a.push(x.net); yrs[k].u.push(x.uni); yrs[k].n.push(x.nifty); });
    return { from: wf.rows[0].to, to: wf.rows[n - 1].to, months: n, cagrPct: r2(cagr(net, n)), universeCagrPct: r2(cagr(uni, n)), niftyCagrPct: r2(cagr(nif, n)), picks: wf.picks,
      years: Object.entries(yrs).sort().map(([k, v]) => ({ year: +k, walkForwardPct: r2((compound(v.a) - 1) * 100), universePct: r2((compound(v.u) - 1) * 100), niftyPct: r2((compound(v.n) - 1) * 100) })),
      beatsUniverse: cagr(net, n) > cagr(uni, n) };
  })() : null;

  return {
    universe: { stocksWithHistory: S.length, avgEligible: Math.round(mean(months.map((m) => m.elig.length))), months: total, years: r2(yearsSpan), from: months[0] && months[0].from, to: months.length && months[months.length - 1].to },
    assumptions: { minPrice: O.minPrice, minTradedValueCrPerDay: O.minTovCr, roundTripCostPct: O.roundTripCostPct, rebalance: "month-end, equal weight, five groups", eligible: "full year of prices, 20-day median traded value" },
    factors, walkForward, today: nowRank, todayDate: dates[N - 1],
  };
}

// ---------- point-in-time scores: do the portal's own business, quality and valuation columns predict what happened next? ----------
// snaps: [{ date: "YYYY-MM-DD", rows: { SYM: { col: value } } }] oldest first, one per month (public/valuation/*.bin, written monthly).
// priceAt(sym, date) -> close on or before that date, or null. Each snapshot is ranked using only what it held then, and judged on the
// price change to the NEXT snapshot. Until MIN_INTERVALS months exist the answer is "collecting": too few to say anything.
export const SNAP_COLS = [
  { id: "sc", label: "Overall score", higher: true }, { id: "fq", label: "Fundamentals score", higher: true }, { id: "q", label: "Quality sub-score", higher: true },
  { id: "g", label: "Growth sub-score", higher: true }, { id: "v", label: "Valuation sub-score", higher: true }, { id: "m", label: "Momentum sub-score", higher: true },
  { id: "roe", label: "Return on equity", higher: true }, { id: "pg", label: "Profit growth", higher: true }, { id: "rg", label: "Revenue growth", higher: true },
  { id: "dy", label: "Dividend yield", higher: true }, { id: "pe", label: "Low P/E", higher: false, positive: true }, { id: "pb", label: "Low P/B", higher: false, positive: true }, { id: "de", label: "Low debt to equity", higher: false },
];
export const MIN_INTERVALS = 12;
export function snapshotLab(snaps, priceAt, userOpts) {
  const O = { roundTripCostPct: 0.6, minStocks: 100, ...(userOpts || {}) };
  const per = Object.fromEntries(SNAP_COLS.map((c) => [c.id, []]));
  let intervals = 0;
  for (let i = 0; i + 1 < snaps.length; i++) {
    const a = snaps[i], b = snaps[i + 1], fwd = {};
    for (const sym of Object.keys(a.rows)) { const p0 = priceAt(sym, a.date), p1 = priceAt(sym, b.date); if (p0 > 0 && p1 > 0) { const r = p1 / p0 - 1; if (Math.abs(r) <= 3) fwd[sym] = r; } }
    const syms = Object.keys(fwd);
    if (syms.length < O.minStocks) continue;
    intervals++;
    const uni = mean(syms.map((s) => fwd[s]));
    for (const c of SNAP_COLS) {
      const v = syms.map((s) => ({ s, x: a.rows[s] && a.rows[s][c.id] })).filter((o) => typeof o.x === "number" && Number.isFinite(o.x) && (!c.positive || o.x > 0));
      if (v.length < O.minStocks) continue;
      v.sort((p, q) => (c.higher ? q.x - p.x : p.x - q.x));                  // best first
      const k = Math.max(1, Math.round(v.length / 5)), top = v.slice(0, k), bot = v.slice(-k);
      per[c.id].push({ excess: mean(top.map((o) => fwd[o.s])) - uni - O.roundTripCostPct / 100, spread: mean(top.map((o) => fwd[o.s])) - mean(bot.map((o) => fwd[o.s])) });
    }
  }
  const cols = SNAP_COLS.map((c) => {
    const rows = per[c.id], ex = rows.map((x) => x.excess), n = ex.length;
    const t = n > 2 ? mean(ex) / (sd(ex) / Math.sqrt(n)) : NaN, hit = n ? ex.filter((x) => x > 0).length / n : NaN;
    let status = "collecting";
    if (n >= MIN_INTERVALS) status = mean(ex) <= 0 ? "demoted" : t >= 2 && hit >= 0.6 ? "supported" : "marginal";
    return { id: c.id, label: c.label, months: n, avgMonthlyExcessPct: r2(mean(ex) * 100), avgTopMinusBottomPct: r2(mean(rows.map((x) => x.spread)) * 100), hitRatePct: r2(hit * 100), tStat: r2(t), status };
  });
  return { snapshots: snaps.length, intervals, needed: MIN_INTERVALS, ready: intervals >= MIN_INTERVALS, from: snaps[0] && snaps[0].date, to: snaps.length ? snaps[snaps.length - 1].date : null, cols };
}
