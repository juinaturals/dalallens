// Smart money (FII/DII flows, bulk and block deals, insider trades, promoter pledge) and "can I get out?" checks
// (surveillance lists, price band, circuit hits, days to exit). Data: public/inst/*.json, built nightly by inst-data.yml.
// Nothing is shown as fact unless a source returned it. A feed that did not work says so, with the reason. Educational only.
(function () {
  "use strict";
  if (typeof document === "undefined" || typeof TABS === "undefined") return;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const f0 = (n) => Number(n).toLocaleString("en-IN", { maximumFractionDigits: 0 });
  const inr = (n) => "₹" + f0(n);
  const cr = (n) => (n == null ? "–" : (n >= 0 ? "+" : "−") + "₹" + f0(Math.abs(n)) + " cr");
  const lsGet = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage full or blocked */ } };

  const S = { data: {}, status: null, loaded: false, loading: false, dd: null, series: {}, band: {}, bandAsked: new Set(), probe: null, probing: false, filter: "all", msg: "", P: null };
  const NAMES = ["flows", "deals", "insider", "pledge", "surv", "status"];
  const getJson = (u) => fetch(u, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);

  function redraw() { try { if (typeof softRender === "function") softRender(); else if (typeof render === "function") render(); } catch (e) { /* next tick */ } }
  async function load() {
    if (S.loaded || S.loading) return; S.loading = true;
    try { S.P = await import("./inst-parse.mjs"); } catch (e) { S.P = null; }
    const parts = await Promise.all([...NAMES.map((n) => getJson("inst/" + n + ".json")), getJson("deliv.json")]);
    NAMES.forEach((n, i) => { S.data[n] = parts[i]; });
    S.data.deliv = parts[NAMES.length];
    S.status = S.data.status; S.loaded = true; S.loading = false;
    loadDD(); redraw();
  }
  // 20-day average traded value (Rs crore) for every stock, from the nightly daily file
  async function loadDD() {
    if (S.dd) return S.dd;
    try {
      const r = await fetch("/dd.bin?" + Math.floor(Date.now() / 36e5));
      S.dd = JSON.parse(await new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).text());
    } catch (e) { S.dd = { cols: [], rows: {} }; }
    redraw(); return S.dd;
  }
  const tov = (sym) => { const d = S.dd, r = d && d.rows && d.rows[sym]; return r ? r[d.cols.indexOf("tov")] : null; };
  window.dlTov = tov;

  // ---- manual deals the person imported (a file downloaded from NSE or BSE) ----
  const manual = () => lsGet("dl_inst_manual", []);
  function allDeals() {
    const a = (S.data.deals && S.data.deals.rows) || [], m = manual(), seen = new Set(), out = [];
    for (const x of [...m, ...a]) { const k = [x.date, x.sym, x.client, x.side, x.qty].join("|"); if (!seen.has(k)) { seen.add(k); out.push(x); } }
    return out.sort((x, y) => y.date.localeCompare(x.date));
  }
  const bundle = () => ({ deals: allDeals(), insider: (S.data.insider && S.data.insider.rows) || [], pledge: (S.data.pledge && S.data.pledge.map) || {}, deliv: S.data.deliv || null });
  const mine = () => [...new Set([...(typeof H !== "undefined" ? H.map((h) => h.s) : []), ...(typeof WL !== "undefined" ? WL : [])])];
  const held = () => [...new Set((typeof H !== "undefined" ? H : []).map((h) => h.s))];
  const activity = (sym, days) => (S.P ? S.P.activity(sym, bundle(), days || 30) : { lines: [], flags: {} });

  // ---- exit risk ----
  function ensureSeries(sym) {
    if (sym in S.series) return S.series[sym];
    S.series[sym] = null;
    fetch("/api/series/" + encodeURIComponent(sym)).then((r) => (r.ok ? r.json() : null)).then((x) => { S.series[sym] = x && x.c ? x.c.slice(-70) : []; redraw(); }).catch(() => { S.series[sym] = []; });
    return null;
  }
  function ensureBands(syms) {
    const need = syms.filter((s) => !S.bandAsked.has(s)).slice(0, 20); if (!need.length) return;
    need.forEach((s) => S.bandAsked.add(s));
    fetch("/api/surv?symbols=" + encodeURIComponent(need.join(","))).then((r) => (r.ok ? r.json() : null)).then((j) => { if (j && j.quotes) { Object.assign(S.band, j.quotes); redraw(); } }).catch(() => {});
  }
  const priceOf = (sym) => (typeof dlPx === "function" && dlPx(sym)) || ((typeof get === "function" && get(sym)) || {}).price || 0;
  function exitRisk(sym, valueRs) {
    if (typeof DLSurv === "undefined") return null;
    const surv = S.data.surv || {}, b = S.band[sym], c = S.series[sym];
    const a = DLSurv.assess({ sym, value: valueRs, tov: tov(sym), surv, band: b && b.band > 0 ? b.band : null, circuit: c && c.length ? DLSurv.circuitStats(c) : null });
    // NSE's own surveillance field from the live lookup, when the nightly lists did not carry it
    if (b && b.surv && !a.flags.some((f) => f.kind === "asm" || f.kind === "gsm")) { a.flags.unshift({ level: "medium", kind: "asm", text: "NSE shows it under surveillance (" + (b.desc || b.surv) + ")." }); if (a.level === "low" || a.level === "unknown") a.level = "medium"; }
    return a;
  }
  window.dlExitRisk = exitRisk;
  window.dlBandInfo = (sym) => S.band[sym] || null;
  window.dlInstReady = load;
  window.dlInstWatch = (syms) => { load(); const u = [...new Set(syms)]; ensureBands(u); u.forEach(ensureSeries); };

  const TONE = { high: "dn", medium: "wn", low: "up", unknown: "k" };
  const WORD = { high: "High", medium: "Medium", low: "Low", unknown: "Unknown" };
  const chip = (lv) => `<span class="tag ${lv === "high" ? "b" : lv === "low" ? "s" : ""}" style="${lv === "medium" ? "color:var(--wn);border-color:var(--wn)" : ""}">${WORD[lv] || lv}</span>`;

  function holdingRows() {
    const lots = {}; (typeof H !== "undefined" ? H : []).forEach((h) => { const o = lots[h.s] || (lots[h.s] = { s: h.s, q: 0 }); o.q += h.q; });
    const syms = Object.keys(lots); ensureBands(syms); syms.forEach(ensureSeries);
    return syms.map((s) => { const px = priceOf(s), val = px * lots[s].q; return { s, q: lots[s].q, val, risk: exitRisk(s, val), act: activity(s, 30) }; });
  }
  const order = { high: 0, medium: 1, unknown: 2, low: 3 };

  // ---- cards ----
  function riskCard(compact) {
    if (typeof H === "undefined" || !H.length) return "";
    const rows = holdingRows().sort((a, b) => (order[a.risk && a.risk.level] ?? 4) - (order[b.risk && b.risk.level] ?? 4) || b.val - a.val);
    const flagged = rows.filter((r) => r.risk && (r.risk.level === "high" || r.risk.level === "medium") || r.act.flags.insiderSell || r.act.flags.dealSell || r.act.flags.pledgeHigh);
    const shown = compact ? flagged.slice(0, 6) : rows;
    const nodata = !S.data.surv ? `<p class="k">Surveillance lists are not built yet (Actions: Institutional data), so only liquidity, price band and circuit hits are checked.</p>` : "";
    return `<div class="card" id="exitrisk"><h3>Can you get out? ${flagged.length ? `<span class="tag b">${flagged.length} to look at</span>` : ""}</h3>
    <p class="d">Surveillance stage, price band, circuit hits and how many days selling would take at 10% of a day's traded value. Not a sell signal.</p>${nodata}
    ${shown.length ? shown.map((r) => `<div style="padding:7px 0;border-top:1px solid var(--bd)"><b data-s="${esc(r.s)}" onclick="openStock(this.dataset.s)" style="cursor:pointer">${esc(r.s)}</b> ${r.risk ? chip(r.risk.level) : ""} <span class="k">${r.val ? inr(r.val) : "no price"}${r.risk && r.risk.daysToExit != null ? " · " + (r.risk.daysToExit < 1 ? "under a day" : r.risk.daysToExit.toFixed(r.risk.daysToExit < 10 ? 1 : 0) + " days") + " to exit" : ""}</span>
      ${r.risk ? r.risk.flags.filter((x) => x.level !== "low").slice(0, compact ? 1 : 4).map((x) => `<div class="k ${TONE[x.level]}">• ${esc(x.text)}</div>`).join("") : ""}
      ${r.act.lines.slice(0, compact ? 1 : 3).map((l) => `<div class="k">• ${esc(l)}</div>`).join("")}</div>`).join("") : `<p class="d">Nothing stands out among your holdings.</p>`}
    ${compact ? `<p class="d"><button class="chip" onclick="go('Smart money')">Open Smart money</button></p>` : ""}</div>`;
  }
  function flowCard(full) {
    const fl = S.data.flows, sm = fl && S.P ? S.P.flowSummary(fl.rows) : null;
    if (!sm) return `<div class="card"><h3>FII and DII flows</h3><p class="d">${S.loaded ? "No flow data yet. Run Actions → Institutional data, or check the source status below." : "Loading…"}</p></div>`;
    const days = fl.rows.filter((x) => x.fii && x.dii).slice(-20), mx = Math.max(1, ...days.flatMap((x) => [Math.abs(x.fii.net), Math.abs(x.dii.net)]));
    const bw = 600 / days.length, y = (v) => 50 - v / mx * 44;
    const bars = days.map((x, i) => { const x0 = 6 + i * bw; return `<rect x="${x0 + 1}" y="${Math.min(y(x.fii.net), 50)}" width="${bw / 2 - 1}" height="${Math.max(1, Math.abs(y(x.fii.net) - 50))}" fill="${x.fii.net >= 0 ? "var(--up)" : "var(--dn)"}"/><rect x="${x0 + bw / 2}" y="${Math.min(y(x.dii.net), 50)}" width="${bw / 2 - 1}" height="${Math.max(1, Math.abs(y(x.dii.net) - 50))}" fill="var(--ac)" opacity=".7"/>`; }).join("");
    const line = (n, k) => `<span class="${sm[k] >= 0 ? "up" : "dn"}">${cr(sm[k])}</span>`;
    return `<div class="card"><h3>FII and DII flows <span class="k">cash market, ${esc(sm.last.date)}</span></h3>
    <div class="grid"><div><div class="k">FII/FPI, last day</div><div class="v ${sm.last.fii.net >= 0 ? "up" : "dn"}">${cr(sm.last.fii.net)}</div></div><div><div class="k">DII, last day</div><div class="v ${sm.last.dii.net >= 0 ? "up" : "dn"}">${cr(sm.last.dii.net)}</div></div>
    <div><div class="k">FII, 5 / 20 days</div><div>${line(0, "fii5")} / ${line(0, "fii20")}</div></div><div><div class="k">DII, 5 / 20 days</div><div>${line(0, "dii5")} / ${line(0, "dii20")}</div></div></div>
    <p class="d">FIIs ${sm.fiiStreak.days ? "have been " + sm.fiiStreak.dir + " for " + sm.fiiStreak.days + " session" + (sm.fiiStreak.days > 1 ? "s" : "") : "flat"}; DIIs ${sm.diiStreak.days ? "have been " + sm.diiStreak.dir + " for " + sm.diiStreak.days + " session" + (sm.diiStreak.days > 1 ? "s" : "") : "flat"}. Provisional figures from the exchanges; they are revised.</p>
    ${full ? `<svg viewBox="0 0 612 56" style="width:100%;background:var(--card);border-radius:8px"><line x1="6" x2="606" y1="50" y2="50" stroke="var(--mu)" stroke-width=".5"/>${bars}</svg><p class="k">Last ${days.length} sessions. Left bar of each pair: FII. Right bar: DII. Net buying above the line.</p>` : ""}</div>`;
  }
  const tag = (x) => `<span class="tag ${x.side === "BUY" || x.type === "BUY" ? "s" : x.side === "SELL" || x.type === "SELL" ? "b" : ""}">${esc(x.side || x.type)}</span>`;
  function dealsCard() {
    const all = allDeals(), m = new Set(mine()), rows = (S.filter === "mine" ? all.filter((x) => m.has(x.sym)) : all).slice(0, 40);
    return `<div class="card"><h3>Bulk and block deals <span class="tag">${all.length}</span></h3><p class="d">Large trades reported by the exchanges, last 90 days. A deal shows who traded, not why.</p>
    <div class="row" style="margin-bottom:8px"><button class="chip ${S.filter === "all" ? "on" : ""}" onclick="DLInstUI.filter('all')">All</button><button class="chip ${S.filter === "mine" ? "on" : ""}" onclick="DLInstUI.filter('mine')">My stocks</button></div>
    ${rows.length ? `<div class="tw"><table><tr><th>Date</th><th>Stock</th><th>Client</th><th></th><th>Shares</th><th>Price</th><th>Kind</th></tr>${rows.map((x) => `<tr class="r" data-s="${esc(x.sym)}" onclick="openStock(this.dataset.s)"><td>${esc(x.date)}</td><td><b>${esc(x.sym)}</b></td><td style="white-space:normal;max-width:220px">${esc(x.client)}</td><td>${tag(x)}</td><td>${f0(x.qty)}</td><td>${x.price != null ? esc(x.price) : "–"}</td><td>${esc(x.kind)}</td></tr>`).join("")}</table></div>` : `<p class="d">${S.filter === "mine" ? "None of your stocks had a bulk or block deal in this data." : "No deals loaded yet."}</p>`}
    <details style="margin-top:8px"><summary>Import a deals file (CSV from NSE or BSE)</summary><p class="d">If the nightly source is blocked, download the day's bulk or block deals CSV from the exchange and add it here. It stays in this browser.</p>
    <div class="row"><select id="dealkind"><option value="bulk">Bulk deals</option><option value="block">Block deals</option></select><input type="file" id="dealfile" accept=".csv,.txt" onchange="DLInstUI.importDeals(this)"></div><p class="k" id="dealmsg">${esc(S.msg)}</p></details></div>`;
  }
  function insiderCard() {
    const all = (S.data.insider && S.data.insider.rows) || [], m = new Set(mine()), rows = (S.filter === "mine" ? all.filter((x) => m.has(x.sym)) : all.filter((x) => x.type === "BUY" || x.type === "SELL")).slice(0, 30);
    return `<div class="card"><h3>Insider trades <span class="tag">${all.length}</span></h3><p class="d">Disclosures by promoters, directors and key staff (SEBI insider-trading rules), last 120 days. Insiders sell for many reasons; buying is usually the more informative sign.</p>
    ${rows.length ? `<div class="tw"><table><tr><th>Date</th><th>Stock</th><th>Who</th><th></th><th>Shares</th><th>Value</th></tr>${rows.map((x) => `<tr class="r" data-s="${esc(x.sym)}" onclick="openStock(this.dataset.s)"><td>${esc(x.date)}</td><td><b>${esc(x.sym)}</b></td><td style="white-space:normal;max-width:220px">${esc(x.person)}<div class="k">${esc(x.category)}</div></td><td>${tag(x)}</td><td>${f0(x.qty)}</td><td>${x.value ? "₹" + (x.value / 1e7).toFixed(2) + " cr" : "–"}</td></tr>`).join("")}</table></div>` : `<p class="d">No insider disclosures loaded.</p>`}</div>`;
  }
  const FEEDS = { flows: "FII / DII flows", deals_bulk: "Bulk deals", deals_block: "Block deals", deals_json: "Bulk and block deals (JSON)", insider: "Insider trades", pledge: "Promoter pledge", asm: "ASM list", gsm: "GSM list", series: "Trade-for-trade series" };
  function statusCard() {
    const st = S.status, pr = S.probe;
    const rows = st && st.feeds ? Object.entries(st.feeds).map(([k, v]) => `<tr><td>${esc(FEEDS[k] || k)}</td><td>${v.skipped ? '<b class="k">not needed</b>' : v.ok ? '<b class="up">worked</b>' : '<b class="dn">failed</b>'}</td><td class="k" style="white-space:normal">${v.skipped ? esc((v.tried && v.tried[0] && v.tried[0].error) || "not needed") : v.ok ? esc(v.rows) + " rows" : esc((v.tried || []).map((t) => t.error || t.status).filter(Boolean).slice(0, 2).join("; ") || "no answer")}${v.lastOk && !v.ok ? " · last worked " + esc(v.lastOk.slice(0, 10)) : ""}</td></tr>`).join("") : "";
    return `<div class="card"><h3>Where this data comes from</h3>
    <p class="d">A GitHub job fetches NSE's published files each weekday evening${st ? " (last run " + esc(String(st.at).slice(0, 16).replace("T", " ")) + " UTC)" : ""}. NSE sometimes blocks cloud servers, so a source can fail; when it does it is listed here and its older data is kept.</p>
    ${st ? `<div class="tw"><table><tr><th>Source</th><th>Last run</th><th>Detail</th></tr>${rows}</table></div>` : `<p class="d">The nightly job has not run yet. In GitHub, open Actions → "Institutional, insider and surveillance data" → Run workflow.</p>`}
    <div class="row" style="margin-top:8px"><button class="btn" onclick="DLInstUI.runProbe()" ${S.probing ? "disabled" : ""}>${S.probing ? "Testing…" : "Test access from my Worker"}</button></div>
    ${pr ? (pr.error ? `<p class="dn">${esc(pr.error)}</p>` : `<div class="tw"><table><tr><th>Source (from the Worker)</th><th>Result</th><th>Detail</th></tr>${pr.results.map((x) => `<tr><td>${esc(x.name)}</td><td>${x.ok ? '<b class="up">readable</b>' : '<b class="dn">no</b>'}</td><td class="k" style="white-space:normal">${x.ok ? esc(x.rows) + " rows" : esc(x.error)} · ${esc(x.ms)} ms</td></tr>`).join("")}</table></div><p class="k">${esc(pr.note)}</p>`) : ""}</div>`;
  }
  function smartTab() {
    load();
    return `<div class="card"><h3>Smart money</h3><p class="d">What the large and the well-informed are doing: FII/DII flows, bulk and block deals, insider trades and promoter pledging, plus whether you could sell your holdings if you had to. Information, not signals. Educational only.</p></div>${flowCard(true)}${riskCard(false)}${dealsCard()}${insiderCard()}${statusCard()}`;
  }

  window.DLInstUI = {
    filter(v) { S.filter = v; redraw(); },
    async runProbe() { S.probing = true; S.probe = null; redraw(); try { const r = await fetch("/api/inst/probe"); S.probe = await r.json(); } catch (e) { S.probe = { error: "Could not reach the portal server." }; } S.probing = false; redraw(); },
    async importDeals(inp) {
      const file = inp.files && inp.files[0]; inp.value = ""; if (!file) return;
      if (!S.P) { S.msg = "The reader is not loaded yet. Try again."; redraw(); return; }
      const kind = (document.getElementById("dealkind") || {}).value || "bulk", r = S.P.parseDealsCsv(await file.text(), kind);
      if (r.error || !r.rows.length) { S.msg = r.error || "No deals could be read from that file."; redraw(); return; }
      const old = manual(), seen = new Set(old.map((x) => [x.date, x.sym, x.client, x.side, x.qty].join("|")));
      const add = r.rows.filter((x) => !seen.has([x.date, x.sym, x.client, x.side, x.qty].join("|")));
      lsSet("dl_inst_manual", [...add, ...old].slice(0, 600));
      S.msg = "Added " + add.length + " deal" + (add.length === 1 ? "" : "s") + (r.dropped ? "; " + r.dropped + " row" + (r.dropped === 1 ? "" : "s") + " could not be read and were skipped" : "") + ".";
      redraw();
    },
    state: S, riskCard, flowCard,
  };

  // ---- hooks into existing pages ----
  TABV["Smart money"] = smartTab; ICON["Smart money"] = "🏛️";
  if (!TABS.includes("Smart money")) TABS.push("Smart money");
  if (typeof EXTRA !== "undefined" && !EXTRA.includes("Smart money")) EXTRA.push("Smart money");
  const r0 = render;
  render = function () {
    r0();
    const app = document.getElementById("app"); if (!app) return;
    if (tab === "Portfolio" && typeof H !== "undefined" && H.length) { load(); if (S.loaded) app.insertAdjacentHTML("beforeend", riskCard(true)); }
    else if (tab === "Pulse") { load(); if (S.data.flows) app.insertAdjacentHTML("beforeend", flowCard(false)); }
  };
  // stock page: exit-risk and smart-money lines for the stock being viewed
  if (typeof spDraw === "function") {
    const dr0 = spDraw;
    spDraw = function () {
      dr0(); load();
      try {
        const k = typeof SP !== "undefined" && SP.sym, e = document.getElementById("spc"); if (!k || !e || document.getElementById("sp-smart")) return;
        ensureBands([k]); ensureSeries(k);
        const lot = (typeof H !== "undefined" ? H : []).filter((h) => h.s === k).reduce((t, h) => t + h.q, 0), px = priceOf(k), a = exitRisk(k, lot * px), act = activity(k, 60);
        const lines = [...(a ? a.flags.filter((x) => x.level !== "low").map((x) => `<div class="k ${TONE[x.level]}">• ${esc(x.text)}</div>`) : []), ...act.lines.map((l) => `<div class="k">• ${esc(l)}</div>`)];
        e.insertAdjacentHTML("beforebegin", `<div class="card" id="sp-smart"><h3>Can you get out? ${a ? chip(a.level) : ""}</h3>${lines.join("") || `<p class="d">${S.loaded ? "Nothing flagged in the data loaded." : "Loading…"}</p>`}<p class="k">${tov(k) != null ? "Average traded value ₹" + tov(k) + " crore a day. " : ""}Information only.</p></div>`);
      } catch (err) { /* the stock page still works without this card */ }
    };
  }
  if (typeof nav === "function") nav();
})();
