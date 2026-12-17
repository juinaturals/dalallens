// Batch 2 and 3: pattern detection and a per-stock backtest of each pattern.
// Rule-based and causal: a pivot is only used once its confirming bar has closed, so the backtest never looks ahead.
// Patterns: double bottom, double top, head and shoulders, inverse head and shoulders.
// Input: a series { t, o, h, l, c, v } (arrays, t = unix seconds, one bar per period: day, week or month).
(function () {
  const TOL = 0.03;        // two bottoms or tops within 3 percent
  const HORIZON = 40;      // bars to wait for the target or stop after a breakout

  // Zig-zag: swing highs and lows, each confirmed only after price has moved `pct` away from it.
  function zigzag(H, L, pct) {
    const P = [];
    const n = H.length;
    if (n < 3) return P;
    let trend = 1, ext = { i: 0, p: H[0] };
    for (let i = 1; i < n; i++) {
      if (trend > 0) {
        if (H[i] >= ext.p) ext = { i, p: H[i] };
        else if (L[i] <= ext.p * (1 - pct)) { P.push({ i: ext.i, conf: i, p: ext.p, t: "H" }); trend = -1; ext = { i, p: L[i] }; }
      } else {
        if (L[i] <= ext.p) ext = { i, p: L[i] };
        else if (H[i] >= ext.p * (1 + pct)) { P.push({ i: ext.i, conf: i, p: ext.p, t: "L" }); trend = 1; ext = { i, p: H[i] }; }
      }
    }
    return P;
  }

  // Patterns whose last pivot is Q[last]. Q holds confirmed pivots only, alternating H and L.
  function findAt(Q, close) {
    const out = [];
    const n = Q.length;
    if (n < 3) return out;
    const last = Q[n - 1];
    const mk = (type, bias, piv, neck, stop, target) => ({
      type, bias, pivots: piv, neck, stop, target,
      endI: last.i, endConf: last.conf,
      breakout: bias === "bull" ? close > neck : close < neck,
    });
    if (last.t === "L") {
      const H = Q[n - 2], L1 = Q[n - 3];
      if (L1.t === "L" && H.t === "H") {
        const low = Math.min(L1.p, last.p), height = H.p - low;
        if (Math.abs(L1.p - last.p) / low <= TOL && height / H.p >= 0.05)
          out.push(mk("double_bottom", "bull", [L1, H, last], H.p, low, H.p + height));
      }
    } else {
      const L = Q[n - 2], H1 = Q[n - 3];
      if (H1.t === "H" && L.t === "L") {
        const high = Math.max(H1.p, last.p), height = high - L.p;
        if (Math.abs(H1.p - last.p) / high <= TOL && height / high >= 0.05)
          out.push(mk("double_top", "bear", [H1, L, last], L.p, high, L.p - height));
      }
    }
    if (n >= 5) {
      const [a, b, c, d, e] = Q.slice(n - 5);
      if (last.t === "H" && a.t === "H" && c.t === "H" && b.t === "L" && d.t === "L") {
        // head c is the highest peak, shoulders a and e are similar
        if (c.p > a.p && c.p > e.p && Math.abs(a.p - e.p) / Math.max(a.p, e.p) <= 0.05) {
          const neck = (b.p + d.p) / 2, height = c.p - neck;
          out.push(mk("head_shoulders", "bear", [a, b, c, d, e], neck, c.p, neck - height));
        }
      }
      if (last.t === "L" && a.t === "L" && c.t === "L" && b.t === "H" && d.t === "H") {
        if (c.p < a.p && c.p < e.p && Math.abs(a.p - e.p) / Math.max(a.p, e.p) <= 0.05) {
          const neck = (b.p + d.p) / 2, height = neck - c.p;
          out.push(mk("inverse_head_shoulders", "bull", [a, b, c, d, e], neck, c.p, neck + height));
        }
      }
    }
    return out;
  }

  // Patterns ending at any of the last 4 confirmed pivots, so a breakout is still seen after a newer swing.
  function patternsNow(Q, close) {
    const out = [];
    const seen = new Set();
    for (let k = Math.max(2, Q.length - 4); k <= Q.length; k++) {
      if (k < 3) continue;
      for (const p of findAt(Q.slice(0, k), close)) {
        const key = p.type + ":" + p.endI;
        if (!seen.has(key)) { seen.add(key); out.push(p); }
      }
    }
    return out;
  }

  const NAMES = { double_bottom: "Double bottom", double_top: "Double top", head_shoulders: "Head and shoulders", inverse_head_shoulders: "Inverse head and shoulders" };
  const WINDOW = { D: 120, W: 30, M: 12 }; // how recent a pattern must be to count as "current", in bars

  // Backtest: every breakout of every pattern in this series, and what happened in the next HORIZON bars.
  function backtest(s, pivots) {
    const n = s.c.length;
    const signals = [];
    const seen = new Set();
    let k = 0;
    const Q = [];
    for (let i = 0; i < n; i++) {
      while (k < pivots.length && pivots[k].conf <= i) Q.push(pivots[k++]);
      if (Q.length < 3) continue;
      for (const p of patternsNow(Q, s.c[i])) {
        const key = p.type + ":" + p.endI;
        if (seen.has(key) || !p.breakout) continue;
        seen.add(key);
        const entry = s.c[i];
        let result = null, ret = null;
        for (let j = i + 1; j < Math.min(n, i + 1 + HORIZON); j++) {
          const hitT = p.bias === "bull" ? s.h[j] >= p.target : s.l[j] <= p.target;
          const hitS = p.bias === "bull" ? s.l[j] <= p.stop : s.h[j] >= p.stop;
          if (hitS) { result = "stop"; ret = (p.stop - entry) / entry; break; }   // stop first if both happen in one bar
          if (hitT) { result = "target"; ret = (p.target - entry) / entry; break; }
        }
        if (!result) { const last = Math.min(n - 1, i + HORIZON); result = "timeout"; ret = (s.c[last] - entry) / entry; }
        if (p.bias === "bear") ret = -ret;
        signals.push({ type: p.type, bias: p.bias, t: s.t[i], entry, target: p.target, stop: p.stop, result, ret });
      }
    }
    return signals;
  }

  // Full analysis for one timeframe. opts.window overrides how recent "current" means.
  function analyse(s, tf, opts = {}) {
    if (!s || !s.c || s.c.length < 30) return null;
    const pct = opts.swing || 0.05;
    const pivots = zigzag(s.h, s.l, pct);
    const n = s.c.length;
    const win = opts.window || WINDOW[tf || "D"] || 120;
    // latest: patterns whose last pivot is recent and whose breakout is current or still forming
    const latestAll = patternsNow(pivots, s.c[n - 1]).filter((p) => p.endI >= n - win).sort((x, y) => x.endI - y.endI);
    const latest = latestAll.length ? latestAll[latestAll.length - 1] : null;
    const sig = backtest(s, pivots);
    const byType = {};
    for (const g of sig) {
      (byType[g.type] = byType[g.type] || []).push(g);
    }
    const stats = (arr) => {
      if (!arr || !arr.length) return { n: 0, hits: 0, hitRate: null, avgRet: null };
      const hits = arr.filter((x) => x.result === "target").length;
      return { n: arr.length, hits, hitRate: hits / arr.length, avgRet: arr.reduce((a, x) => a + x.ret, 0) / arr.length };
    };
    const rec = latest ? latest.type : null;
    const lines = [];
    if (latest) {
      lines.push({ price: latest.neck, title: "Neckline", color: "#d9a441", style: 2 });
      lines.push({ price: latest.target, title: "Target", color: "#2563eb", style: 0 });
      lines.push({ price: latest.stop, title: "Stop", color: "#dc2626", style: 0 });
    }
    return {
      latest,
      latestDate: latest ? s.t[latest.endI] : null,
      lines,
      stats: { all: stats(sig), byType: Object.fromEntries(Object.keys(byType).map((k) => [k, stats(byType[k])])), current: rec ? stats(byType[rec]) : null },
      recent: sig.slice(-6).reverse(),
      pivots: pivots.length,
    };
  }

  const pct = (x) => (x == null ? "not enough data" : (x * 100).toFixed(0) + "%");
  const money = (x) => (x == null ? "" : x.toFixed(1));
  const dateOf = (t) => new Date((t + 19800) * 1000).toISOString().slice(0, 10);

  // HTML for the pattern panel. Honest wording: this is a record of past results, not a forecast.
  function html(a) {
    if (!a) return "";
    const L = a.latest;
    const cur = a.stats.current;
    const lines = [];
    if (!L) {
      lines.push(`<p class="k">No double top or bottom, or head and shoulders, has formed recently on this chart.</p>`);
    } else {
      const status = L.breakout ? "breakout confirmed" : "still forming, waiting for a close beyond the neckline";
      lines.push(`<p><b>${NAMES[L.type]}</b> (${L.bias === "bull" ? "bullish" : "bearish"}), ${dateOf(a.latestDate)}: ${status}.</p>`);
      lines.push(`<p class="k">Neckline ${money(L.neck)} · Target ${money(L.target)} · Stop ${money(L.stop)}</p>`);
      if (cur && cur.n) {
        lines.push(`<p class="k">In the past 10 years this stock had ${cur.n} ${NAMES[L.type].toLowerCase()} breakouts. ${cur.hits} reached the target before the stop (${pct(cur.hitRate)}). Average result ${pct(cur.avgRet)}.</p>`);
      } else {
        lines.push(`<p class="k">Not enough past breakouts of this pattern on this stock to show a record.</p>`);
      }
    }
    const all = a.stats.all;
    if (all.n) lines.push(`<p class="k">All patterns together: ${all.n} breakouts, ${pct(all.hitRate)} reached the target first.</p>`);
    lines.push(`<p class="d">This is a record of past results on this stock, not a forecast. Results before costs. A pattern that worked before can fail again.</p>`);
    return `<div class="card"><h3>Pattern</h3>${lines.join("")}</div>`;
  }

  const api = { zigzag, findAt, patternsNow, backtest, analyse, html, NAMES };
  if (typeof window !== "undefined") window.DLPatterns = api;
  if (typeof module !== "undefined") module.exports = api;
})();
