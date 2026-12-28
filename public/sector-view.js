// Sectors tab: sector table with bars, rotation map, your sector weights against the market, concentration and P&L,
// and (new) history-based risk: portfolio volatility, beta, risk by holding, correlations, stress, and sector trails.
// Needs sector-core.js and analytics-core.js. The history file (analytics-history.json) loads once in the background.
(function () {
  const pct = (n, d = 1) => (n == null || !isFinite(n) ? "–" : (n > 0 ? "+" : "") + Number(n).toFixed(d) + "%");
  const plain = (n, d = 1) => (n == null || !isFinite(n) ? "–" : Number(n).toFixed(d) + "%");
  const num = (n, d = 0) => (n == null || !isFinite(n) ? "–" : Number(n).toLocaleString("en-IN", { maximumFractionDigits: d }));
  const rs = (n) => (n == null ? "–" : (n >= 0 ? "₹" : "−₹") + Number(Math.abs(n)).toLocaleString("en-IN", { maximumFractionDigits: 0 }));
  const cls = (n) => (n == null ? "" : n >= 0 ? "up" : "dn");
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const bar = (v, max, color) => {
    const w = max ? Math.min(100, (Math.abs(v || 0) / max) * 100) : 0;
    return `<div style="display:inline-block;width:90px;height:8px;background:var(--line,#ddd);border-radius:4px;vertical-align:middle;position:relative;overflow:hidden"><span style="position:absolute;${v >= 0 ? "left:50%" : "right:50%"};top:0;bottom:0;width:${w / 2}%;background:${color};"></span></div>`;
  };
  const card = (title, body, sub) => `<div class="card"><h3 style="margin:0 0 4px">${title}</h3>${sub ? `<p class="d" style="margin:0 0 8px">${sub}</p>` : ""}${body}</div>`;
  const kpi = (l, v, cl) => `<div style="flex:1 1 120px;min-width:110px"><div class="d" style="font-size:12px">${l}</div><div style="font-size:18px;font-weight:600" class="${cl || ""}">${v}</div></div>`;

  // ---------- sector rotation map ----------
  // ---------- sector trails: 26 weeks of relative strength against the Nifty (100 = start) ----------
  function trailsHTML(sectors) {
    const rows = Object.entries(sectors || {}).filter(([, s]) => s.trail && s.trail.length > 1).sort((a, b) => b[1].trail.at(-1) - a[1].trail.at(-1));
    if (!rows.length) return "<p class='d'>Sector trails appear after the first history run.</p>";
    return rows.map(([name, s]) => {
      const t = s.trail, W = 150, Hh = 36, mn = Math.min(...t, 100), mx = Math.max(...t, 100), span = mx - mn || 1;
      const pts = t.map((v, i) => `${(i / (t.length - 1)) * W},${Hh - ((v - mn) / span) * Hh}`).join(" ");
      const base = Hh - ((100 - mn) / span) * Hh, last = t.at(-1), up = last >= 100;
      return `<div style="display:flex;align-items:center;gap:8px;margin:4px 0;font-size:13px"><div style="flex:0 0 120px"><b>${esc(name)}</b><div class="d" style="font-size:11px">${s.n} stocks</div></div>
        <svg viewBox="0 0 ${W} ${Hh}" width="${W}" height="${Hh}" role="img" aria-label="${esc(name)} trend against the Nifty"><line x1="0" x2="${W}" y1="${base}" y2="${base}" stroke="currentColor" stroke-opacity=".3" stroke-dasharray="3 3"/><polyline points="${pts}" fill="none" stroke="${up ? "#1a8f4c" : "#c8372d"}" stroke-width="2"/></svg>
        <div style="min-width:70px;text-align:right"><span class="${up ? "up" : "dn"}">${num(last, 1)}</span><div class="d" style="font-size:11px">3M ${pct(s.r3m)}</div></div></div>`;
    }).join("") + `<p class="d" style="font-size:12px;margin-top:6px">Above 100: the sector is beating the Nifty over the last 26 weeks. Below 100: lagging.</p>`;
  }

  // ---------- correlation heatmap (holdings with weekly history) ----------
  function heatmap(cm) {
    if (!cm || !cm.symbols || cm.symbols.length < 2) return "<p class='d'>Correlations need at least two holdings with weekly history.</p>";
    const n = Math.min(cm.symbols.length, 15);
    const hue = (v) => { const a = Math.abs(v == null ? 0 : v); return v == null ? "transparent" : v >= 0 ? `rgba(200,55,45,${0.1 + a * 0.7})` : `rgba(26,143,76,${0.1 + a * 0.7})`; };
    const head = cm.symbols.slice(0, n).map((s) => `<th style="font-size:11px">${esc(s)}</th>`).join("");
    const body = cm.values.slice(0, n).map((row, i) => `<tr><th style="text-align:left;font-size:11px">${esc(cm.symbols[i])}</th>` +
      row.slice(0, n).map((v, j) => `<td style="background:${hue(v)};text-align:center;font-size:11px;padding:4px">${i === j ? "" : num(v, 2)}</td>`).join("") + "</tr>").join("");
    return `<div style="overflow-x:auto"><table style="width:auto;font-size:11px"><tr><th></th>${head}</tr>${body}</table></div><p class="d" style="font-size:12px;margin-top:6px">Red: move together. Green: move apart. Closer to 0 diversifies better.</p>`;
  }

  // ---------- the history-based risk section ----------
  function riskHTML(port, AN) {
    const AC = window.AnalyticsCore;
    if (!AC || !port.concentration) return "";
    const stats = {};
    for (const r of port.rows) { const s = AN.stocks[r.s]; if (s) stats[r.s] = { vol: s.vol, beta: s.beta, weekly: s.weekly || null, weeklySd: s.weeklySd || null }; }
    const holdings = port.rows.map((r) => ({ s: r.s, weight: r.weightPct || 0 }));
    const pr = AC.portfolioRisk(holdings, stats);
    if (!pr) return card("Portfolio risk from history", "<p class='d'>Not enough history for your holdings yet.</p>");
    const nv = AN.nifty.vol, stress = (p) => pr.beta * p;
    const rowsRisk = pr.riskContrib.map((rc) => {
      const s = AN.stocks[rc.s] || {}, row = port.rows.find((x) => x.s === rc.s) || {};
      return `<tr><td><b>${esc(rc.s)}</b></td><td class="num">${plain(rc.weightPct)}</td><td class="num">${plain(rc.rcPct)}</td><td class="num">${plain(s.vol)}</td><td class="num">${num(s.beta, 2)}</td><td class="num">${plain(s.mdd)}</td><td class="num ${cls(s.r12m)}">${pct(s.r12m)}</td><td class="num ${cls(row.plPct)}">${pct(row.plPct)}</td></tr>`;
    }).join("");
    const kpis = `<div style="display:flex;flex-wrap:wrap;gap:10px;margin:6px 0 12px">` +
      kpi("Portfolio volatility, a year", plain(pr.volPct)) + kpi("Nifty volatility, a year", plain(nv)) +
      kpi("Portfolio beta", num(pr.beta, 2)) + kpi("Diversification ratio", num(pr.diversificationRatio, 2)) +
      kpi("History coverage", plain(pr.coveragePct, 0)) + `</div>`;
    const stressRows = [-10, -20].map((p) => `<tr><td>Nifty falls ${Math.abs(p)}%</td><td class="num dn">${pct(stress(p))}</td><td class="num dn">${rs(port.concentration.totalValue * stress(p) / 100)}</td></tr>`).join("");
    return card("Portfolio risk from history",
      kpis + `<table><tr><th>Stock</th><th class="num">Weight</th><th class="num">Share of risk</th><th class="num">Volatility</th><th class="num">Beta</th><th class="num">Worst fall, 1 year</th><th class="num">1 year return</th><th class="num">Your P&amp;L</th></tr>${rowsRisk}</table>` +
      `<h3 style="font-size:14px;margin:14px 0 6px">Stress test (beta based)</h3><table><tr><th>Scenario</th><th class="num">Estimated portfolio move</th><th class="num">Estimated rupees</th></tr>${stressRows}</table>` +
      `<h3 style="font-size:14px;margin:14px 0 6px">Correlations between your holdings</h3>${heatmap(pr.corrMatrix)}` +
      `<p class="d" style="font-size:12px;margin-top:10px">${esc(pr.volNote)} Holdings without weekly history use an average correlation of ${num(pr.rhoEstimate, 2)}. Estimates from past data, not a forecast.</p>`,
      "How much of the portfolio's risk comes from each stock, measured on the last year of prices.");
  }


  // ---------- corrected sector rotation map (relative rotation): position from 26-week trend and its four-week change ----------
  function rrgHTML(AN) {
    const AC = window.AnalyticsCore;
    const pts = AC && AN && AN.sectors ? AC.rrgPoints(AC.relativeSectors(AN.sectors)) : [];
    if (!pts.length) return "<p class='d'>Sector positions appear after the history run.</p>";
    const W = 320, Hh = 320, P = 28;
    const ext = Math.max(1.5, ...pts.map((p) => Math.max(Math.abs(p.x), Math.abs(p.y)))) * 1.2;
    const X = (x) => P + ((x + ext) / (2 * ext)) * (W - 2 * P), Y = (y) => Hh - P - ((y + ext) / (2 * ext)) * (Hh - 2 * P);
    const col = { Leading: "#1a8f4c", Improving: "#2d6fb5", Weakening: "#b07a10", Lagging: "#c8372d" };
    const sorted = pts.slice().sort((a, b) => (b.x * b.x + b.y * b.y) - (a.x * a.x + a.y * a.y));
    const num = new Map(sorted.map((p, i) => [p.sector, i + 1]));
    const bubbles = pts.map((p) => {
      const r = 9 + Math.min(6, Math.sqrt(p.n || 1));
      return `<g><circle cx="${X(p.x).toFixed(1)}" cy="${Y(p.y).toFixed(1)}" r="${r.toFixed(1)}" fill="${col[p.quadrant]}" fill-opacity=".85"/><text x="${X(p.x).toFixed(1)}" y="${(Y(p.y) + 4).toFixed(1)}" font-size="11" font-weight="700" text-anchor="middle" fill="#fff">${num.get(p.sector)}</text><title>${esc(p.sector)}: ${p.quadrant}</title></g>`;
    }).join("");
    const svg = `<svg viewBox="0 0 ${W} ${Hh}" width="100%" role="img" aria-label="Sector rotation map">
      <rect x="${P}" y="${P}" width="${(W - 2 * P) / 2}" height="${(Hh - 2 * P) / 2}" fill="#2d6fb5" fill-opacity=".08"/>
      <rect x="${W / 2}" y="${P}" width="${(W - 2 * P) / 2}" height="${(Hh - 2 * P) / 2}" fill="#1a8f4c" fill-opacity=".10"/>
      <rect x="${P}" y="${Hh / 2}" width="${(W - 2 * P) / 2}" height="${(Hh - 2 * P) / 2}" fill="#c8372d" fill-opacity=".08"/>
      <rect x="${W / 2}" y="${Hh / 2}" width="${(W - 2 * P) / 2}" height="${(Hh - 2 * P) / 2}" fill="#b07a10" fill-opacity=".08"/>
      <line x1="${W / 2}" y1="${P}" x2="${W / 2}" y2="${Hh - P}" stroke="currentColor" stroke-opacity=".4"/>
      <line x1="${P}" y1="${Hh / 2}" x2="${W - P}" y2="${Hh / 2}" stroke="currentColor" stroke-opacity=".4"/>
      <text x="${P + 6}" y="${P + 14}" font-size="12" fill="currentColor" fill-opacity=".7">Improving</text>
      <text x="${W - P - 6}" y="${P + 14}" font-size="12" text-anchor="end" fill="currentColor" fill-opacity=".7">Leading</text>
      <text x="${P + 6}" y="${Hh - P - 6}" font-size="12" fill="currentColor" fill-opacity=".7">Lagging</text>
      <text x="${W - P - 6}" y="${Hh - P - 6}" font-size="12" text-anchor="end" fill="currentColor" fill-opacity=".7">Weakening</text>
      <text x="${W / 2}" y="${Hh - 4}" font-size="11" text-anchor="middle" fill="currentColor" fill-opacity=".6">ahead of average stock (26 weeks) →</text>
      ${bubbles}</svg>`;
    const legend = `<table style="font-size:12px"><tr><th>#</th><th>Sector</th><th>Position</th><th class="num">Vs average stock</th><th class="num">Trend, 4 weeks</th><th class="num">Stocks</th></tr>` +
      sorted.map((p) => `<tr><td>${num.get(p.sector)}</td><td><b>${esc(p.sector)}</b></td><td><span style="color:${col[p.quadrant]}">${p.quadrant}</span></td><td class="num ${cls(p.x)}">${p.x >= 0 ? "+" : ""}${p.x.toFixed(1)}</td><td class="num ${cls(p.y)}">${p.y >= 0 ? "+" : ""}${p.y.toFixed(1)}</td><td class="num">${p.n || "–"}</td></tr>`).join("") + "</table>";
    return `<div style="max-width:420px;margin:0 auto">${svg}</div>${legend}`;
  }

  // ---------- what to do in each sector: a call, stocks to study, and your holdings there ----------
  const CALL = { Leading: ["Buy or add", "#1a8f4c"], Improving: ["Start small", "#2d6fb5"], Weakening: ["Hold, stop adding", "#b07a10"], Lagging: ["Avoid new buys", "#c8372d"] };
  const entry = (s) => !s ? "–" : !s.above200 ? "Wait: below 200-day average" : s.rsi >= 70 ? "Wait for a dip: overheated" : "Entry open: buy in 3 parts";
  function suggestionsHTML(AN, stocks, port, cap) {
    const AC = window.AnalyticsCore;
    if (!AC || !AN) return "<p class='d'>Loading history…</p>";
    const groups = AC.sectorSuggestions(AN, stocks, { relative: true, quadrants: Object.keys(CALL), perSector: 5, minStocks: 5 });
    if (!groups.length) return "<p class='d'>Not enough sector history or stock data to rank yet.</p>";
    const by = new Map(stocks.map((s) => [s.symbol, s]));
    return groups.map((g) => {
      const [call, col] = CALL[g.quadrant], buy = g.quadrant === "Leading" || g.quadrant === "Improving";
      const mine = port.rows.filter((r) => r.sector === g.sector), weight = mine.reduce((p, r) => p + (r.weightPct || 0), 0), full = weight >= cap;
      const abs = (AN.sectors[g.sector].trail.at(-1) || 100) - 100;
      const picks = buy ? `<table style="font-size:12px"><tr><th>Stock</th><th class="num">Price</th><th class="num">Score</th><th>Entry</th><th>Why</th></tr>` + g.picks.map((p) => `<tr><td><b>${esc(p.sym)}</b>${mine.some((r) => r.s === p.sym) ? " (you own)" : ""}</td><td class="num">${num(by.get(p.sym).price, 1)}</td><td class="num">${p.score.toFixed(0)}</td><td>${full ? "Hold back: at your sector limit" : entry(by.get(p.sym))}</td><td class="d">${esc(p.reasons.slice(0, 3).join(" · "))}</td></tr>`).join("") + "</table>" : "";
      const own = mine.length ? `<p style="font-size:12px;margin:4px 0"><b>Yours (${weight.toFixed(1)}%):</b> ` + mine.map((r) => `${esc(r.s)}: ${full ? "trim toward the " + cap + "% sector limit" : buy && r.above200 ? "can add" : !buy && !r.above200 ? "review, weak trend and sector" : "hold"}`).join("; ") + "</p>" : "";
      return `<details ${buy || mine.length ? "open" : ""} style="margin:10px 0"><summary><b>${esc(g.sector)}</b> · <span style="color:${col}">${call}</span> <span class="d" style="font-size:12px">${g.quadrant}, ${g.x >= 0 ? "+" : ""}${g.x.toFixed(1)} vs average stock, ${abs >= 0 ? "+" : ""}${abs.toFixed(1)} vs Nifty</span></summary>${own}${picks}</details>`;
    }).join("") + `<p class="d" style="font-size:12px">A rule-based screen on past prices, not advice. A sector can lead the average stock and still trail the Nifty. Check results and news before buying.</p>`;
  }

  // ---------- holding periods: short-term and long-term, by sector (classification only, not tax) ----------
  // Open lots from the app's own trade ledger (FIFO), when it has trades. Null when there is no ledger.
  function lotsFromLedger() {
    try {
      const trades = JSON.parse(localStorage.getItem("dl_trades")) || [];
      if (!trades.length || typeof dlTax === "undefined" || !dlTax.ledger) return null;
      const L = dlTax.ledger(trades).openLots || {};
      const out = [];
      for (const [sym, arr] of Object.entries(L)) for (const lot of (Array.isArray(arr) ? arr : [])) {
        const q = +lot.q, p = +lot.p, d = lot.d;
        if (!(q > 0) || !(p >= 0)) continue;
        const date = typeof d === "number" ? new Date(d).toISOString().slice(0, 10) : typeof d === "string" ? d.slice(0, 10) : "";
        out.push({ s: sym, q, p, d: date });
      }
      return out.length ? out : null;
    } catch (e) { return null; }
  }
  function holdingHTML(port, holds) {
    const AC = window.AnalyticsCore;
    if (!AC || !port.rows.length) return "";
    const dateOf = (s) => { const h = holds.find((x) => x.s === s); return h ? h.d || "" : ""; };
    const lots = lotsFromLedger();
    const priceOf = (s) => (port.rows.find((r) => r.s === s) || {}).price;
    const secOf = (s) => (port.rows.find((r) => r.s === s) || {}).sector || "Unknown";
    const rowsIn = lots
      ? lots.filter((l) => priceOf(l.s) != null).map((l) => ({ s: l.s, sector: secOf(l.s), value: l.q * priceOf(l.s), cost: l.q * l.p, pl: (priceOf(l.s) - l.p) * l.q, d: l.d }))
      : port.rows.map((r) => ({ s: r.s, sector: r.sector, value: r.value, cost: r.cost, pl: r.pl, d: dateOf(r.s) }));
    const hp = AC.holdingPeriods(rowsIn);
    if (!hp.items.length) return card("Holding periods", "<p class='d'>Add the purchase date for each holding (in the Portfolio tab) to see short-term and long-term splits here.</p>");
    const t = (k) => hp.byTerm.find((x) => x.term === k) || { holdings: 0, value: 0, pl: 0 };
    const kp = `<div style="display:flex;flex-wrap:wrap;gap:10px;margin:6px 0 12px">` +
      kpi("Long-term (over 12 months)", rs(t("Long-term").value) + " · " + t("Long-term").holdings + " stocks", cls(t("Long-term").pl)) +
      kpi("Short-term (12 months or less)", rs(t("Short-term").value) + " · " + t("Short-term").holdings + " stocks", cls(t("Short-term").pl)) + `</div>`;
    const sec = hp.bySector.map((g) => `<tr><td><b>${esc(g.sector)}</b></td><td class="num">${rs(g.shortValue)}</td><td class="num ${cls(g.shortPl)}">${rs(g.shortPl)}</td><td class="num">${rs(g.longValue)}</td><td class="num ${cls(g.longPl)}">${rs(g.longPl)}</td></tr>`).join("");
    const items = hp.items.slice(0, 15).map((x) => `<tr><td><b>${esc(x.s)}</b></td><td class="num">${num(x.days)}</td><td>${x.term}</td><td class="num ${cls(x.pl)}">${rs(x.pl)}</td></tr>`).join("");
    return card("Holding periods, by sector",
      kp + `<table><tr><th>Sector</th><th class="num">Short-term value</th><th class="num">Short-term P&amp;L</th><th class="num">Long-term value</th><th class="num">Long-term P&amp;L</th></tr>${sec}</table>` +
      (lots ? `<p class="d" style="font-size:12px">Split by each open lot from your trade ledger (first in, first out).</p>` : `<p class="d" style="font-size:12px">Split by the purchase date of each holding. Add your trades in the Tax or Portfolio tab to see each lot.</p>`) +
      `<h3 style="font-size:14px;margin:14px 0 6px">Oldest holdings first</h3><table><tr><th>Stock</th><th class="num">Days held</th><th>Term</th><th class="num">P&amp;L</th></tr>${items}</table>` +
      `<p class="d" style="font-size:12px;margin-top:8px">This only sorts holdings by how long you have held them, using the purchase date you entered. It is not a tax calculation. Tax rules and rates change, so check with a tax adviser before acting on it.</p>`,
      "Short-term means held 12 months or less; long-term means over 12 months, the usual split for listed shares in India.");
  }

  // ---------- background load of the history file ----------
  let AN = null, ANP = null, FULL = null, BT = null;
  function scoreHTML() {
    if (!BT) return "";
    const rows = Object.entries(BT.horizons).map(([h, q]) => ["Leading", "Improving", "Weakening", "Lagging"].filter((k) => q[k]).map((k) => `<tr><td>${h}</td><td><b>${k}</b></td><td class="num ${cls(q[k].avg)}">${pct(q[k].avg)}</td><td class="num">${q[k].beat}%</td><td class="num dn">${pct(q[k].worst)}</td><td class="num">${q[k].n}</td></tr>`).join("")).join("");
    return card("Sector calls: track record", `<table><tr><th>After</th><th>Call group</th><th class="num">Average vs Nifty</th><th class="num">Beat Nifty</th><th class="num">Worst vs Nifty</th><th class="num">Cases</th></tr>${rows}</table><p class="d" style="font-size:12px">Compare the groups with each other: even Lagging can show a gain against the Nifty here, because this averages all stocks equally. Tests whole sectors, not the listed stock picks. Uses today's stock list and sector names, so failed companies are largely missing and results look better than real. Periods overlap.</p>`, esc(BT.from) + " to " + esc(BT.to) + ", after " + BT.costPct + "% cost.");
  }
  // The whole NSE list, with the same sector names as the history file, plus any live prices already loaded.
  function universe() {
    if (!FULL) return D.stocks;
    const m = new Map(FULL.map((s) => [s.symbol, s]));
    for (const s of D.stocks) { const b = m.get(s.symbol); m.set(s.symbol, b ? { ...b, price: s.price ?? b.price, chg1d: s.chg1d ?? b.chg1d } : s); }
    return [...m.values()];
  }
  function loadHistory() {
    if (ANP) return;
    const get = (u) => fetch(u, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    ANP = Promise.all([get("analytics-history.json"), get("data-list.json"), get("sector-backtest.json")])
      .then(([j, list, bt]) => { AN = j; BT = bt && bt.horizons ? bt : null; FULL = list && list.stocks ? list.stocks : null; if (typeof tab !== "undefined" && tab === "Sectors" && typeof render === "function") render(); });
  }


  // ---------- benchmark: your holdings since purchase against the Nifty over the same months ----------
  function benchHTML(port, AN, holds) {
    const AC = window.AnalyticsCore;
    if (!AC || !AN || !AN.monthly || !port.rows.length) return "";
    const dateOf = (s) => { const h = holds.find((x) => x.s === s); return h ? h.d || "" : ""; };
    const input = port.rows.map((r) => ({ s: r.s, weight: r.weightPct || 0, a: r.avgCost, price: r.price, d: dateOf(r.s) }));
    const b = AC.benchmarkHoldings(input, AN.monthly);
    if (!b.total) return card("Benchmark: your holdings against the Nifty", "<p class='d'>Not enough month-end history for your holdings yet.</p>");
    const kpis = `<div style="display:flex;flex-wrap:wrap;gap:10px;margin:6px 0 12px">` +
      kpi("Holdings beating the Nifty", b.beatCount + " of " + b.total) +
      kpi("Your return, weighted", pct(b.weightedStock), cls(b.weightedStock)) +
      kpi("Nifty over the same periods", pct(b.weightedNifty), cls(b.weightedNifty)) +
      kpi("Excess return, weighted", pct(b.weightedExcess), cls(b.weightedExcess)) + `</div>`;
    const rowsHTML = b.rows.map((r) => `<tr><td><b>${esc(r.s)}</b></td><td class="num">${plain(r.weight)}</td><td class="num ${cls(r.stockRet)}">${pct(r.stockRet)}</td><td class="num">${pct(r.niftyRet)}</td><td class="num ${cls(r.excess)}">${pct(r.excess)}</td><td>${r.beat ? "<span class='up'>beat</span>" : "<span class='dn'>behind</span>"}</td></tr>`).join("");
    return card("Benchmark: your holdings against the Nifty",
      kpis + `<table><tr><th>Stock</th><th class="num">Weight</th><th class="num">Your return</th><th class="num">Nifty, same period</th><th class="num">Excess</th><th>Result</th></tr>${rowsHTML}</table>`,
      "Each holding from the month you bought it, against the Nifty over the same months. Your return uses your average cost. The Nifty figure runs to the last month-end in the history, so it can trail today by a few weeks. Excess is the gap; positive means the holding beat the market.");
  }

  // ---------- factors: how your holdings lean toward value, quality, momentum and size ----------
  function factorHTML(port, stocks) {
    const AC = window.AnalyticsCore;
    if (!AC || !port.rows.length) return "";
    const fx = AC.factorExposure(port.rows.map((r) => ({ s: r.s, weight: r.weightPct || 0 })), stocks);
    if (!fx.holdingsScored) return card("Factor exposure", "<p class='d'>Not enough fundamentals for your holdings yet.</p>");
    const bars = fx.summary.map((f) => {
      const sc = f.score == null ? 0 : f.score;
      return `<div style="display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin:6px 0"><div style="flex:0 0 110px"><b>${esc(f.label)}</b></div>
        <div style="flex:1;height:10px;background:var(--line,#ddd);border-radius:5px;position:relative;overflow:hidden"><span style="position:absolute;left:0;top:0;bottom:0;width:${sc}%;background:${sc >= 60 ? "#1a8f4c" : sc <= 40 ? "#c8372d" : "#8a8f96"}"></span></div>
        <div style="flex:0 0 58px;text-align:right" class="num">${f.score == null ? "–" : f.score}</div>
        <div style="flex:1 1 120px;min-width:0;font-size:12px" class="d">${esc(f.tilt)}${f.coveragePct != null && f.coveragePct < 100 ? " · covers " + f.coveragePct + "% of portfolio" : ""}</div></div>`;
    }).join("");
    const rowsHTML = fx.rows.slice().sort((a, b) => b.weight - a.weight).map((r) => `<tr><td><b>${esc(r.s)}</b></td><td class="num">${plain(r.weight)}</td>` +
      ["value", "quality", "momentum", "size"].map((k) => `<td class="num">${r.scores[k] == null ? "–" : r.scores[k]}</td>`).join("") + "</tr>").join("");
    return card("Factor exposure",
      bars + `<table><tr><th>Stock</th><th class="num">Weight</th><th class="num">Value</th><th class="num">Quality</th><th class="num">Momentum</th><th class="num">Small size</th></tr>${rowsHTML}</table>`,
      "Scores run from 0 (bottom of the market on that factor) to 100 (top). Above 60 is a tilt toward the factor; below 40 is a tilt away. Quality is capped for stocks with debt above one times equity. Information only.");
  }

  function build() {
    if (typeof D === "undefined" || !D || !D.stocks || !window.SectorCore) return "";
    const SC = window.SectorCore;
    const holds = typeof H !== "undefined" && Array.isArray(H) ? H : [];
    const cap = typeof SECCAP !== "undefined" ? SECCAP : 25;
    const nifty = D.niftyRet6m ?? null;
    const stocks = universe();
    const sec = SC.sectorStats(stocks, nifty);
    const port = SC.portfolio(stocks, holds, cap);
    const maxR6 = Math.max(1, ...sec.map((s) => Math.abs(s.vsNifty6m || 0)));
    const maxChg = Math.max(1, ...sec.map((s) => Math.abs(s.chg1d || 0)));
    const table = `<table><tr><th>Sector</th><th>Stocks</th><th>6M vs Nifty</th><th>Today</th><th>Above 200 day avg</th><th class="num">PE</th><th class="num">Profit growth</th></tr>` +
      sec.map((s) => `<tr><td><b>${esc(s.sector)}</b></td><td>${s.stocks}</td>
        <td>${bar(s.vsNifty6m, maxR6, s.vsNifty6m >= 0 ? "#1a8f4c" : "#c8372d")} <span class="${cls(s.vsNifty6m)}">${pct(s.vsNifty6m)}</span></td>
        <td>${bar(s.chg1d, maxChg, s.chg1d >= 0 ? "#1a8f4c" : "#c8372d")} <span class="${cls(s.chg1d)}">${pct(s.chg1d)}</span></td>
        <td>${bar(s.breadthPct - 50, 50, "#2d6fb5")} ${s.breadthPct == null ? "–" : s.breadthPct + "%"}</td>
        <td class="num">${num(s.medianPE, 1)}</td><td class="num ${cls(s.medianProfitGrowth)}">${pct(s.medianProfitGrowth)}</td></tr>`).join("") + "</table>";
    let out = card("Sector table", table, "Sorted by six-month return against the Nifty. Bars show the size of each number.");
    out += card("Sector rotation", AN ? rrgHTML(AN) : "<p class='d'>Loading history…</p>",
      "Each bubble is a sector. Across: how far it is ahead of the average stock over 26 weeks. Up or down: whether that lead has grown or shrunk over the last four weeks. Leading sectors are ahead and growing; Improving sectors are behind but turning up.");
    loadHistory();
    if (AN) out += card("Sector rotation: what to do now", suggestionsHTML(AN, stocks, port, cap), "History as of " + esc(AN.asOf) + ". Stocks are ranked by momentum, relative strength, trend, score and lower volatility.");
    out += scoreHTML();
    const sectorsHist = AN ? AN.sectors : null;
    out += card("Sector trends, 26 weeks against the Nifty", sectorsHist ? trailsHTML(sectorsHist) : "<p class='d'>Loading history…</p>",
      "How each sector has moved against the Nifty over the last six months. The line rising means the sector is gaining on the market.");
    if (port.concentration) {
      const c = port.concentration;
      const kp = `<div style="display:flex;flex-wrap:wrap;gap:10px;margin:6px 0 12px">` +
        kpi("Total value", rs(c.totalValue)) + kpi("Profit or loss", rs(c.plValue) + " (" + pct(c.plPct) + ")", cls(c.plValue)) +
        kpi("Today", rs(c.todayValue), cls(c.todayValue)) + kpi("Top holding", plain(c.topHoldingPct)) +
        kpi("Top five", plain(c.top5Pct)) + kpi("Effective holdings", num(c.effectiveHoldings, 1)) + `</div>`;
      const maxW = Math.max(1, ...port.sectors.map((s) => Math.max(s.weightPct, s.marketWeightPct || 0)));
      const secBars = port.sectors.map((s) => `<tr><td><b>${esc(s.sector)}</b>${s.overLimit ? ` <span class="dn">over ${cap}% limit</span>` : ""}</td>
        <td>${bar(s.weightPct, maxW, "#2d6fb5")} ${plain(s.weightPct)} yours</td>
        <td>${bar(s.marketWeightPct, maxW, "#8a8f96")} ${plain(s.marketWeightPct)} market</td>
        <td class="num ${cls(s.activeWeightPct)}">${pct(s.activeWeightPct)}</td>
        <td class="num ${cls(s.plValue)}">${rs(s.plValue)}</td><td class="num ${cls(s.todayValue)}">${rs(s.todayValue)}</td></tr>`).join("");
      out += card("Your portfolio by sector", kp + `<table><tr><th>Sector</th><th>Your weight</th><th>Market weight</th><th class="num">Over or under</th><th class="num">Profit or loss</th><th class="num">Today</th></tr>${secBars}</table>`,
        "Your weight against the market's (market-cap weights, a stand-in for the index). Sectors above your limit are flagged.");
      out += factorHTML(port, stocks);
      out += holdingHTML(port, holds);
      if (AN) out += riskHTML(port, AN);
      if (AN) out += benchHTML(port, AN, holds);
      else out += card("Portfolio risk from history", "<p class='d'>Loading history…</p>");
    } else {
      out += card("Your portfolio", "<p class='d'>Add holdings in the Portfolio tab to see your sector weights, risk and P&amp;L here.</p>");
    }
    return out;
  }

  // Replaces the Sectors tab content. If the data is not ready, the original view stays.
  const r0 = render;
  render = function () {
    r0();
    if (tab !== "Sectors" || !$("app")) return;
    try { const h = build(); if (h) $("app").innerHTML = '<div id="secview">' + h + "</div>"; }
    catch (e) { console.error("Sector view:", e); }
  };
  window.__sectorBuild = build;   // for tests
})();
