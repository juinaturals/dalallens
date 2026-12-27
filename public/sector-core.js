// Sector and portfolio analysis: pure computations (no browser code). Used by sector-view.js and tested in test/test_sector_core.mjs.
// Inputs: stocks (the stock list with price, sector, chg1d, ret6m, above200, pe, profitGrowth, relStrength, mcap, scores.total, symbol)
//         holdings (your positions: { s: symbol, q: quantity, a: average cost per share })
//         niftyRet6m (Nifty 50 six-month return, percent), capPct (your single-sector limit, percent)
(function (root) {
  const num = (x) => (typeof x === "number" && isFinite(x) ? x : null);
  const median = (a) => { const v = a.filter((x) => x != null).sort((p, q) => p - q); if (!v.length) return null; const m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
  const avg = (a) => { const v = a.filter((x) => x != null); return v.length ? v.reduce((p, c) => p + c, 0) / v.length : null; };
  const round = (x, d = 2) => (x == null ? null : +x.toFixed(d));

  // Sector table: breadth, momentum, valuation, and size. Sectors are sorted by a 6-month momentum score.
  function sectorStats(stocks, niftyRet6m) {
    const by = new Map();
    for (const s of stocks || []) {
      const k = s.sector || "Unknown";
      if (!by.has(k)) by.set(k, []);
      by.get(k).push(s);
    }
    const rows = [...by.entries()].map(([sector, list]) => {
      const n = list.length;
      const chg = avg(list.map((s) => num(s.chg1d)));
      const r6 = median(list.map((s) => num(s.ret6m)));
      const breadth = (list.filter((s) => s.above200 === true).length / n) * 100;
      const mcap = list.reduce((p, s) => p + (num(s.mcap) || 0), 0);
      return {
        sector, stocks: n,
        chg1d: round(chg), ret6m: round(r6),
        vsNifty6m: r6 == null || niftyRet6m == null ? null : round(r6 - niftyRet6m),
        breadthPct: round(breadth, 0),
        medianPE: round(median(list.map((s) => num(s.pe))), 1),
        medianProfitGrowth: round(median(list.map((s) => num(s.profitGrowth))), 1),
        avgScore: round(avg(list.map((s) => num(s.scores && s.scores.total))), 1),
        mcap: Math.round(mcap),
      };
    });
    return rows.sort((a, b) => (b.vsNifty6m ?? -999) - (a.vsNifty6m ?? -999));
  }

  // Rotation map: x is six-month return against Nifty, y is the one-day move. Each sector lands in a quadrant.
  function rotation(sectors) {
    return sectors.filter((s) => s.vsNifty6m != null && s.chg1d != null).map((s) => {
      const quadrant = s.vsNifty6m >= 0 && s.chg1d >= 0 ? "Leading" : s.vsNifty6m >= 0 ? "Weakening" : s.chg1d >= 0 ? "Improving" : "Lagging";
      return { sector: s.sector, x: s.vsNifty6m, y: s.chg1d, size: s.stocks, quadrant };
    });
  }

  // Your holdings with value, cost, P&L, and today's move; then weights and concentration.
  function portfolio(stocks, holdings, capPct = 25) {
    const byS = new Map((stocks || []).map((s) => [s.symbol, s]));
    const rows = (holdings || []).map((h) => {
      const st = byS.get(h.s) || {};
      const px = num(st.price), q = num(h.q), a = num(h.a);
      const value = px != null && q != null ? px * q : null;
      const cost = a != null && q != null ? a * q : null;
      const pl = value != null && cost != null ? value - cost : null;
      return {
        s: h.s, sector: st.sector || "Unknown", qty: q, avgCost: a, price: px,
        value: value == null ? null : Math.round(value), cost: cost == null ? null : Math.round(cost),
        plPct: pl != null && cost ? round((pl / cost) * 100, 1) : null, pl: pl == null ? null : Math.round(pl),
        todayPct: num(st.chg1d), todayValue: value != null && num(st.chg1d) != null ? Math.round((value * st.chg1d) / 100) : null,
        ret6m: num(st.ret6m), above200: st.above200 === true,
      };
    }).filter((r) => r.value != null);
    const total = rows.reduce((p, r) => p + r.value, 0);
    rows.forEach((r) => { r.weightPct = total ? round((r.value / total) * 100, 2) : null; });

    // sector weights against the market (market-cap weights, a stand-in for the index)
    const bySec = new Map();
    for (const r of rows) { const k = r.sector; const o = bySec.get(k) || { sector: k, value: 0, cost: 0, pl: 0, todayValue: 0, n: 0 }; o.value += r.value; o.cost += r.cost || 0; o.pl += r.pl || 0; o.todayValue += r.todayValue || 0; o.n++; bySec.set(k, o); }
    const mcapAll = (stocks || []).reduce((p, s) => p + (num(s.mcap) || 0), 0);
    const mcapBySec = new Map();
    for (const s of stocks || []) { const k = s.sector || "Unknown"; mcapBySec.set(k, (mcapBySec.get(k) || 0) + (num(s.mcap) || 0)); }
    const sectors = [...bySec.values()].map((o) => {
      const weight = total ? (o.value / total) * 100 : 0;
      const marketWeight = mcapAll ? ((mcapBySec.get(o.sector) || 0) / mcapAll) * 100 : null;
      return {
        sector: o.sector, holdings: o.n, value: Math.round(o.value), weightPct: round(weight, 1),
        marketWeightPct: round(marketWeight, 1), activeWeightPct: marketWeight == null ? null : round(weight - marketWeight, 1),
        plValue: Math.round(o.pl), plPct: o.cost ? round((o.pl / o.cost) * 100, 1) : null,
        todayValue: Math.round(o.todayValue), overLimit: weight > capPct,
      };
    }).sort((a, b) => b.weightPct - a.weightPct);

    // concentration
    const w = rows.map((r) => r.weightPct || 0).sort((a, b) => b - a);
    const hhi = w.reduce((p, x) => p + Math.pow(x / 100, 2), 0);
    const conc = total ? {
      totalValue: Math.round(total), holdings: rows.length, sectors: sectors.length,
      topHoldingPct: round(w[0] || 0, 1), top5Pct: round(w.slice(0, 5).reduce((p, x) => p + x, 0), 1),
      effectiveHoldings: hhi ? round(1 / hhi, 1) : null, sectorsOverLimit: sectors.filter((s) => s.overLimit).map((s) => s.sector),
      plValue: rows.reduce((p, r) => p + (r.pl || 0), 0), todayValue: rows.reduce((p, r) => p + (r.todayValue || 0), 0),
    } : null;
    if (conc) conc.plPct = conc && rows.reduce((p, r) => p + (r.cost || 0), 0) ? round((conc.plValue / rows.reduce((p, r) => p + (r.cost || 0), 0)) * 100, 1) : null;
    return { rows: rows.sort((a, b) => b.value - a.value), sectors, concentration: conc };
  }

  const api = { median, sectorStats, rotation, portfolio };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.SectorCore = api;
})(typeof window !== "undefined" ? window : globalThis);
