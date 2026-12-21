// Order basket: collects the orders the portal suggests (portfolio calls, rebalancing plans), lets you review and edit them with
// warnings, and exports a file or list for your broker. The portal never places an order: you load the file in your broker and
// confirm each line there. Maths and formats: basket-core.js. Stored in this browser (dl_basket, dl_basketfmt).
(function () {
  "use strict";
  if (typeof document === "undefined" || typeof DLBasketCore === "undefined") return;
  const BC = DLBasketCore;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const inr = (n) => "₹" + Math.round(Number(n) || 0).toLocaleString("en-IN");
  const lsGet = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage blocked */ } };
  const orders = () => { const o = lsGet("dl_basket", []); return Array.isArray(o) ? o : []; };
  const fmt = () => ({ kind: "generic", header: "", sideStyle: "full", ...(lsGet("dl_basketfmt", {}) || {}) });
  const say = (m, k) => { try { if (typeof toast === "function") toast(m, k || "ok"); } catch (e) { /* no toast */ } };
  let open = false, msg = "";

  const held = (sym) => (typeof H !== "undefined" ? H : []).filter((h) => h.s === sym).reduce((t, h) => t + h.q, 0);
  function ctxFor(o) {
    const ltp = (typeof dlPx === "function" && dlPx(o.sym)) || ((typeof get === "function" && get(o.sym)) || {}).price || 0, b = typeof dlBandInfo === "function" ? dlBandInfo(o.sym) : null;
    const tov = typeof dlTov === "function" ? dlTov(o.sym) : null, val = (o.price || o.ref || ltp || 0) * o.qty;
    const risk = typeof dlExitRisk === "function" ? dlExitRisk(o.sym, o.side === "SELL" ? val : 0) : null;
    return { held: o.side === "SELL" ? held(o.sym) : null, ltp, lastClose: b && b.prev, band: b && b.band > 0 ? b.band : null, tovCr: tov, risk };
  }
  function add(raw) {
    const o = BC.normalize({ product: "CNC", ...raw });
    if (o.error) { say(o.error, "err"); msg = o.error; render(); return null; }
    const list = orders().filter((x) => !(x.sym === o.sym && x.side === o.side));
    list.push(o); lsSet("dl_basket", list);
    if (typeof dlInstWatch === "function") dlInstWatch([o.sym]);
    say((o.side === "BUY" ? "Buy " : "Sell ") + o.qty + " " + o.sym + " added to the basket"); msg = ""; paint(); if (open) render(); return o;
  }
  function addMany(arr) { let n = 0; arr.forEach((r) => { if (add(r)) n++; }); return n; }
  const set = (id, k, v) => { const l = orders(), o = l.find((x) => x.id === id); if (!o) return; const n = BC.normalize({ ...o, [k]: v }); if (n.error) { msg = n.error; render(); return; } n.id = id; l[l.indexOf(o)] = n; lsSet("dl_basket", l); msg = ""; render(); };
  const remove = (id) => { lsSet("dl_basket", orders().filter((x) => x.id !== id)); paint(); render(); };

  // ---- floating button ----
  function paint() {
    let b = document.getElementById("bk-fab"); const n = orders().length;
    if (!n) { if (b) b.remove(); return; }
    if (!b) { b = document.createElement("button"); b.id = "bk-fab"; b.setAttribute("aria-label", "Open order basket"); b.onclick = () => { open = true; render(); }; b.style.cssText = "position:fixed;right:14px;bottom:calc(16px + env(safe-area-inset-bottom));z-index:30;border:0;border-radius:24px;padding:11px 16px;background:var(--ac);color:#fff;font:inherit;font-size:14px;box-shadow:0 2px 10px #0004;cursor:pointer"; document.body.appendChild(b); }
    b.textContent = "🧺 Basket · " + n;
  }

  // ---- the sheet ----
  function sheetHtml() {
    const L = orders(), F = fmt(), est = BC.estimate(L);
    const rows = L.map((o) => {
      const w = BC.checks(o, ctxFor(o)), px = o.price || o.ref;
      const o2 = (v, l) => `<option value="${v}" ${o.type === v ? "selected" : ""}>${l}</option>`;
      return `<div style="padding:8px 0;border-top:1px solid var(--bd)"><div class="row" style="align-items:center;flex-wrap:wrap;gap:6px">
        <b class="${o.side === "BUY" ? "up" : "dn"}" style="min-width:90px">${o.side} ${esc(o.sym)}</b>
        <input type="number" value="${o.qty}" min="1" style="width:80px" onchange="DLBasket.set('${esc(o.id)}','qty',this.value)" aria-label="Quantity">
        <select onchange="DLBasket.set('${esc(o.id)}','type',this.value)">${o2("LIMIT", "Limit")}${o2("MARKET", "Market")}${o2("SL", "Stop-limit")}${o2("SLM", "Stop-market")}</select>
        ${o.type === "LIMIT" || o.type === "SL" ? `<input type="number" step="0.05" value="${o.price || ""}" style="width:90px" onchange="DLBasket.set('${esc(o.id)}','price',this.value)" aria-label="Limit price">` : ""}
        ${o.type === "SL" || o.type === "SLM" ? `<input type="number" step="0.05" value="${o.trigger || ""}" placeholder="trigger" style="width:90px" onchange="DLBasket.set('${esc(o.id)}','trigger',this.value)" aria-label="Trigger price">` : ""}
        <select onchange="DLBasket.set('${esc(o.id)}','product',this.value)"><option value="CNC" ${o.product === "CNC" ? "selected" : ""}>Delivery</option><option value="MIS" ${o.product === "MIS" ? "selected" : ""}>Intraday</option></select>
        <span class="k">${px ? inr(px * o.qty) : ""}</span><button class="btn g" onclick="DLBasket.remove('${esc(o.id)}')" aria-label="Remove">✕</button></div>
        ${o.why ? `<div class="k">${esc(o.why)}${o.src ? " · " + esc(o.src) : ""}</div>` : ""}
        ${w.map((x) => `<div class="k ${x.level === "high" ? "dn" : "wn"}">⚠ ${esc(x.text)}</div>`).join("")}</div>`;
    }).join("");
    const m = F.kind === "custom" ? BC.mapHeaders(F.header) : null;
    const sel = (v, l) => `<option value="${v}" ${F.kind === v ? "selected" : ""}>${esc(l)}</option>`;
    const serious = L.reduce((n, o) => n + BC.checks(o, ctxFor(o)).filter((x) => x.level === "high").length, 0);
    return `<div class="sheet" style="max-width:760px" role="dialog" aria-modal="true"><div class="row" style="justify-content:space-between;align-items:center"><h3 style="margin:0">Order basket (${L.length})</h3><button class="btn g" onclick="DLBasket.close()" style="color:var(--tx)" aria-label="Close">✕</button></div>
      <p class="d">These are suggestions from the portal's rules, not instructions. <b>Nothing is sent to your broker.</b> Export the file, load it in your broker's basket or bulk-order screen, and check every line before you confirm.</p>
      ${msg ? `<p class="dn">${esc(msg)}</p>` : ""}${L.length ? rows : '<p class="d">The basket is empty. Use the ＋ Basket buttons on your portfolio calls and the Plan and Wealth rebalancing tables.</p>'}
      <div class="row" style="margin-top:10px;flex-wrap:wrap"><input id="bk-sym" placeholder="Symbol" style="width:100px"><select id="bk-side"><option>Buy</option><option>Sell</option></select><input id="bk-qty" type="number" placeholder="Qty" style="width:80px"><input id="bk-px" type="number" step="0.05" placeholder="Limit price" style="width:100px"><button class="btn" onclick="DLBasket.addManual()">Add order</button></div>
      ${L.length ? `<div class="card" style="margin-top:10px"><div class="grid"><div><div class="k">Buys</div><div class="v">${inr(est.buy)}</div></div><div><div class="k">Sells</div><div class="v">${inr(est.sell)}</div></div><div><div class="k">Net cash needed</div><div class="v">${inr(est.net)}</div></div><div><div class="k">Statutory charges</div><div class="v">${inr(est.charges)}</div></div></div><p class="k">${esc(est.note)}</p></div>
      ${serious ? `<p class="dn"><b>${serious} serious warning${serious > 1 ? "s" : ""} above.</b> Fix or remove those orders before you export.</p>` : ""}
      <div class="card"><h4 style="margin:0 0 6px">Export</h4><div class="row" style="flex-wrap:wrap"><label>Format<select onchange="DLBasket.fmt('kind',this.value)">${Object.entries(BC.FORMATS).map(([k, v]) => sel(k, v.name)).join("")}</select></label></div><p class="k">${esc((BC.FORMATS[F.kind] || BC.FORMATS.generic).note)}</p>
      ${F.kind === "kitepub" ? `<div class="row" style="margin:6px 0;flex-wrap:wrap"><label class="k">Your Kite Connect API key<input id="bk-key" value="${esc(F.kiteKey || "")}" placeholder="from developers.kite.trade" style="width:240px" onchange="DLBasket.fmt('kiteKey',this.value.trim())"></label><button class="btn" onclick="DLBasket.openKite()">Open in Kite</button></div><p class="k">The key stays in this browser. It is not a password and cannot place orders by itself.</p>` : ""}
      ${F.kind === "custom" ? `<label class="k">Header row of your broker's template<textarea id="bk-hdr" rows="2" style="width:100%;background:var(--bg);color:var(--tx);border:1px solid var(--bd);border-radius:8px;padding:8px;font:inherit" placeholder="Instrument,Qty,Buy/Sell,Order Type,Price,Product" onchange="DLBasket.fmt('header',this.value)">${esc(F.header)}</textarea></label>
        <div class="row" style="margin:6px 0"><label class="k">Buy / Sell written as<select onchange="DLBasket.fmt('sideStyle',this.value)"><option value="full" ${F.sideStyle === "full" ? "selected" : ""}>BUY / SELL</option><option value="title" ${F.sideStyle === "title" ? "selected" : ""}>Buy / Sell</option><option value="letter" ${F.sideStyle === "letter" ? "selected" : ""}>B / S</option></select></label></div>
        ${m ? (m.ok ? `<p class="k up">Matched: ${m.cols.map((c) => esc(c.header) + (c.field ? " → " + c.field : " (left blank)")).join("; ")}</p>` : `<p class="dn">Could not find ${m.missing.join(", ")} in that header row. Paste the exact header row from your broker's sample file.</p>`) : ""}` : ""}
      <div class="row" style="margin-top:8px"><button class="btn" onclick="DLBasket.download()">Download file</button><button class="btn g" style="color:var(--ac)" onclick="DLBasket.copy()">Copy</button><button class="btn g" onclick="DLBasket.clear()">Clear basket</button></div>
      <p class="k">Test with one share first. Formats change; if your broker rejects the file, use "Match my broker's template" with the header row from its sample file.</p></div>` : ""}</div>`;
  }
  function render() {
    let o = document.getElementById("bk-ov");
    if (!open) { if (o) o.remove(); return; }
    if (!o) { o = document.createElement("div"); o.id = "bk-ov"; o.className = "ov"; o.style.zIndex = 40; o.onclick = (e) => { if (e.target === o) { open = false; render(); } }; document.body.appendChild(o); }
    const y = o.firstChild ? o.firstChild.scrollTop : 0; o.innerHTML = sheetHtml(); if (o.firstChild) o.firstChild.scrollTop = y;
  }
  function exportNow() {
    const L = orders(), F = fmt();
    if (!L.length) return null;
    if (F.kind === "custom" && !BC.mapHeaders(F.header).ok) { msg = "Paste your broker's header row first (see the red note)."; render(); return null; }
    return BC.exportAs(L, F);
  }
  window.DLBasket = {
    add, addMany, set, remove, orders,
    open() { open = true; render(); }, close() { open = false; render(); },
    addManual() { const v = (i) => (document.getElementById(i) || {}).value; const px = parseFloat(v("bk-px")); add({ sym: v("bk-sym"), side: v("bk-side"), qty: v("bk-qty"), price: px > 0 ? px : 0, type: px > 0 ? "LIMIT" : "MARKET", src: "Added by hand" }); },
    openKite() {
      const L = orders(), F = fmt(); if (!L.length) return;
      const key = (document.getElementById("bk-key") || {}).value || F.kiteKey || "";
      if (!key.trim()) { msg = "Enter your Kite Connect API key first."; render(); return; }
      const f = BC.toKiteForm(L, key), form = document.createElement("form"); form.method = "post"; form.action = f.action; form.target = "_blank";
      for (const [k, v] of Object.entries(f.fields)) { const i = document.createElement("input"); i.type = "hidden"; i.name = k; i.value = v; form.appendChild(i); }
      document.body.appendChild(form); form.submit(); form.remove(); say("Opening Kite. Review and place the orders there.");
    },
    fmt(k, v) { const F = fmt(); F[k] = v; lsSet("dl_basketfmt", F); render(); },
    download() { const x = exportNow(); if (!x) return; const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([x.body], { type: x.mime })); a.download = x.name; document.body.appendChild(a); a.click(); a.remove(); say("Basket file downloaded"); },
    async copy() { const x = exportNow(); if (!x) return; try { await navigator.clipboard.writeText(x.body); say("Copied"); } catch (e) { msg = "Could not copy. Use Download instead."; render(); } },
    clear() { lsSet("dl_basket", []); paint(); render(); },
  };
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && open) { open = false; render(); } });
  paint();
})();
