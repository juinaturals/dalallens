// Portfolio history analytics: pure calculations (no browser code, no network). Used by the daily analytics job,
// the Sectors view and the tests (test/test_analytics_core.mjs).
// Units: returns are decimals in arrays (0.01 = 1%); volatility, beta and drawdown are reported as percentages or ratios.
(function (root) {
  const TD = 252, WK = 52;
  const clean = (a) => (a || []).filter((x) => typeof x === "number" && isFinite(x));
  const mean = (a) => { const v = clean(a); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };
  const sd = (a) => { const v = clean(a); if (v.length < 2) return null; const m = mean(v); return Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / (v.length - 1)); };

  // Annualised volatility in percent, from daily returns.
  const annualVol = (r) => { const s = sd(r); return s == null ? null : +(s * Math.sqrt(TD) * 100).toFixed(2); };

  // Pairwise-complete pairs: indices where both values exist.
  function pairs(a0, b0) {
    const a = a0 || [], b = b0 || [];
    const x = [], y = [];
    const n = Math.min(a.length, b.length);
    for (let i = 0; i < n; i++) if (typeof a[i] === "number" && typeof b[i] === "number" && isFinite(a[i]) && isFinite(b[i])) { x.push(a[i]); y.push(b[i]); }
    return { x, y };
  }
  // Beta of a stock against a market, from daily returns. Requires at least 60 common days.
  function beta(stock, market) {
    const { x, y } = pairs(stock, market);
    if (x.length < 60) return null;
    const mx = mean(x), my = mean(y);
    let cov = 0, vy = 0;
    for (let i = 0; i < x.length; i++) { cov += (x[i] - mx) * (y[i] - my); vy += (y[i] - my) ** 2; }
    return vy ? +(cov / vy).toFixed(2) : null;
  }
  // Correlation between two series over their common points. Requires at least 12 points.
  function corr(a, b) {
    const { x, y } = pairs(a, b);
    if (x.length < 12) return null;
    const mx = mean(x), my = mean(y);
    let c = 0, vx = 0, vy = 0;
    for (let i = 0; i < x.length; i++) { c += (x[i] - mx) * (y[i] - my); vx += (x[i] - mx) ** 2; vy += (y[i] - my) ** 2; }
    return vx && vy ? +(c / Math.sqrt(vx * vy)).toFixed(3) : null;
  }
  // Maximum drawdown in percent, from a price path (levels, not returns).
  function maxDrawdown(levels) {
    const v = (levels || []).filter((x) => typeof x === "number" && x > 0);
    let peak = -Infinity, worst = 0;
    for (const p of v) { peak = Math.max(peak, p); worst = Math.min(worst, p / peak - 1); }
    return +(worst * 100).toFixed(2);
  }
  // Cumulative return in percent from daily returns (nulls are treated as no move).
  const cumReturn = (r) => ((r || []).reduce((p, x) => p * (1 + (typeof x === "number" && isFinite(x) ? x : 0)), 1) - 1) * 100;

  // Weekly covariance (annualised, decimal units) for two weekly return series.
  function covWeekly(a, b) {
    const { x, y } = pairs(a, b);
    if (x.length < 12) return null;
    const mx = mean(x), my = mean(y);
    let c = 0;
    for (let i = 0; i < x.length; i++) c += (x[i] - mx) * (y[i] - my);
    return (c / (x.length - 1)) * WK;
  }

  // Portfolio risk. holdings: [{ s, weight (percent) }]. stats: { [s]: { vol (annual %), beta, weekly: array or null } }.
  // Holdings without weekly history are estimated: their correlation with the rest is the average of the covered pairs.
  // Returns: volPct (annual %), beta, diversificationRatio, coveragePct, riskContrib (percent of risk per holding), corr matrix of covered holdings.
  function portfolioRisk(holdings, stats) {
    const H = (holdings || []).filter((h) => h.weight > 0 && stats[h.s]);
    const tot = H.reduce((p, h) => p + h.weight, 0);
    if (!H.length || !tot) return null;
    const w = H.map((h) => h.weight / tot);                 // weights that sum to 1
    const n = H.length;
    const covered = H.map((h) => Array.isArray(stats[h.s].weekly) && stats[h.s].weekly.some((x) => x != null));
    const sigW = H.map((h, i) => (covered[i] && stats[h.s].weeklySd) || (stats[h.s].vol != null ? stats[h.s].vol / 100 / Math.sqrt(WK) : null));
    // correlations between covered holdings, and their average as the estimate for the rest
    const C = Array.from({ length: n }, () => new Array(n).fill(null));
    const cors = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      if (i === j) { C[i][j] = 1; continue; }
      if (covered[i] && covered[j]) { const c = corr(stats[H[i].s].weekly, stats[H[j].s].weekly); C[i][j] = c; if (c != null && i < j) cors.push(c); }
    }
    const rhoBar = cors.length ? cors.reduce((p, c) => p + c, 0) / cors.length : 0.35;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (C[i][j] == null) C[i][j] = rhoBar;
    // covariance matrix (weekly units, annualised)
    const S = Array.from({ length: n }, () => new Array(n).fill(0));
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) S[i][j] = C[i][j] * (sigW[i] || 0) * (sigW[j] || 0) * WK;
    // Sigma w
    const Sw = S.map((row) => row.reduce((p, c, j) => p + c * w[j], 0));
    const varP = w.reduce((p, wi, i) => p + wi * Sw[i], 0);
    const volP = Math.sqrt(Math.max(0, varP));
    const betaP = H.reduce((p, h, i) => p + w[i] * (stats[h.s].beta != null ? stats[h.s].beta : 1), 0);
    const indiv = H.map((h, i) => (sigW[i] || 0) * Math.sqrt(WK) * w[i]);   // annual units, like volP
    const divRatio = volP ? indiv.reduce((p, x) => p + x, 0) / volP : null;
    const riskContrib = H.map((h, i) => ({ s: h.s, weightPct: +(w[i] * 100).toFixed(2), rcPct: varP ? +((w[i] * Sw[i] / varP) * 100).toFixed(1) : null }))
      .sort((a, b) => (b.rcPct ?? 0) - (a.rcPct ?? 0));
    const coveragePct = +((H.reduce((p, h, i) => p + (covered[i] ? w[i] : 0), 0)) * 100).toFixed(1);
    const corrMatrix = { symbols: H.filter((h, i) => covered[i]).map((h) => h.s), values: [] };
    const idx = H.map((h, i) => (covered[i] ? i : -1)).filter((i) => i >= 0);
    corrMatrix.values = idx.map((i) => idx.map((j) => C[i][j]));
    return { volPct: +(volP * 100).toFixed(2), beta: +betaP.toFixed(2), diversificationRatio: divRatio == null ? null : +divRatio.toFixed(2),
      coveragePct, riskContrib, corrMatrix, rhoEstimate: +rhoBar.toFixed(2), volNote: "Annual, from weekly returns over 52 weeks. Holdings without weekly history use an estimated correlation." };
  }

  // Sector trail: a relative-strength line (100 at the start) of a sector index against the Nifty, from weekly levels.
  function trail(sectorLevels, niftyLevels) {
    const n = Math.min(sectorLevels.length, niftyLevels.length);
    const out = [];
    const s0 = sectorLevels[0], n0 = niftyLevels[0];
    for (let i = 0; i < n; i++) out.push(+(((sectorLevels[i] / s0) / (niftyLevels[i] / n0)) * 100).toFixed(2));
    return out;
  }


  // ---------- benchmark: each holding since you bought it, against the Nifty over the same period ----------
  // holding: { s, a (average cost), price (today), d (purchase date YYYY-MM-DD, optional), weight (percent) }
  // monthly: { months: ["YYYY-MM", ...], stocks: { SYM: [close per month or null] }, nifty: [close per month] }
  // The Nifty end point is the last month-end close in the history, so the comparison ends a few weeks before today.
  function benchmarkHoldings(holdings, monthly) {
    const M = monthly.months || [], nf = monthly.nifty || [];
    const idxOf = (d) => { if (!d) return -1; const k = String(d).slice(0, 7); return M.indexOf(k); };
    const rows = [];
    for (const h of holdings || []) {
      const a = typeof h.a === "number" ? h.a : null, px = typeof h.price === "number" ? h.price : null;
      if (a == null || px == null || a <= 0) continue;
      let s = idxOf(h.d);
      if (s < 0) s = 0;                                  // purchase date not known or before the history: use the earliest month
      const n0 = nf[s], nEnd = nf[nf.length - 1];
      if (n0 == null || nEnd == null) continue;
      const stockRet = (px / a - 1) * 100;
      const niftyRet = (nEnd / n0 - 1) * 100;
      rows.push({ s: h.s, weight: h.weight || 0, stockRet: +stockRet.toFixed(2), niftyRet: +niftyRet.toFixed(2), excess: +(stockRet - niftyRet).toFixed(2), beat: stockRet > niftyRet });
    }
    const tw = rows.reduce((p, r) => p + r.weight, 0);
    const wavg = (key) => (tw ? rows.reduce((p, r) => p + r[key] * r.weight, 0) / tw : null);
    return {
      rows: rows.sort((x, y) => y.excess - x.excess),
      beatCount: rows.filter((r) => r.beat).length, total: rows.length,
      weightedExcess: wavg("excess") == null ? null : +wavg("excess").toFixed(2),
      weightedStock: wavg("stockRet") == null ? null : +wavg("stockRet").toFixed(2),
      weightedNifty: wavg("niftyRet") == null ? null : +wavg("niftyRet").toFixed(2),
    };
  }

  // ---------- factor exposure: where each holding sits in the market, 0 (bottom) to 100 (top) ----------
  // universe: the stock list with pe, roe, de, ret6m, mcap. Factors: value (low PE), quality (high ROE, low debt),
  // momentum (6-month return), size (small market cap). Scores are percentile ranks within the universe.
  const factorDefs = [
    { k: "value", label: "Value", field: "pe", high: false },
    { k: "quality", label: "Quality", field: "roe", high: true },
    { k: "momentum", label: "Momentum", field: "ret6m", high: true },
    { k: "size", label: "Small size", field: "mcap", high: false },
  ];
  function percentileRanker(universe, field, high) {
    const vals = (universe || []).map((x) => x[field]).filter((v) => typeof v === "number" && isFinite(v)).sort((a, b) => a - b);
    return (v) => {
      if (typeof v !== "number" || !isFinite(v) || !vals.length) return null;
      if (vals.length === 1) return 50;
      let below = 0; for (const x of vals) if (x < v) below++;
      const pct = Math.min(100, (below / (vals.length - 1)) * 100);   // lowest in the universe is 0, highest is 100
      return +(high ? pct : 100 - pct).toFixed(0);
    };
  }
  function factorExposure(holdings, universe) {
    const byS = new Map((universe || []).map((x) => [x.symbol, x]));
    const rankers = factorDefs.map((f) => ({ ...f, rank: percentileRanker(universe, f.field, f.high) }));
    const rows = (holdings || []).filter((h) => byS.has(h.s) && h.weight > 0).map((h) => {
      const st = byS.get(h.s);
      const scores = {};
      for (const f of rankers) scores[f.k] = f.k === "quality" && typeof st.de === "number" && st.de > 1 ? Math.min(f.rank(st[f.field]), 40) : f.rank(st[f.field]);
      return { s: h.s, weight: h.weight, scores };
    });
    const tw = rows.reduce((p, r) => p + r.weight, 0);
    const summary = rankers.map((f) => {
      const vals = rows.filter((r) => r.scores[f.k] != null);
      const w = vals.reduce((p, r) => p + r.weight, 0);
      const score = w ? vals.reduce((p, r) => p + r.scores[f.k] * r.weight, 0) / w : null;
      const tilt = score == null ? "not enough data" : score >= 60 ? "tilted toward " + f.label.toLowerCase() : score <= 40 ? "tilted away from " + f.label.toLowerCase() : "neutral";
      return { k: f.k, label: f.label, score: score == null ? null : +score.toFixed(0), tilt, coveragePct: tw ? +((w / tw) * 100).toFixed(0) : null };
    });
    return { rows, summary, holdingsScored: rows.length };
  }


  // ---------- sector rotation (relative rotation method) ----------
  // x = how far the sector is ahead of the Nifty over 26 weeks (trail last point minus 100)
  // y = whether that lead is growing or shrinking over the last four weeks (change in the trail)
  // Leading: ahead and growing. Weakening: ahead but slowing. Improving: behind but turning up. Lagging: behind and falling.
  function quadrantOf(x, y) {
    if (x >= 0 && y >= 0) return "Leading";
    if (x >= 0) return "Weakening";
    if (y >= 0) return "Improving";
    return "Lagging";
  }
  function rrgPoints(sectors) {
    const out = [];
    for (const [name, sec] of Object.entries(sectors || {})) {
      const t = sec && Array.isArray(sec.trail) ? sec.trail.filter((v) => typeof v === "number" && isFinite(v)) : [];
      if (t.length < 6) continue;
      const last = t[t.length - 1];
      const x = +(last - 100).toFixed(2), y = +(last - t[t.length - 5]).toFixed(2);
      out.push({ sector: name, x, y, n: sec.n || null, quadrant: quadrantOf(x, y) });
    }
    return out;
  }

  // Each sector against the average stock (count-weighted), so a weak small-cap market does not put every sector in Lagging.
  function relativeSectors(sectors) {
    const use = Object.entries(sectors || {}).filter(([k, s]) => k !== "Other" && s.trail && s.trail.length > 5);
    if (!use.length) return {};
    const len = Math.min(...use.map(([, s]) => s.trail.length)), tot = use.reduce((p, [, s]) => p + s.n, 0);
    const mkt = Array.from({ length: len }, (_, i) => use.reduce((p, [, s]) => p + s.trail[s.trail.length - len + i] * s.n, 0) / tot);
    return Object.fromEntries(use.map(([k, s]) => [k, { ...s, trail: s.trail.slice(-len).map((v, i) => +((v / mkt[i]) * 100).toFixed(2)) }]));
  }

  // ---------- stock suggestions inside the sectors that are rotating in ----------
  // A screen, not a recommendation: each stock gets a score from five parts, each a percentile in the universe.
  //   momentum 30% (six-month return), relative strength 20% (three-month return against the Nifty),
  //   trend 15% (above the 200-day average), quality 20% (the app's score), low risk 15% (lower volatility).
  // Stocks with no P/E, a P/E at or below zero, or above 80 are left out.
  function sectorSuggestions(AN, fundamentals, opts) {
    const o = Object.assign({ quadrants: ["Leading", "Improving"], perSector: 5, minStocks: 5 }, opts || {});
    const rrg = rrgPoints(o.relative ? relativeSectors(AN && AN.sectors) : AN && AN.sectors);
    const fund = new Map((fundamentals || []).map((x) => [x.symbol, x]));
    const st = (AN && AN.stocks) || {};
    const syms = Object.keys(st).filter((k) => fund.has(k));
    const niftyR3 = AN && AN.nifty && typeof AN.nifty.r3m === "number" ? AN.nifty.r3m : 0;
    const rank = (vals) => {
      const sorted = vals.filter((v) => typeof v === "number" && isFinite(v)).sort((a, b) => a - b);
      return (v) => (typeof v !== "number" || !sorted.length ? null : +(Math.min(100, (sorted.filter((x) => x < v).length / Math.max(1, sorted.length - 1)) * 100)).toFixed(1));
    };
    const elig = syms.filter((k) => { const f = fund.get(k); return typeof f.pe === "number" && f.pe > 0 && f.pe <= 80; });
    const rMom = rank(elig.map((k) => st[k].r6m));
    const rRel = rank(elig.map((k) => (typeof st[k].r3m === "number" ? st[k].r3m - niftyR3 : null)));
    const rQual = rank(elig.map((k) => fund.get(k).scores && fund.get(k).scores.total));
    const rVol = rank(elig.map((k) => st[k].vol));
    const scored = new Map();
    for (const k of elig) {
      const f = fund.get(k), s = st[k];
      const mom = rMom(s.r6m), rel = rRel(typeof s.r3m === "number" ? s.r3m - niftyR3 : null), qual = rQual(f.scores && f.scores.total), lowRisk = rVol(s.vol) == null ? null : +(100 - rVol(s.vol)).toFixed(1);
      const trend = f.above200 === true ? 100 : 0;
      const parts = [[mom, 0.30], [rel, 0.20], [trend, 0.15], [qual, 0.20], [lowRisk, 0.15]];
      if (parts.some(([v]) => v == null)) continue;
      const score = parts.reduce((p, [v, w]) => p + v * w, 0);
      const reasons = [];
      if (typeof s.r6m === "number") reasons.push(`6M ${s.r6m >= 0 ? "+" : ""}${s.r6m.toFixed(1)}%`);
      if (typeof s.r3m === "number") reasons.push(`3M ${(s.r3m - niftyR3) >= 0 ? "+" : ""}${(s.r3m - niftyR3).toFixed(1)}% vs Nifty`);
      if (trend === 100) reasons.push("above 200-day average");
      if (f.scores && typeof f.scores.total === "number") reasons.push(`score ${f.scores.total.toFixed(0)}`);
      if (typeof s.vol === "number") reasons.push(`volatility ${s.vol.toFixed(0)}%`);
      scored.set(k, { sym: k, sector: s.sector || f.sector || "Unknown", score: +score.toFixed(1), pe: f.pe, reasons });
    }
    const out = [];
    for (const sec of rrg) {
      if (!o.quadrants.includes(sec.quadrant)) continue;
      const picks = [...scored.values()].filter((p) => p.sector === sec.sector).sort((a, b) => b.score - a.score).slice(0, o.perSector);
      const members = [...scored.values()].filter((p) => p.sector === sec.sector).length;
      if (members < o.minStocks) continue;
      out.push({ sector: sec.sector, quadrant: sec.quadrant, x: sec.x, y: sec.y, members, picks });
    }
    const prio = { Leading: 0, Improving: 1, Weakening: 2, Lagging: 3 };
    return out.sort((a, b) => prio[a.quadrant] - prio[b.quadrant] || b.x - a.x);
  }

  // ---------- holding period, for tax classification (listed equity: over 12 months is long-term) ----------
  // rows: [{ s, sector, value, cost, pl, d (purchase date YYYY-MM-DD) }]. This classifies only. It does not compute tax.
  function holdingPeriods(rows, today) {
    const now = today ? new Date(today + "T00:00:00Z") : new Date();
    const items = (rows || []).filter((r) => r && r.d && /^\d{4}-\d{2}-\d{2}$/.test(r.d)).map((r) => {
      const days = Math.max(0, Math.round((now - new Date(r.d + "T00:00:00Z")) / 86400000));
      return { s: r.s, sector: r.sector || "Unknown", value: r.value || 0, cost: r.cost || 0, pl: r.pl || 0, days, term: days > 365 ? "Long-term" : "Short-term" };
    });
    const sum = (list, k) => list.reduce((p, x) => p + (x[k] || 0), 0);
    const byTerm = ["Short-term", "Long-term"].map((t) => { const l = items.filter((x) => x.term === t); return { term: t, holdings: l.length, value: sum(l, "value"), pl: sum(l, "pl") }; });
    const bySector = {};
    for (const x of items) { const o = (bySector[x.sector] ||= { sector: x.sector, shortValue: 0, longValue: 0, shortPl: 0, longPl: 0 }); if (x.term === "Long-term") { o.longValue += x.value; o.longPl += x.pl; } else { o.shortValue += x.value; o.shortPl += x.pl; } }
    return { items: items.sort((a, b) => b.days - a.days), byTerm, bySector: Object.values(bySector).sort((a, b) => (b.shortValue + b.longValue) - (a.shortValue + a.longValue)) };
  }

  const api = { annualVol, beta, corr, maxDrawdown, cumReturn, covWeekly, portfolioRisk, trail, mean, sd, benchmarkHoldings, factorExposure, quadrantOf, rrgPoints, relativeSectors, sectorSuggestions, holdingPeriods };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.AnalyticsCore = api;
})(typeof window !== "undefined" ? window : globalThis);
