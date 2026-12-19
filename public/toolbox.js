// DLToolbox: a sheet over the chart with every charting feature in plain words. Works in normal and full view.
// Tabs: Draw, Indicators, Patterns (scanner), Trade, More, Guide. mount(panelElement, api) is called by chart.html.
(function (g) {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const f2 = (n) => (n == null ? "–" : Number(n).toFixed(2));
  const GROUPS = [
    ["Trend", [["SMA20", "Average of the last 20 closes. Short-term trend."], ["SMA50", "50-bar average. Medium trend; many traders watch it."], ["SMA200", "200-bar average. The long-term trend line."], ["EMA21", "Faster average that reacts sooner to price."], ["WMA20", "Weighted average: recent bars count more."], ["Supertrend", "Line that flips below price in an uptrend and above in a downtrend."], ["Ichimoku", "Cloud system showing trend, support and resistance."], ["VWAP", "Average price weighted by volume."]]],
    ["Volatility", [["BB", "Bollinger Bands: a channel that widens when price is volatile."], ["Donchian", "Highest high and lowest low of 20 bars. Breakout channel."], ["Keltner", "Channel built from an average and ATR."], ["ATR", "Average daily range. Use it to size stops."]]],
    ["Momentum", [["RSI", "0 to 100 strength gauge. Above 70 stretched up, below 30 stretched down."], ["MACD", "Trend and momentum from two averages. Crosses mark shifts."], ["Stochastic", "Where the close sits in its recent range."], ["ADX", "How strong the trend is, up or down."], ["CCI", "How far price is from its average."], ["Williams %R", "Overbought/oversold on a 0 to -100 scale."], ["ROC", "Percent change over 12 bars."], ["MFI", "RSI that includes volume."]]],
    ["Volume", [["Volume", "Shares traded each bar."], ["OBV", "Running total of volume on up days minus down days."], ["Volume profile", "Histogram of volume by price."], ["Volume profile peak", "Price where the most volume traded."], ["Value area", "Zone holding 70% of volume, with its centre (POC)."], ["Delta (est.)", "Estimated buying minus selling volume per bar."], ["CVD (est.)", "Running total of the estimate above."]]],
    ["Levels and patterns", [["Pivots", "Yesterday's pivot with first support and resistance."], ["Pattern", "Chart pattern found now (double bottom, flag, triangle ...) with trigger, target and fail lines."], ["Candle patterns", "Marks every candlestick pattern (hammer, engulfing, stars ...) on the chart."], ["Auto S/R", "Draws support and resistance lines found from past turning points."], ["52W High/Low", "Lines at the highest and lowest price of the past year."], ["RSI divergence", "Marks where price and RSI disagree, a possible turn."]]],
  ];
  const HELP = [
    ["Top bar", [["Indicators", "Switch on averages, bands and oscillators."], ["Patterns", "Scan this chart for patterns and signals."], ["Toolbox", "This sheet: every feature in one place."], ["Settings", "Change indicator lengths (for example SMA 20/50/200)."], ["Templates", "Save your indicator set and load it later."], ["Magnet", "Drawings snap to the open, high, low or close."], ["Compare", "Type another stock to plot both as % change."], ["vs Nifty", "Shows if the stock beats the Nifty index (needs a Compare stock first)."], ["Replay", "Hides the future. Step candle by candle to practise."], ["Alert", "Notify when price goes above or below a level."], ["Sync", "With several charts open, they scroll together."], ["Fit", "Zoom to show all candles."], ["Log", "Log scale: equal % moves look equal."], ["Full view", "Chart fills the whole phone screen. Rotate to landscape."], ["Paper trade", "Practice buy and sell with fake money."]]],
    ["Gestures", [["Pinch / drag", "Zoom and scroll the chart."], ["Tap a drawing", "In cursor mode, selects it. Then change colour, width or delete."], ["Yellow hint", "While drawing, the top of the chart tells you the next tap. Tap the hint to cancel."]]],
    ["Keys (keyboard)", [["T H F M V B Y C P W", "Trend, Level, Fib, Measure, VWAP, Zone, Ray, Channel, Position, Pitchfork."], ["U / L / G / R", "Undo, Log, Magnet, Replay."], ["Esc", "Cancel the current tool."]]],
  ];

  function mount(el, api) {
    const sheet = document.createElement("div"); sheet.className = "sheet"; sheet.hidden = true;
    const TABS = [["draw", "Draw"], ["ind", "Indicators"], ["pat", "Patterns"], ["trade", "Trade"], ["more", "More"], ["help", "Guide"]];
    sheet.innerHTML = `<div class="sh-h"><div class="sh-tabs">${TABS.map(([k, t]) => `<button data-tab="${k}">${t}</button>`).join("")}</div><button data-shx aria-label="Close toolbox">✕</button></div><div class="sh-b" data-sb></div>`;
    el.append(sheet);
    const body = sheet.querySelector("[data-sb]");
    let tab = "draw", q = "", ptHome = null, mtf = null;
    const pt = () => el.querySelector("[data-ptbox]");
    const putBackPt = () => { const b = pt(); if (b && ptHome) { ptHome.p.insertBefore(b, ptHome.n); b.hidden = ptHome.h; ptHome = null; } };
    const close = () => { putBackPt(); sheet.hidden = true; };
    const open = (t) => { if (t) tab = t; sheet.hidden = false; draw(); };
    const dirTag = (d) => (d > 0 ? '<span class="tg up">Bullish</span>' : d < 0 ? '<span class="tg dn">Bearish</span>' : '<span class="tg">Neutral</span>');

    function tabDraw() {
      const cur = api.draw(), ms = api.marks(), kind = (k) => (api.TOOLS.find((t) => t[0] === k) || [0, 0, k])[2];
      return `<p class="sh-n">Tap a tool, then tap the chart. A hint at the top of the chart tells you the next tap.</p>
<div class="cards">${api.TOOLS.map((t) => `<button class="card${cur === t[0] ? " on" : ""}" data-tool="${esc(t[0])}"><b>${esc(t[1])}</b><span><strong>${esc(t[2])}</strong><small>${esc(t[3])}</small></span></button>`).join("")}</div>
<div class="row"><button data-act="undo">↶ Undo</button><button data-act="clear">Clear all</button><button data-act="magnet" class="${api.magnet() ? "on" : ""}">Magnet ${api.magnet() ? "on" : "off"}</button><button data-act="hide" class="${api.drawingsHidden() ? "on" : ""}">${api.drawingsHidden() ? "Show" : "Hide"} drawings</button></div>
<h4>Your drawings on ${esc(api.sym())} (${ms.length})</h4>${ms.length ? ms.map((m, i) => `<div class="li"><span>${esc(kind(m.k))}${m.t ? " “" + esc(m.t) + "”" : ""} · ${m.k === "h" ? f2(m.p[0].value) : esc(api.fmtDate(m.p[0].time))}</span><span><button data-sel="${i}">Edit</button><button data-del="${i}">Delete</button></span></div>`).join("") : '<p class="sh-n">None yet.</p>'}`;
    }
    function tabInd() {
      const on = api.on(), ql = q.trim().toLowerCase();
      const list = GROUPS.map(([gn, items]) => { const it = items.filter(([n, d]) => !ql || (n + " " + d + " " + gn).toLowerCase().includes(ql)); return it.length ? `<h4>${gn}</h4><div class="cards">${it.map(([n, d]) => `<button class="card${on.has(n) ? " on" : ""}" data-ind="${esc(n)}"><b>${on.has(n) ? "✓" : "+"}</b><span><strong>${esc(n)}</strong><small>${esc(d)}</small></span></button>`).join("")}</div>` : ""; }).join("");
      return `<input data-q type="search" placeholder="Search indicators" value="${esc(q)}" style="width:100%;text-transform:none;margin-bottom:6px"><div class="row"><button data-px="[data-cfg]">Settings (lengths)</button><button data-px="[data-tpl]">Templates</button></div><div data-list>${list || '<p class="sh-n">Nothing matches.</p>'}</div>`;
    }
    function tabPat() {
      const B = api.bars();
      if (B.length < 40) return '<p class="sh-n">Not enough candles to scan. Load more history (try D) first.</p>';
      const { chart, rep } = api.scan(), on = api.on();
      const reasons = rep.signals.filter((s) => s.dir).slice(0, 4).map((s) => s.name).join(", ");
      let h = `<div class="bias ${rep.score > 1 ? "up" : rep.score < -1 ? "dn" : ""}"><b>${esc(rep.label)}</b> <span>score ${rep.score > 0 ? "+" : ""}${rep.score}</span><small>${esc(chart ? chart.trend + ". " : "")}${reasons ? "Because: " + esc(reasons) + "." : ""} A reading of today's chart, not a forecast.</small></div>`;
      h += `<div class="row"><button data-ind="Candle patterns" class="${on.has("Candle patterns") ? "on" : ""}">Mark candle patterns</button><button data-ind="Auto S/R" class="${on.has("Auto S/R") ? "on" : ""}">Draw support/resistance</button><button data-ind="RSI divergence" class="${on.has("RSI divergence") ? "on" : ""}">Mark RSI divergence</button></div>`;
      h += "<h4>Chart patterns</h4>";
      h += chart && chart.list.length ? chart.list.map((m, i) => { const up = (m.dir || 1) > 0, hs = m.hist && m.hist.tot ? `Reached target ${m.hist.hit} of ${m.hist.tot} times earlier on this chart.` : "No earlier examples on this chart.";
        return `<div class="li col"><div><b>${esc(m.name)}</b> ${dirTag(m.dir)} <span class="tg">${m.confirmed ? "Confirmed" : "Forming"}</span></div><small>Trigger ${f2(m.trigger)} · Target ${f2(m.target)} · Fails ${f2(m.stop)}. ${esc(hs)}</small><div class="row"><button data-showpat="${i}">Show on chart</button><button data-alertat="${f2(m.trigger)}" data-op="${m.dir < 0 ? "below" : "above"}">Alert at trigger</button>${up && m.dir ? `<a class="btnl" href="trade.html?s=${encodeURIComponent(api.sym())}&sl=${(+m.stop).toFixed(2)}&tg=${(+m.target).toFixed(2)}">Paper trade</a>` : ""}</div></div>`; }).join("") : '<p class="sh-n">No chart pattern (triangle, flag, double top/bottom, head and shoulders, cup and handle ...) right now.</p>';
      h += "<h4>Candlestick patterns (latest first)</h4>";
      h += rep.candles.length ? rep.candles.map((c) => `<div class="li col"><div><button class="lnk" data-focus="${c.time}">${esc(api.fmtDate(c.time))}</button> <b>${esc(c.name)}</b> ${dirTag(c.dir)}${c.vol ? ' <span class="tg">High volume</span>' : ""}</div><small>${esc(c.note || "")}</small></div>`).join("") : '<p class="sh-n">No candlestick pattern in the last 120 bars.</p>';
      h += "<h4>Signals now</h4>";
      h += rep.signals.length ? rep.signals.map((s) => `<div class="li col"><div><b>${esc(s.name)}</b> ${dirTag(s.dir)}</div><small>${esc(s.note)}</small></div>`).join("") : '<p class="sh-n">No strong signal today.</p>';
      h += "<h4>Support and resistance</h4>";
      h += rep.levels.length ? rep.levels.map((z) => `<div class="li"><span><b class="${z.kind === "support" ? "up" : "dn"}">${z.kind === "support" ? "Support" : "Resistance"}</b> ${f2(z.price)}</span><small>${z.touches} touches</small></div>`).join("") : '<p class="sh-n">No repeated turning points found.</p>';
      h += `<h4>Other timeframes</h4><div class="row"><button data-mtf>Scan D · W · M for ${esc(api.sym())}</button></div><div data-mtfbox>${mtf && mtf.s === api.sym() ? mtf.html : ""}</div>`;
      return h;
    }
    function tabTrade() { return '<p class="sh-n">Practice trading with fake money. Orders use the latest candle price. Open terminal shows holdings and profit/loss.</p><div data-ptslot></div>'; }
    function tabMore() {
      const items = [["Compare", "[data-cmp]", "Plot another stock as % change", "cmp"], ["vs Nifty", "[data-rs]", "Relative strength against Nifty (set Compare to NIFTY first)"], ["Replay", "[data-replay]", "Hide the future and step candle by candle"], ["Alert", "[data-alert]", "Notify when price crosses a level"], ["Sync", "[data-sync]", "Move several charts together", 0, 1], ["Log scale", "[data-log]", "Equal % moves look equal", 0, 1], ["Fit", "[data-fit]", "Zoom to all candles"], ["Layout", "[data-lay]", "Show 1, 2 or 4 charts", 0, 1], ["Templates", "[data-tpl]", "Save or load indicator sets"], ["Settings", "[data-cfg]", "Indicator lengths"], ["Hide / show info", "[data-info]", "Pattern text under the chart"], ["Paper trade bar", "[data-paper]", "Show or hide the practice order bar"], ["Save picture", "[data-shot]", "Download the chart as an image"], ["Full view", "[data-fs]", "Chart fills the screen"]];
      const tfs = api.TFS.map(([v, t]) => `<button data-tfp="${v}" class="${api.tf() === v ? "on" : ""}">${t}</button>`).join("");
      const types = api.TYPES.map((t) => `<option${api.type() === t ? " selected" : ""}>${esc(t)}</option>`).join("");
      return `<h4>Timeframe and chart type</h4><div class="row">${tfs}<select data-typep>${types}</select></div>
<h4>Compare with another stock</h4><div class="row"><input data-cmpq placeholder="e.g. TCS or NIFTY" list="syms"><button data-cmpgo>Compare</button><button data-cmpoff>Clear</button></div>
<h4>All controls</h4><div class="cards">${items.filter((i) => i[3] !== "cmp").map(([n, s, d, , keep]) => `<button class="card" data-px="${s}"${keep ? " data-keep" : ""}><b>›</b><span><strong>${esc(n)}</strong><small>${esc(d)}</small></span></button>`).join("")}</div>`;
    }
    function tabHelp() {
      return `<p class="sh-n">What each button is for.</p>` + `<h4>Drawing tools (left of the chart)</h4>` + api.TOOLS.map((t) => `<div class="li col"><div><b>${esc(t[1])}</b> ${esc(t[2])}</div><small>${esc(t[3])}</small></div>`).join("") + HELP.map(([h, a]) => `<h4>${h}</h4>${a.map(([n, d]) => `<div class="li col"><div><b>${esc(n)}</b></div><small>${esc(d)}</small></div>`).join("")}`).join("") + `<p class="sh-n">Patterns and indicators describe what the chart shows today. They are tools for study and practice, not advice or a promise of what happens next.</p>`;
    }

    function draw() {
      putBackPt();
      sheet.querySelectorAll("[data-tab]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.tab === tab));
      body.innerHTML = { draw: tabDraw, ind: tabInd, pat: tabPat, trade: tabTrade, more: tabMore, help: tabHelp }[tab]();
      if (tab === "trade") { const b = pt(), slot = body.querySelector("[data-ptslot]"); if (b && slot) { ptHome = { p: b.parentNode, n: b.nextSibling, h: b.hidden }; b.hidden = false; slot.append(b); api.paintPaper(); } }
    }

    async function runMtf() {
      const box = body.querySelector("[data-mtfbox]"); box.innerHTML = '<p class="sh-n">Scanning…</p>';
      let html = "";
      for (const [v, name] of [["1d", "Daily"], ["1wk", "Weekly"], ["1mo", "Monthly"]]) {
        let bars = []; try { bars = await api.fetchTf(v); } catch (e) {}
        if (bars.length < 40) { html += `<div class="li col"><b>${name}</b><small>Not enough candles.</small></div>`; continue; }
        const a = window.DLDetect ? DLDetect.analyse(bars) : null, r = DLScan.report(bars, a);
        const pats = a && a.list.length ? a.list.map((m) => `${esc(m.name)} (${m.dir > 0 ? "bullish" : m.dir < 0 ? "bearish" : "neutral"}, ${m.confirmed ? "confirmed" : "forming"})`).join("; ") : "no chart pattern";
        const cd = r.candles[0] && r.candles[0].i >= bars.length - 3 ? ` · latest candle: ${esc(r.candles[0].name)}` : "";
        html += `<div class="li col"><div><b>${name}</b> <span class="tg ${r.score > 1 ? "up" : r.score < -1 ? "dn" : ""}">${esc(r.label)}</span></div><small>${esc(a ? a.trend : "")}. ${pats}${cd}.</small></div>`;
      }
      mtf = { s: api.sym(), html }; const b2 = body.querySelector("[data-mtfbox]"); if (b2) b2.innerHTML = html;
    }

    sheet.addEventListener("click", async (e) => {
      e.stopPropagation();
      const t = e.target.closest("button,a"); if (!t) return;
      if (t.dataset.shx !== undefined) return close();
      if (t.dataset.tab) { tab = t.dataset.tab; return draw(); }
      if (t.dataset.pick) { close(); return; }
      if (t.dataset.tool !== undefined) { api.setDraw(t.dataset.tool); close(); return; }
      if (t.dataset.act) { const a = t.dataset.act; if (a === "undo") api.undo(); else if (a === "clear") api.clearMarks(); else if (a === "magnet") api.toggleMagnet(); else if (a === "hide") api.toggleDrawings(); return draw(); }
      if (t.dataset.sel) { api.selectMark(+t.dataset.sel); return close(); }
      if (t.dataset.del) { api.delMark(+t.dataset.del); return draw(); }
      if (t.dataset.ind) { api.toggleInd(t.dataset.ind); const y = body.scrollTop; draw(); body.scrollTop = y; return; }
      if (t.dataset.tfp) { api.setTf(t.dataset.tfp); return draw(); }
      if (t.dataset.showpat) { api.showPattern(+t.dataset.showpat); return close(); }
      if (t.dataset.alertat) { api.alertAt(t.dataset.op, t.dataset.alertat); return; }
      if (t.dataset.focus) { api.focus(+t.dataset.focus); return close(); }
      if (t.dataset.mtf !== undefined) return runMtf();
      if (t.dataset.cmpgo !== undefined) { api.compare(body.querySelector("[data-cmpq]").value); return close(); }
      if (t.dataset.cmpoff !== undefined) { api.compare(""); return close(); }
      if (t.dataset.px) { const target = el.querySelector(t.dataset.px); const keep = t.dataset.keep !== undefined; if (!keep) close(); if (target) target.click(); if (keep) { const y = body.scrollTop; setTimeout(() => { if (!sheet.hidden) { draw(); body.scrollTop = y; } }, 0); } return; }
    });
    sheet.addEventListener("input", (e) => { if (e.target.matches("[data-q]")) { q = e.target.value; const pos = e.target.selectionStart; draw(); const i = body.querySelector("[data-q]"); i.focus(); i.setSelectionRange(pos, pos); } });
    sheet.addEventListener("change", (e) => { if (e.target.matches("[data-typep]")) { api.setType(e.target.value); } });

    el.querySelectorAll("[data-toolbox]").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); sheet.hidden ? open() : close(); }));
    el.querySelectorAll("[data-scan]").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); open("pat"); }));
    el.querySelectorAll("[data-tbtab]").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); open(b.dataset.tbtab); }));
    el.toolboxClose = close;
    return { open, close, refresh: () => { if (!sheet.hidden) draw(); } };
  }
  g.DLToolbox = { mount, GROUPS };
})(window);
