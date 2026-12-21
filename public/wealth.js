// Wealth tab: several portfolios (self, spouse, HUF ...) with stocks, ETFs, mutual funds, gold, debt and cash in one view,
// with household concentration checks and a rebalancing plan. Maths: wealth-core.js. Data stays in this browser (key dl_wealth,
// included in Backup and in cross-device Sync). Stocks in the Portfolio tab are the "Self" portfolio automatically.
// Educational only. Taxes and charges are not included.
(function () {
  "use strict";
  if (typeof document === "undefined" || typeof TABS === "undefined" || typeof DLWealthCore === "undefined") return;
  const WC = DLWealthCore;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const inr = (n) => "₹" + Math.round(Number(n) || 0).toLocaleString("en-IN");
  const f1 = (n) => (Number(n) || 0).toFixed(1);
  const KEY = "dl_wealth";
  const DEFAULT = { v: 1, portfolios: [{ id: "self", name: "Self" }], assets: [], targets: { equity: 60, debt: 25, gold: 10, cash: 5, other: 0 }, limits: {} };
  const read = () => { try { const o = JSON.parse(localStorage.getItem(KEY)); return o && Array.isArray(o.assets) && Array.isArray(o.portfolios) ? { ...DEFAULT, ...o, targets: { ...DEFAULT.targets, ...(o.targets || {}) } } : { ...DEFAULT, portfolios: [...DEFAULT.portfolios], assets: [] }; } catch (e) { return { ...DEFAULT, portfolios: [...DEFAULT.portfolios], assets: [] }; } };
  const save = (w) => { try { localStorage.setItem(KEY, JSON.stringify(w)); } catch (e) { S.msg = "Could not save (browser storage is full or blocked)."; } };
  const S = { imp: null, pf: "all", prices: {}, priceAt: 0, loading: false, sectors: null, mfres: null, mfBusy: false, msg: "", form: { type: "stock", pf: "self", sym: "", name: "", units: "", cost: "", px: "", cls: "", mf: null }, plan: { money: "", mode: "buy" }, rb: null };
  const redraw = () => { try { if (typeof softRender === "function") softRender(); else render(); } catch (e) { /* next tick */ } };
  const val = (id) => { const e = document.getElementById(id); return e ? e.value : ""; };

  // Stocks from the Portfolio tab become the Self portfolio (read only here).
  function allAssets(w) {
    const lots = {};
    (typeof H !== "undefined" ? H : []).forEach((h) => { const o = lots[h.s] || (lots[h.s] = { q: 0, c: 0 }); o.q += h.q; o.c += h.q * h.a; });
    const own = Object.entries(lots).map(([s, o]) => ({ id: "H:" + s, pf: "self", type: (WC.etfInfo(s) ? "etf" : "stock"), sym: s, name: s, units: o.q, cost: o.q ? o.c / o.q : 0, fromHoldings: true }));
    return [...own, ...w.assets];
  }
  const secOf = (sym) => (typeof dlSecOf === "function" && dlSecOf(sym)) || (S.sectors && S.sectors[sym]) || (typeof get === "function" && (get(sym) || {}).sector) || "";
  function priceFor(a) {
    if (a.type === "stock" || a.type === "etf") { const p = (typeof dlPx === "function" && dlPx(a.sym)) || (typeof get === "function" && (get(a.sym) || {}).price) || S.prices[a.sym]; return p > 0 ? p : null; }
    if (a.type === "mf") { const p = S.prices["mf:" + a.code]; return p > 0 ? p : null; }
    return null;
  }
  async function loadPrices(w) {
    if (S.loading || Date.now() - S.priceAt < 120000) return; S.loading = true;
    try {
      const A = allAssets(w), need = [...new Set(A.filter((a) => (a.type === "stock" || a.type === "etf") && !(typeof dlPx === "function" && dlPx(a.sym)) && !(typeof get === "function" && get(a.sym))).map((a) => a.sym))].slice(0, 60);
      const codes = [...new Set(A.filter((a) => a.type === "mf" && a.code).map((a) => a.code))].slice(0, 60);
      const jobs = [];
      if (need.length) jobs.push(fetch("/api/ltp?symbols=" + encodeURIComponent(need.join(","))).then((r) => r.json()).then((j) => { const q = (j && j.quotes) || {}; for (const k in q) { const p = typeof q[k] === "number" ? q[k] : q[k] && q[k].price; if (p > 0) S.prices[k] = p; } }).catch(() => {}));
      if (codes.length) jobs.push(fetch("/api/mfnav?codes=" + codes.join(",")).then((r) => r.json()).then((j) => { (j.navs || []).forEach((x) => { S.prices["mf:" + x.code] = x.nav; S.prices["mfd:" + x.code] = x.date; }); }).catch(() => {}));
      if (!S.sectors) jobs.push(fetch("data-list.json").then((r) => r.json()).then((j) => { S.sectors = {}; (j.stocks || []).forEach((s) => { S.sectors[s.symbol] = s.sector; }); }).catch(() => { S.sectors = {}; }));
      await Promise.all(jobs);
    } finally { S.loading = false; S.priceAt = Date.now(); redraw(); }
  }
  function build(w) {
    const A = allAssets(w).map((a) => ({ ...a, sector: a.type === "stock" ? secOf(a.sym) : "" }));
    const prices = {}; A.forEach((a) => { const p = priceFor(a); if (p) prices[a.id] = p; });
    const view = S.pf === "all" ? A : A.filter((a) => a.pf === S.pf);
    return { A, view, sum: WC.summarize(view, prices, w.portfolios), all: WC.summarize(A, prices, w.portfolios) };
  }

  // ---- page ----
  function page() {
    const w = read(); loadPrices(w);
    const { view, sum, all } = build(w), pfName = (id) => (w.portfolios.find((p) => p.id === id) || {}).name || id;
    const chips = [["all", "Everyone"], ...w.portfolios.map((p) => [p.id, p.name])].map(([id, n]) => `<button class="chip ${S.pf === id ? "on" : ""}" onclick="DLWealth.pick('${esc(id)}')">${esc(n)}</button>`).join("");
    const pnl = sum.investedKnown && sum.invested > 0 ? (sum.total / sum.invested - 1) * 100 : null;
    const classBar = sum.byClass.filter((c) => c.val > 0 || w.targets[c.cls] > 0).map((c) => `<div class="k">${esc(c.label)} ${f1(c.w)}% <span class="k">(target ${w.targets[c.cls] || 0}%)</span> · ${inr(c.val)}</div><div class="bar" style="width:${Math.min(100, c.w)}%"></div>`).join("");
    const pfBar = all.byPortfolio.filter((p) => p.val > 0).map((p) => `<span class="tag">${esc(p.name)} ${inr(p.val)} · ${f1(p.w)}%</span>`).join("");
    const rows = [...sum.rows].sort((a, b) => b.val - a.val).map((a) => {
      const g = a.invested ? (a.val / a.invested - 1) * 100 : null, price = priceFor(a) || a.px, stale = a.px && !priceFor(a) && a.pxAt && (Date.now() - a.pxAt) > 60 * 864e5;
      return `<tr><td>${esc(pfName(a.pf))}</td><td><b>${esc(a.name || a.sym)}</b><div class="k">${esc(WC.TYPES[a.type] || a.type)} · ${esc(WC.LABEL[a.cls2] || a.cls2)}${stale ? ' · <span class="wn">price over 60 days old</span>' : ""}</div></td><td>${Number(a.units).toLocaleString("en-IN", { maximumFractionDigits: 3 })}</td><td>${price ? Number(price).toLocaleString("en-IN", { maximumFractionDigits: 2 }) : "–"}</td><td>${inr(a.val)}</td><td>${g == null ? "–" : `<span class="${g >= 0 ? "up" : "dn"}">${g >= 0 ? "+" : ""}${f1(g)}%</span>`}</td><td>${f1(a.val / sum.total * 100)}%</td><td>${a.fromHoldings ? '<span class="k">Portfolio tab</span>' : `<button class="btn g" onclick="DLWealth.del('${esc(a.id)}')">✕</button>`}</td></tr>`;
    }).join("");
    const unpriced = sum.unpriced.map((a) => `<tr><td>${esc(pfName(a.pf))}</td><td><b>${esc(a.name || a.sym)}</b><div class="k wn">No price yet. Left out of the totals. Enter a price when adding it, or wait for the live price.</div></td><td>${esc(a.units)}</td><td></td><td></td><td></td><td></td><td>${a.fromHoldings ? "" : `<button class="btn g" onclick="DLWealth.del('${esc(a.id)}')">✕</button>`}</td></tr>`).join("");
    const ck = WC.checks(all, { targets: w.targets, limits: w.limits });
    return `<div class="card"><h3>Wealth</h3><p class="d">Everything in one place: stocks, ETFs, mutual funds, gold, debt and cash, across everyone's portfolios. Your Portfolio-tab stocks count as <b>Self</b>. Educational only. Funds and ETFs are not looked through to the stocks inside them.</p><div class="row">${chips}</div>
    <div class="row" style="margin-top:8px"><input id="wnp" placeholder="New portfolio (Spouse, HUF …)" style="width:200px"><button class="btn" onclick="DLWealth.addPf()">Add portfolio</button></div>${S.msg ? `<p class="wn">${esc(S.msg)}</p>` : ""}</div>
    ${sum.total > 0 ? `<div class="card grid"><div><div class="k">Total wealth</div><div class="v">${inr(sum.total)}</div></div><div><div class="k">Invested</div><div class="v">${sum.investedKnown ? inr(sum.invested) : "–"}</div></div><div><div class="k">Gain</div><div class="v ${pnl == null ? "" : pnl >= 0 ? "up" : "dn"}">${pnl == null ? "–" : (pnl >= 0 ? "+" : "") + f1(pnl) + "%"}</div></div><div><div class="k">Holdings</div><div class="v">${sum.holdings.length}</div></div></div>
    <div class="card"><h3>By asset class</h3>${classBar}<div style="margin-top:8px">${pfBar}</div></div>` : `<div class="card"><p class="d">No priced holdings in this view yet. Add some below, or add stocks in the Portfolio tab.</p></div>`}
    ${ck.length ? `<div class="card"><h3>Concentration checks <span class="tag b">${ck.length}</span></h3>${ck.map((c) => `<p class="${c.level === "high" ? "dn" : "wn"}" style="margin:6px 0">⚠ ${esc(c.text)}</p>`).join("")}<p class="k">Checked across the whole household, even when a single portfolio is selected above. Limits: one stock ${WC.DEFAULT_LIMITS.stock}%, one equity fund ${WC.DEFAULT_LIMITS.fund}%, top five stocks ${WC.DEFAULT_LIMITS.top5}%, one sector ${WC.DEFAULT_LIMITS.sector}%. Rules of thumb, not requirements.</p></div>` : (all.total > 0 ? `<div class="card"><h3>Concentration checks</h3><p class="d">No limit is breached.</p></div>` : "")}
    <div class="card tw"><h3>Holdings</h3><table><tr><th>Portfolio</th><th>Holding</th><th>Units</th><th>Price</th><th>Value</th><th>Gain</th><th>Weight</th><th></th></tr>${rows}${unpriced}</table>${rows || unpriced ? "" : '<p class="d">Nothing here yet.</p>'}</div>
    ${addForm(w)}${importCard(w)}${rebalanceCard(w, all)}`;
  }

  function addForm(w) {
    const f = S.form, t = f.type, isMf = t === "mf", isListed = t === "stock" || t === "etf", manualPx = !isListed && !isMf;
    const opt = (v, l, cur) => `<option value="${esc(v)}" ${v === cur ? "selected" : ""}>${esc(l)}</option>`;
    return `<div class="card"><h3>Add a holding</h3><div class="row" style="flex-wrap:wrap">
    <label>Portfolio<select id="wfpf" onchange="DLWealth.field('pf',this.value)">${w.portfolios.map((p) => opt(p.id, p.name, f.pf)).join("")}</select></label>
    <label>Type<select id="wftype" onchange="DLWealth.field('type',this.value,true)">${Object.entries(WC.TYPES).map(([k, v]) => opt(k, v, t)).join("")}</select></label>
    ${isListed ? `<label>NSE symbol<input id="wfsym" value="${esc(f.sym)}" oninput="DLWealth.field('sym',this.value)" placeholder="${t === "etf" ? "GOLDBEES" : "TCS"}" style="width:130px"></label>` : ""}
    ${isMf ? `<label>Fund name<input id="wfmf" value="${esc(f.name)}" oninput="DLWealth.field('name',this.value)" placeholder="parag parikh flexi" style="width:200px"></label><button class="btn" onclick="DLWealth.searchMf()">${S.mfBusy ? "Searching…" : "Find fund"}</button>` : ""}
    ${manualPx ? `<label>Name<input id="wfname" value="${esc(f.name)}" oninput="DLWealth.field('name',this.value)" placeholder="${t === "gold" ? "Gold coins (grams)" : t === "debt" ? "PPF" : "Name"}" style="width:170px"></label>` : ""}
    <label>${t === "gold" ? "Grams / units" : isMf ? "Units" : t === "debt" || t === "cash" || t === "other" ? "Units (1 for a lump sum)" : "Quantity"}<input id="wfu" type="number" step="any" value="${esc(f.units)}" oninput="DLWealth.field('units',this.value)" style="width:110px"></label>
    <label>Average cost per unit<input id="wfc" type="number" step="any" value="${esc(f.cost)}" oninput="DLWealth.field('cost',this.value)" style="width:120px"></label>
    ${manualPx ? `<label>Price per unit now<input id="wfpx" type="number" step="any" value="${esc(f.px)}" oninput="DLWealth.field('px',this.value)" style="width:120px"></label>` : `<label>Price (only if no live price)<input id="wfpx" type="number" step="any" value="${esc(f.px)}" oninput="DLWealth.field('px',this.value)" style="width:120px"></label>`}
    <label>Class<select id="wfcls" onchange="DLWealth.field('cls',this.value)">${opt("", "Auto", f.cls)}${WC.CLASSES.map((c) => opt(c, WC.LABEL[c], f.cls)).join("")}${opt("hybrid", "Hybrid (65% equity, 35% debt)", f.cls)}</select></label></div>
    ${isMf && S.mfres ? (S.mfres.length ? `<div style="margin-top:8px">${S.mfres.slice(0, 8).map((m, i) => `<div style="padding:6px 0;border-top:1px solid var(--bd);cursor:pointer" onclick="DLWealth.pickMf(${i})"><b>${esc(m.name)}</b><div class="k">NAV ${esc(m.nav)} on ${esc(m.date)} · code ${esc(m.code)}</div></div>`).join("")}</div>` : '<p class="d">No fund found. Try fewer words.</p>') : ""}
    ${isMf && f.mf ? `<p class="up">Chosen: ${esc(f.mf.name)}</p>` : ""}
    <div class="row" style="margin-top:8px"><button class="btn" onclick="DLWealth.add()">Add</button></div>
    <p class="k">Mutual fund prices come from AMFI's daily NAV file. Stocks and ETFs use live prices. For gold, debt and cash you enter the price yourself and it is shown as stale after 60 days.</p></div>`;
  }

  // Import mutual funds from a file: Zerodha Console / Coin holdings, INDmoney, or any CSV with a fund name, ISIN and units.
  function importCard(w) {
    const I = S.imp, opt = (p) => `<option value="${esc(p.id)}" ${I && I.pf === p.id ? "selected" : ""}>${esc(p.name)}</option>`;
    let body = "";
    if (I && I.error) body = `<p class="dn">${esc(I.error)}</p>`;
    else if (I && I.rows) {
      const m = I.rows.filter((r) => r.match).length;
      body = `<p class="k">${I.rows.length} fund${I.rows.length === 1 ? "" : "s"} in the file, ${m} matched to a price${I.skippedEtf ? ". " + I.skippedEtf + " exchange-traded fund" + (I.skippedEtf === 1 ? " was" : "s were") + " skipped because ETFs bought on the exchange are already in your Portfolio tab" : ""}.</p>
      <div class="tw"><table><tr><th>Fund</th><th>Units</th><th>Avg NAV</th><th>NAV now</th></tr>${I.rows.map((r) => `<tr><td>${esc(r.name)}${r.match ? "" : '<div class="k wn">No match in the AMFI list. It will be added with no price; enter one later.</div>'}</td><td>${r.units}</td><td>${r.avg == null ? "–" : r.avg}</td><td>${r.match ? r.match.nav : "–"}</td></tr>`).join("")}</table></div>
      <div class="row" style="margin-top:8px"><button class="btn" onclick="DLWealth.impAdd()">Add ${I.rows.length} to this portfolio</button></div><p class="k">Funds already in that portfolio with the same scheme are updated, not doubled.</p>`;
    }
    return `<div class="card"><h3>Import mutual funds from a file</h3><p class="d">Zerodha: Console, Portfolio, Holdings, Mutual funds, download. INDmoney: export your mutual fund holdings as CSV. Funds are matched by ISIN, so the file is not sent anywhere except the fund-price lookup.</p>
    <div class="row" style="flex-wrap:wrap"><label>Portfolio<select id="wipf" onchange="DLWealth.impPf(this.value)">${w.portfolios.map(opt).join("")}</select></label><label>File<input id="wifile" type="file" accept=".csv,.txt" onchange="DLWealth.impFile(this)"></label></div>${body}</div>`;
  }

  function rebalanceCard(w, all) {
    const T = w.targets, p = S.plan, r = S.rb;
    const inp = (k) => `<label>${esc(WC.LABEL[k])} %<input id="wt_${k}" type="number" step="any" value="${esc(T[k])}" style="width:80px"></label>`;
    let out = "";
    if (r) {
      if (!r.ok) out = `<p class="dn">${esc(r.error)}</p>`;
      else {
        const rowsC = r.classes.map((c, i) => `<tr><td>${esc(c.label)}</td><td>${f1(c.w)}%</td><td>${c.target}%</td><td class="${r.moves[i].amount >= 0 ? "up" : "dn"}">${r.moves[i].amount === 0 ? "–" : (r.moves[i].amount > 0 ? "Add " : "Reduce ") + inr(Math.abs(r.moves[i].amount))}</td></tr>`).join("");
        const picks = r.picks.map((k) => {
          const h = all.holdings.find((x) => x.key === k.key), px = h && (h.type === "stock" || h.type === "etf") ? (priceFor({ type: h.type, sym: h.sym }) || 0) : 0, units = px ? Math.floor(k.amount / px) : null;
          const can = px && units > 0 && window.DLBasket;
          return `<tr><td>${esc(k.name)}</td><td class="${k.side === "BUY" ? "up" : "dn"}">${k.side === "BUY" ? "Add" : "Sell"} ${inr(k.amount)}${units != null ? ` (${units} units)` : ""}${k.note ? `<div class="k">${esc(k.note)}</div>` : ""}</td><td>${can ? `<button class="chip" onclick="DLWealth.toBasket('${esc(h.sym)}','${k.side}',${units},${px})">＋ Basket</button>` : ""}</td></tr>`;
        }).join("");
        out = `<div class="tw"><table><tr><th>Class</th><th>Now</th><th>Target</th><th>Move</th></tr>${rowsC}</table></div><h4>Which holdings</h4><div class="tw"><table><tr><th>Holding</th><th>Action</th><th></th></tr>${picks || '<tr><td colspan="3" class="d">Nothing to do.</td></tr>'}</table></div>
        <p class="k">${r.money ? "New money " + inr(r.money) + (r.leftover ? ", " + inr(r.leftover) + " unspent (it would not fit a class that needs money)" : "") + ". " : ""}Selling can trigger capital-gains tax and exit loads; new money avoids that. Mutual fund orders are placed with the fund house or your app, not in the basket. Charges and tax are not included.</p>`;
      }
    }
    return `<div class="card"><h3>Rebalance across everything</h3><p class="d">Set your target mix. The plan shows what to add or reduce in each class and which holdings to use.</p>
    <div class="row">${WC.CLASSES.map(inp).join("")}</div>
    <div class="row" style="margin-top:8px"><label>New money (₹)<input id="wmoney" type="number" value="${esc(p.money)}" style="width:130px"></label><label>Method<select id="wmode"><option value="buy" ${p.mode === "buy" ? "selected" : ""}>Only add (no selling)</option><option value="full" ${p.mode === "full" ? "selected" : ""}>Full rebalance (may sell)</option></select></label><button class="btn" onclick="DLWealth.rebalance()">Show plan</button></div>${out}</div>`;
  }

  // ---- actions ----
  const uid = () => "w" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  window.DLWealth = {
    pick(id) { S.pf = id; redraw(); },
    field(k, v, rerender) { S.form[k] = v; if (rerender) { S.form.mf = null; S.mfres = null; redraw(); } },
    addPf() {
      const n = val("wnp").trim(); if (!n) return; const w = read(), id = n.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || uid();
      if (w.portfolios.some((p) => p.id === id)) { S.msg = "A portfolio with that name already exists."; redraw(); return; }
      w.portfolios.push({ id, name: n.slice(0, 30) }); save(w); S.msg = ""; S.pf = id; S.form.pf = id; redraw();
    },
    async searchMf() {
      const q = (S.form.name || "").trim(); if (q.length < 3) { S.msg = "Type at least 3 letters of the fund name."; redraw(); return; }
      S.mfBusy = true; S.msg = ""; redraw();
      try { const r = await fetch("/api/mfnav?q=" + encodeURIComponent(q)), j = await r.json(); S.mfres = j.results || []; if (j.error) S.msg = j.error; } catch (e) { S.mfres = []; S.msg = "Fund search is not available right now."; }
      S.mfBusy = false; redraw();
    },
    pickMf(i) { const m = (S.mfres || [])[i]; if (!m) return; S.form.mf = m; S.form.name = m.name; S.prices["mf:" + m.code] = m.nav; S.mfres = null; redraw(); },
    add() {
      const f = S.form, w = read(), units = parseFloat(f.units), cost = f.cost === "" ? null : parseFloat(f.cost), px = f.px === "" ? null : parseFloat(f.px);
      const a = { id: uid(), pf: f.pf || "self", type: f.type, units, cost, cls: f.cls || undefined };
      if (!(units > 0)) { S.msg = "Enter a quantity above zero."; return redraw(); }
      if (cost != null && !(cost >= 0)) { S.msg = "Cost cannot be negative."; return redraw(); }
      if (f.type === "stock" || f.type === "etf") {
        const sym = String(f.sym || "").trim().toUpperCase().replace(/\.NS$/, ""); if (!/^[A-Z0-9&-]{1,20}$/.test(sym)) { S.msg = "Enter a valid NSE symbol."; return redraw(); }
        a.sym = sym; a.name = sym; if (px > 0) a.px = px, a.pxAt = Date.now();
      } else if (f.type === "mf") {
        if (!f.mf) { S.msg = "Search for the fund and tap it, so its price can be found."; return redraw(); }
        a.code = f.mf.code; a.name = f.mf.name; if (px > 0) a.px = px, a.pxAt = Date.now();
      } else {
        if (!String(f.name || "").trim()) { S.msg = "Give it a name."; return redraw(); }
        if (!(px > 0)) { S.msg = "Enter its current price per unit."; return redraw(); }
        a.name = String(f.name).trim().slice(0, 50); a.px = px; a.pxAt = Date.now();
      }
      w.assets.push(a); save(w); S.msg = ""; S.form = { ...S.form, sym: "", name: "", units: "", cost: "", px: "", mf: null }; S.mfres = null; S.priceAt = 0; redraw();
    },
    del(id) { const w = read(); w.assets = w.assets.filter((a) => a.id !== id); save(w); redraw(); },
    rebalance() {
      const w = read(); WC.CLASSES.forEach((k) => { const v = parseFloat(val("wt_" + k)); w.targets[k] = Number.isFinite(v) ? v : 0; });
      save(w); S.plan = { money: val("wmoney"), mode: val("wmode") || "buy" };
      S.rb = WC.rebalance(build(w).all, w.targets, { money: parseFloat(S.plan.money) || 0, mode: S.plan.mode }); redraw();
    },
    impPf(id) { S.imp = { ...(S.imp || {}), pf: id }; },
    async impFile(inp) {
      const f = inp.files && inp.files[0]; if (!f) return;
      const pf = (S.imp && S.imp.pf) || val("wipf") || "self";
      let parsed; try { parsed = WC.parseFundCsv(await f.text()); } catch (e) { parsed = { rows: [], error: "I could not read that file." }; }
      S.imp = { pf, rows: parsed.rows, skippedEtf: parsed.skippedEtf, error: parsed.error }; redraw();
      if (!parsed.rows.length) return;
      const isins = [...new Set(parsed.rows.map((r) => r.isin).filter(Boolean))];
      try {
        const r = await fetch("/api/mfnav?isins=" + isins.slice(0, 80).join(",")), j = await r.json(), by = {};
        for (const n of j.navs || []) { by[n.isin] = n; if (n.isin2) by[n.isin2] = n; }
        S.imp.rows.forEach((x) => { x.match = by[x.isin] || null; if (x.match) S.prices["mf:" + x.match.code] = x.match.nav; });
      } catch (e) { S.msg = "Fund prices are not available right now. The funds can still be added and priced later."; }
      redraw();
    },
    impAdd() {
      const I = S.imp; if (!I || !I.rows || !I.rows.length) return; const w = read();
      for (const r of I.rows) {
        const code = r.match ? r.match.code : "", ex = code && w.assets.find((a) => a.type === "mf" && a.pf === I.pf && a.code === code);
        const rec = { type: "mf", pf: I.pf, name: r.match ? r.match.name : r.name, code, units: r.units, cost: r.avg, px: r.match ? r.match.nav : undefined, pxAt: r.match ? Date.now() : undefined };
        if (ex) Object.assign(ex, rec, { id: ex.id, cls: ex.cls }); else w.assets.push({ id: uid(), ...rec });
      }
      save(w); S.msg = I.rows.length + " funds added."; S.imp = null; S.priceAt = 0; redraw();
    },
    toBasket(sym, side, qty, px) { if (window.DLBasket) DLBasket.add({ sym, side, qty, price: px, type: "LIMIT", src: "Wealth rebalance", why: "Rebalancing across all portfolios" }); },
    state: S,
  };
  TABV["Wealth"] = page; ICON["Wealth"] = "🏦";
  if (!TABS.includes("Wealth")) TABS.push("Wealth");
  if (typeof EXTRA !== "undefined" && !EXTRA.includes("Wealth")) EXTRA.unshift("Wealth");
  if (typeof nav === "function") nav();
})();
