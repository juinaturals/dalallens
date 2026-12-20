// Plan tab: build a core-and-satellite portfolio plan (educational). Uses buildplan-core.js.
(function () {
  const S = { form: { amount: 10000, years: 10, risk: "balanced", stocks: "" }, out: null, msg: "" };
  let SECTORS = null, PRICES = {};
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const rs = n => "₹" + Math.round(Number(n) || 0).toLocaleString("en-IN");

  // Look up each stock's sector from the published data, so the user does not have to type it.
  async function loadSectors() {
    if (SECTORS) return SECTORS;
    SECTORS = {};
    // The slim list file (about 2,300 stocks, no price history) first. The 36-stock file is only a fallback if it cannot be loaded.
    for (const url of ["data-list.json", "data.json"]) {
      try {
        const r = await fetch(url, { cache: "no-cache" });
        if (!r.ok) continue;
        const j = await r.json();
        const list = (j.stocks || []).filter(s => s && s.symbol);
        if (!list.length) continue;
        list.forEach(s => { if (!SECTORS[s.symbol]) { SECTORS[s.symbol] = s.sector || "Unknown"; PRICES[s.symbol] = s.price; } });
        break; // one good file is enough; do not download the second
      } catch (e) { /* that file is missing or broken: try the next one */ }
    }
    return SECTORS;
  }

  async function go() {
    const v = id => document.getElementById(id);
    S.form = { amount: v("pAmt").value, years: v("pYrs").value, risk: v("pRisk").value, stocks: v("pStk").value };
    const sec = await loadSectors();
    const list = String(S.form.stocks).split(/[,\s]+/).filter(Boolean).map(s => {
      const sym = s.toUpperCase();
      return { sym, sector: sec[sym] || "Unknown" };
    });
    const r = DLBuildPlan.plan({ amount: S.form.amount, years: S.form.years, risk: S.form.risk, stocks: list });
    S.out = r.error ? null : r;
    S.msg = r.error || "";
    render();
  }

  // Your saved holdings compared with the plan. Reads dl_holds (this browser only) and the published prices.
  async function gapRefresh() {
    const sec = await loadSectors();
    let holds = [];
    try { holds = JSON.parse(localStorage.getItem("dl_holds")) || []; } catch (e) { holds = []; }
    S.gap = DLBuildPlan.gapView(Array.isArray(holds) ? holds : [], PRICES, sec, S.form.risk || "balanced");
    S.gapAt = Date.now();
    render();
  }

  function gapCard() {
    const g = S.gap;
    if (!g) return "";
    if (g.error) return "";
    if (!g.total) return `<div class="card"><h3 style="margin:0">Your holdings vs the plan</h3><p class="d">${esc((g.notes || [])[0] || "No holdings yet.")}</p></div>`;
    const over = g.perStock.filter(x => x.over).map(x => `<tr><td>${esc(x.sym)}</td><td>${esc(x.sector)}</td><td style="text-align:right">${rs(x.value)}</td><td style="text-align:right">${x.pct.toFixed(1)}% (limit ${esc(x.max)}%)</td></tr>`).join("");
    const notes = g.notes.map(n => `<li>${esc(n)}</li>`).join("");
    return `<div class="card"><h3 style="margin:0">Your holdings vs the plan (${esc(g.riskLabel)})</h3>
      <table><tr><td>Total priced holdings</td><td style="text-align:right">${rs(g.total)}</td></tr>
      <tr><td>Index funds (core)</td><td style="text-align:right">${rs(g.core.value)} (${g.core.pct.toFixed(0)}%, target ${esc(g.core.target)}%)</td></tr>
      <tr><td>Individual stocks</td><td style="text-align:right">${rs(g.satellites.value)} (${g.satellites.pct.toFixed(0)}%)</td></tr></table>
      ${over ? `<table style="margin-top:8px"><tr><th style="text-align:left">Stock</th><th style="text-align:left">Sector</th><th style="text-align:right">Value</th><th style="text-align:right">Share</th></tr>${over}</table>` : ""}
      <ul style="margin-top:8px">${notes}</ul>
      <p class="d">Core funds are the symbols in CORE_SYMBOLS (buildplan-core.js). Check that list matches the funds you hold. Educational only, not investment advice.</p></div>`;
  }

  function view() {
    const f = S.form;
    const form = `<div class="card"><h3 style="margin:0">Build a portfolio plan</h3>
      <p class="d">A core-and-satellite plan: most money in broad index funds, a few individual stocks around them. Educational only, not investment advice.</p>
      <div class="row" style="gap:6px;flex-wrap:wrap;margin:8px 0">
        <label>Monthly amount (₹)<br><input id="pAmt" type="number" min="500" step="500" value="${esc(f.amount)}" style="width:130px"></label>
        <label>Years<br><input id="pYrs" type="number" min="1" max="40" value="${esc(f.years)}" style="width:80px"></label>
        <label>Risk<br><select id="pRisk">${Object.entries(DLBuildPlan.RISK).map(([k, c]) => `<option value="${k}" ${k === f.risk ? "selected" : ""}>${c.label}</option>`).join("")}</select></label>
      </div>
      <label>Individual stocks (optional, comma separated)<br><input id="pStk" value="${esc(f.stocks)}" placeholder="e.g. TCS, INFY" style="width:100%"></label>
      <div class="row" style="margin-top:8px"><button class="btn" onclick="DLPlan.go()">Build plan</button></div>
      ${S.msg ? `<p style="margin:8px 0;color:#c2410c">${esc(S.msg)}</p>` : ""}</div>`;
    if (!S.out) return form;
    const o = S.out;
    const sats = o.satellites.length
      ? o.satellites.map(s => `<tr><td>${esc(s.sym)}</td><td>${esc(s.sector)}</td><td style="text-align:right">${rs(s.amount)}</td></tr>`).join("")
      : `<tr><td colspan="3" class="d">No individual stocks chosen. The whole amount goes to the core.</td></tr>`;
    const warn = o.warnings.length ? `<div class="card" style="border:1px solid #d97706"><b>Check these</b><ul>${o.warnings.map(w => `<li>${esc(w)}</li>`).join("")}</ul></div>` : "";
    const proj = o.projections.map(p => `<tr><td>${esc(p.annualPct)}% a year</td><td style="text-align:right">${rs(p.invested)}</td><td style="text-align:right">${rs(p.value)}</td></tr>`).join("");
    return form + `<div class="card"><h3 style="margin:0">Your monthly split (${esc(o.riskLabel)})</h3>
      <table><tr><td>Core: broad index funds</td><td style="text-align:right">${rs(o.core.amount)} (${esc(o.core.pct)}%)</td></tr>
      ${sats}</table>
      <p class="d">${esc(o.core.note)}</p></div>
      ${warn}
      ${gapCard()}
      <div class="card"><h3 style="margin:0">What it could look like (illustrative)</h3>
      <table><tr><th style="text-align:left">Assumed return</th><th style="text-align:right">Invested</th><th style="text-align:right">Value</th></tr>${proj}</table>
      <p class="d">These are fixed example rates, not forecasts. Returns vary and can be negative.</p></div>
      <div class="card"><p class="d">${esc(o.disclaimer)}</p></div>`;
  }

  window.DLPlan = Object.assign(window.DLPlan || {}, { go, gapRefresh }); // merge: planner.js also exports DLPlan (sip, health, rebalance)
  if (typeof TABS !== "undefined" && !TABS.includes("Build plan")) TABS.push("Build plan");
  if (typeof ICON !== "undefined") ICON["Build plan"] = "🧭";
  const rPrev = render;
  render = function () {
    if (tab === "Build plan") {
      nav(); $("app").innerHTML = view();
      if (!S.gapAt || Date.now() - S.gapAt > 30000) gapRefresh();
      return;
    }
    rPrev();
  };
})();
