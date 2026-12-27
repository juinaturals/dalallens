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
  function rotationSVG(points) {
    if (!points.length) return "<p class='d'>Not enough data for the rotation map yet.</p>";
    const W = 360, Hh = 280, P = 36;
    const m = Math.max(3, ...points.map((p) => Math.max(Math.abs(p.x), Math.abs(p.y)))) * 1.15;
    const X = (x) => P + ((x + m) / (2 * m)) * (W - 2 * P), Y = (y) => Hh - P - ((y + m) / (2 * m)) * (Hh - 2 * P);
    const col = { Leading: "#1a8f4c", Improving: "#2d6fb5", Weakening: "#b07a10", Lagging: "#c8372d" };
    const dots = points.map((p) => {
      const r = 4 + Math.min(10, Math.sqrt(p.size || 1));
      const right = X(p.x) > W - 110;
      return `<circle cx="${X(p.x).toFixed(1)}" cy="${Y(p.y).toFixed(1)}" r="${r.toFixed(1)}" fill="${col[p.quadrant]}" fill-opacity=".75"><title>${esc(p.sector)}: ${p.quadrant}. 6M vs Nifty ${pct(p.x)}, today ${pct(p.y)}, ${p.size} stocks</title></circle><text x="${(X(p.x) + (right ? -8 : 8)).toFixed(1)}" y="${(Y(p.y) + 3).toFixed(1)}" font-size="10" text-anchor="${right ? "end" : "start"}" fill="currentColor">${esc(p.sector)}</text>`;
    }).join("");
    return `<svg viewBox="0 0 ${W} ${Hh}" width="100%" role="img" aria-label="Sector rotation map">
      <rect x="${P}" y="${P}" width="${(W - 2 * P) / 2}" height="${(Hh - 2 * P) / 2}" fill="#2d6fb5" fill-opacity=".05"/>
      <rect x="${W / 2}" y="${P}" width="${(W - 2 * P) / 2}" height="${(Hh - 2 * P) / 2}" fill="#1a8f4c" fill-opacity=".06"/>
      <rect x="${P}" y="${Hh / 2}" width="${(W - 2 * P) / 2}" height="${(Hh - 2 * P) / 2}" fill="#c8372d" fill-opacity=".05"/>
      <rect x="${W / 2}" y="${Hh / 2}" width="${(W - 2 * P) / 2}" height="${(Hh - 2 * P) / 2}" fill="#b07a10" fill-opacity=".05"/>
      <line x1="${W / 2}" y1="${P}" x2="${W / 2}" y2="${Hh - P}" stroke="currentColor" stroke-opacity=".35"/>
      <line x1="${P}" y1="${Hh / 2}" x2="${W - P}" y2="${Hh / 2}" stroke="currentColor" stroke-opacity=".35"/>
      <text x="${P + 4}" y="${P + 12}" font-size="10" fill="currentColor" fill-opacity=".6">Improving</text>
      <text x="${W - P - 4}" y="${P + 12}" font-size="10" text-anchor="end" fill="currentColor" fill-opacity=".6">Leading</text>
      <text x="${P + 4}" y="${Hh - P - 4}" font-size="10" fill="currentColor" fill-opacity=".6">Lagging</text>
      <text x="${W - P - 4}" y="${Hh - P - 4}" font-size="10" text-anchor="end" fill="currentColor" fill-opacity=".6">Weakening</text>
      <text x="${W / 2}" y="${Hh - 6}" font-size="10" text-anchor="middle" fill="currentColor" fill-opacity=".6">6-month return vs Nifty →</text>
      <text x="10" y="${Hh / 2}" font-size="10" fill="currentColor" fill-opacity=".6" transform="rotate(-90 10 ${Hh / 2})" text-anchor="middle">today →</text>
      ${dots}</svg>`;
  }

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

  // ---------- background load of the history file ----------
  let AN = null, ANP = null;
  function loadHistory() {
    if (ANP) return;
    ANP = fetch("analytics-history.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
      .then((j) => { AN = j; if (typeof tab !== "undefined" && tab === "Sectors" && typeof render === "function") render(); });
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
      return `<div style="display:flex;align-items:center;gap:10px;margin:6px 0"><div style="flex:0 0 110px"><b>${esc(f.label)}</b></div>
        <div style="flex:1;height:10px;background:var(--line,#ddd);border-radius:5px;position:relative;overflow:hidden"><span style="position:absolute;left:0;top:0;bottom:0;width:${sc}%;background:${sc >= 60 ? "#1a8f4c" : sc <= 40 ? "#c8372d" : "#8a8f96"}"></span></div>
        <div style="flex:0 0 58px;text-align:right" class="num">${f.score == null ? "–" : f.score}</div>
        <div style="flex:0 0 190px;font-size:12px" class="d">${esc(f.tilt)}${f.coveragePct != null && f.coveragePct < 100 ? " · covers " + f.coveragePct + "% of portfolio" : ""}</div></div>`;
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
    const sec = SC.sectorStats(D.stocks, nifty);
    const port = SC.portfolio(D.stocks, holds, cap);
    const maxR6 = Math.max(1, ...sec.map((s) => Math.abs(s.vsNifty6m || 0)));
    const maxChg = Math.max(1, ...sec.map((s) => Math.abs(s.chg1d || 0)));
    const table = `<table><tr><th>Sector</th><th>Stocks</th><th>6M vs Nifty</th><th>Today</th><th>Above 200 day avg</th><th class="num">PE</th><th class="num">Profit growth</th></tr>` +
      sec.map((s) => `<tr><td><b>${esc(s.sector)}</b></td><td>${s.stocks}</td>
        <td>${bar(s.vsNifty6m, maxR6, s.vsNifty6m >= 0 ? "#1a8f4c" : "#c8372d")} <span class="${cls(s.vsNifty6m)}">${pct(s.vsNifty6m)}</span></td>
        <td>${bar(s.chg1d, maxChg, s.chg1d >= 0 ? "#1a8f4c" : "#c8372d")} <span class="${cls(s.chg1d)}">${pct(s.chg1d)}</span></td>
        <td>${bar(s.breadthPct - 50, 50, "#2d6fb5")} ${s.breadthPct == null ? "–" : s.breadthPct + "%"}</td>
        <td class="num">${num(s.medianPE, 1)}</td><td class="num ${cls(s.medianProfitGrowth)}">${pct(s.medianProfitGrowth)}</td></tr>`).join("") + "</table>";
    let out = card("Sector table", table, "Sorted by six-month return against the Nifty. Bars show the size of each number.");
    out += card("Sector rotation map", rotationSVG(SC.rotation(sec)),
      "Leading: beating the Nifty over six months and up today. Improving and Weakening show a change in direction. Bubble size is the number of stocks.");
    loadHistory();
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
      out += factorHTML(port, D.stocks);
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
