// DalalLens chart engine (batch 2). One chart used by the Charts tab, the stock sheet and the My Analysis side panel.
// Built on TradingView's open-source LightweightCharts (already used by the portal).
// Pure helpers (aggregate, sma, ema, bollinger, rsi, macd) are exposed for tests. No network calls except the library file.
(function () {
  const LW_URL = "https://cdn.jsdelivr.net/npm/lightweight-charts@4.2.0/dist/lightweight-charts.standalone.production.js";
  const IST = 19800; // seconds, same offset the portal uses for day keys

  // ---------- pure helpers ----------
  const dayStr = (t) => new Date((t + IST) * 1000).toISOString().slice(0, 10);

  // Daily bars {t,o,h,l,c,v} (t = unix seconds) to weekly ("W") or monthly ("M") bars.
  function aggregate(b, tf) {
    if (tf === "D") return b;
    const out = { t: [], o: [], h: [], l: [], c: [], v: [] };
    let key = null;
    const keyOf = (t) => {
      if (tf === "W") return Math.floor((Math.floor((t + IST) / 86400) + 3) / 7); // Monday-based weeks
      return dayStr(t).slice(0, 7); // month
    };
    for (let i = 0; i < b.t.length; i++) {
      const k = keyOf(b.t[i]);
      if (k !== key) {
        key = k;
        out.t.push(b.t[i]); out.o.push(b.o[i]); out.h.push(b.h[i]); out.l.push(b.l[i]); out.c.push(b.c[i]); out.v.push(b.v ? b.v[i] : 0);
      } else {
        const j = out.t.length - 1;
        out.t[j] = b.t[i];
        out.h[j] = Math.max(out.h[j], b.h[i]);
        out.l[j] = Math.min(out.l[j], b.l[i]);
        out.c[j] = b.c[i];
        out.v[j] += b.v ? b.v[i] : 0;
      }
    }
    return out;
  }

  function sma(a, n) {
    const o = new Array(a.length).fill(null);
    let s = 0;
    for (let i = 0; i < a.length; i++) {
      s += a[i];
      if (i >= n) s -= a[i - n];
      if (i >= n - 1) o[i] = s / n;
    }
    return o;
  }

  function ema(a, n) {
    const o = new Array(a.length).fill(null), k = 2 / (n + 1);
    if (a.length < n) return o;
    let e = 0;
    for (let i = 0; i < n; i++) e += a[i];
    e /= n;
    o[n - 1] = e;
    for (let i = n; i < a.length; i++) { e = a[i] * k + e * (1 - k); o[i] = e; }
    return o;
  }

  function bollinger(c, n = 20, k = 2) {
    const mid = sma(c, n), up = [], lo = [];
    for (let i = 0; i < c.length; i++) {
      if (mid[i] == null) { up.push(null); lo.push(null); continue; }
      let v = 0;
      for (let j = i - n + 1; j <= i; j++) v += (c[j] - mid[i]) ** 2;
      const sd = Math.sqrt(v / n);
      up.push(mid[i] + k * sd); lo.push(mid[i] - k * sd);
    }
    return { mid, up, lo };
  }

  function rsi(c, n = 14) {
    const o = new Array(c.length).fill(null);
    if (c.length <= n) return o;
    let g = 0, l = 0;
    for (let i = 1; i <= n; i++) { const d = c[i] - c[i - 1]; d > 0 ? (g += d) : (l -= d); }
    g /= n; l /= n;
    o[n] = l ? 100 - 100 / (1 + g / l) : 100;
    for (let i = n + 1; i < c.length; i++) {
      const d = c[i] - c[i - 1];
      g = (g * (n - 1) + Math.max(d, 0)) / n;
      l = (l * (n - 1) + Math.max(-d, 0)) / n;
      o[i] = l ? 100 - 100 / (1 + g / l) : 100;
    }
    return o;
  }

  function macd(c) {
    const a = ema(c, 12), b = ema(c, 26);
    const m = c.map((_, i) => (a[i] == null || b[i] == null ? null : a[i] - b[i]));
    const firstIdx = m.findIndex((x) => x != null);
    const s = new Array(c.length).fill(null);
    if (firstIdx >= 0) {
      const part = ema(m.slice(firstIdx), 9);
      part.forEach((v, j) => (s[firstIdx + j] = v));
    }
    const h = m.map((x, i) => (x == null || s[i] == null ? null : x - s[i]));
    return { m, s, h };
  }

  // ---------- rendering ----------
  let libPromise = null;
  function loadLib() {
    if (window.LightweightCharts) return Promise.resolve(window.LightweightCharts);
    if (!libPromise) {
      libPromise = new Promise((ok, no) => {
        const s = document.createElement("script");
        s.src = LW_URL; s.onload = () => ok(window.LightweightCharts); s.onerror = () => { libPromise = null; no(new Error("chart library")); };
        document.head.appendChild(s);
      });
    }
    return libPromise;
  }

  const DEFAULT_OVERLAYS = { sma20: false, sma50: true, sma200: true, ema21: false, bb: false, vol: true, rsi: false, macd: false };
  const COL = { up: "#16a34a", dn: "#dc2626", sma20: "#3b82f6", sma50: "#e0a847", sma200: "#a855f7", ema21: "#06b6d4", bb: "#8b8f98", rsi: "#3b82f6", macd: "#3b82f6", sig: "#e0a847" };

  // bars: {t,o,h,l,c,v} daily. opts: {tf, tfChips, lines:[{price,title,color,style}], markers:[{time:unix,pos:'above'|'below',text,up}], overlays, height}
  // Opens the full chart (drawing rail, toolbox, pattern scanner, paper trading) over the dashboard. The back arrow returns here.
  function openPro(sym) {
    const o = document.createElement("div");
    o.style.cssText = "position:fixed;inset:0;z-index:90;background:#0d1218";
    o.innerHTML = '<iframe title="Pro chart" style="border:0;width:100%;height:100%" src="chart.html?embed=1&s=' + encodeURIComponent(sym) + '"></iframe>';
    const close = () => { o.remove(); removeEventListener("message", on); document.body.style.overflow = ""; };
    const on = (e) => { if (e.data === "dl-close") close(); };
    addEventListener("message", on);
    document.body.style.overflow = "hidden";
    document.body.appendChild(o);
  }
  async function mount(el, bars, opts = {}) {
    if (!el || !bars || !bars.c || !bars.c.length) return null;
    const LW = await loadLib();
    if (el._dl) el._dl.destroy();
    el.innerHTML = "";
    const state = { tf: opts.tf || "D", overlays: Object.assign({}, DEFAULT_OVERLAYS, opts.overlays || {}) };
    const layoutKey = opts.layoutKey || null;
    if (layoutKey) {
      const saved = layouts.load(layoutKey);
      if (saved) {
        const c = layouts.clean(saved);
        if (opts.tfChips !== false) state.tf = c.tf;
        Object.assign(state.overlays, c.overlays);
      }
    }
    const remember = () => { if (layoutKey) layouts.save(layoutKey, state); };
    const H = opts.height || 360;
    const wrap = document.createElement("div");
    wrap.style.width = "100%";
    el.appendChild(wrap);
    const bar = document.createElement("div");
    bar.className = "row";
    bar.style.cssText = "flex-wrap:wrap;gap:6px;margin-bottom:6px";
    wrap.appendChild(bar);
    const legend = document.createElement("p");
    legend.className = "k";
    legend.style.cssText = "margin:0 0 4px;min-height:1.2em;font-variant-numeric:tabular-nums";
    wrap.appendChild(legend);
    const host = document.createElement("div");
    host.style.cssText = "width:100%";
    wrap.appendChild(host);
    const priceDiv = document.createElement("div");
    priceDiv.style.cssText = `width:100%;height:${H}px`;
    host.appendChild(priceDiv);
    const subDivs = {};
    const charts = [];
    const textColor = getComputedStyle(el).color || "#888";
    const baseOpts = (height) => ({ autoSize: true, height, layout: { background: { color: "transparent" }, textColor }, grid: { vertLines: { visible: false }, horzLines: { color: "#8883" } }, timeScale: { borderVisible: false }, rightPriceScale: { borderVisible: false } });

    function build() {
      // tear down previous chart objects (keep the DOM box)
      charts.splice(0).forEach((c) => { try { c.remove(); } catch (e) {} });
      Object.values(subDivs).forEach((d) => d.remove());
      for (const k of Object.keys(subDivs)) delete subDivs[k];
      const series = state.tf === "D" ? bars : aggregate(bars, state.tf);
      const n = series.c.length;
      const dates = series.t.map(dayStr);
      // de-duplicate times (LightweightCharts needs strictly increasing, unique times)
      const idx = [];
      dates.forEach((d, i) => { if (idx.length && dates[idx[idx.length - 1]] === d) idx[idx.length - 1] = i; else idx.push(i); });
      const pick = (arr) => idx.map((i) => arr[i]);
      const T = pick(dates), O = pick(series.o), Hh = pick(series.h), L = pick(series.l), C = pick(series.c), V = series.v ? pick(series.v) : null;
      const closes = C;
      const ov = state.overlays;
      const chart = LW.createChart(priceDiv, baseOpts(H));
      charts.push(chart);
      const candle = chart.addCandlestickSeries({ upColor: COL.up, downColor: COL.dn, borderVisible: false, wickUpColor: COL.up, wickDownColor: COL.dn });
      candle.setData(T.map((t, i) => ({ time: t, open: O[i], high: Hh[i], low: L[i], close: C[i] })));
      const lineData = (arr) => T.map((t, i) => (arr[i] == null ? { time: t } : { time: t, value: arr[i] }));
      const legendVals = {};
      if (ov.vol && V) {
        const vs = chart.addHistogramSeries({ priceScaleId: "vol", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false });
        vs.setData(T.map((t, i) => ({ time: t, value: V[i], color: C[i] >= O[i] ? "#16a34a55" : "#dc262655" })));
        chart.priceScale("vol").applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
      }
      const addLine = (arr, color, key, title) => {
        const s = chart.addLineSeries({ color, lineWidth: 1, priceLineVisible: false, lastValueVisible: false, title });
        s.setData(lineData(arr));
        legendVals[key] = arr;
      };
      if (ov.sma20) addLine(sma(closes, 20), COL.sma20, "sma20", "SMA 20");
      if (ov.sma50) addLine(sma(closes, 50), COL.sma50, "sma50", "SMA 50");
      if (ov.sma200) addLine(sma(closes, 200), COL.sma200, "sma200", "SMA 200");
      if (ov.ema21) addLine(ema(closes, 21), COL.ema21, "ema21", "EMA 21");
      if (ov.bb) {
        const b = bollinger(closes);
        addLine(b.up, COL.bb, "bbU", "BB up"); addLine(b.lo, COL.bb, "bbL", "BB low");
      }
      for (const ln of opts.lines || []) {
        if (ln && isFinite(ln.price)) candle.createPriceLine({ price: ln.price, title: ln.title || "", color: ln.color || "#888", lineStyle: ln.style == null ? 2 : ln.style, axisLabelVisible: true, lineWidth: 1 });
      }
      const pos = new Map(T.map((t, i) => [t, i]));
      const mk = (opts.markers || []).map((m) => ({ time: dayStr(m.time), position: m.pos === "above" ? "aboveBar" : "belowBar", color: m.up ? COL.up : COL.dn, shape: m.pos === "above" ? "arrowDown" : "arrowUp", text: m.text || "" })).filter((m) => pos.has(m.time)).sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
      if (mk.length) candle.setMarkers(mk);

      // sub panes: RSI, MACD
      const subs = [];
      if (ov.rsi) {
        const d = document.createElement("div"); d.style.cssText = "width:100%;height:110px;margin-top:4px"; host.appendChild(d); subDivs.rsi = d;
        const c = LW.createChart(d, baseOpts(110)); charts.push(c);
        const r = rsi(closes);
        const s = c.addLineSeries({ color: COL.rsi, lineWidth: 1, priceLineVisible: false, title: "RSI 14" });
        s.setData(lineData(r));
        s.createPriceLine({ price: 70, color: "#dc2626", lineStyle: 2, axisLabelVisible: false, title: "" });
        s.createPriceLine({ price: 30, color: "#16a34a", lineStyle: 2, axisLabelVisible: false, title: "" });
        legendVals.rsi = r;
        subs.push(c);
      }
      if (ov.macd) {
        const d = document.createElement("div"); d.style.cssText = "width:100%;height:110px;margin-top:4px"; host.appendChild(d); subDivs.macd = d;
        const c = LW.createChart(d, baseOpts(110)); charts.push(c);
        const mc = macd(closes);
        const hs = c.addHistogramSeries({ priceLineVisible: false, lastValueVisible: false });
        hs.setData(T.map((t, i) => (mc.h[i] == null ? { time: t } : { time: t, value: mc.h[i], color: mc.h[i] >= 0 ? "#16a34a88" : "#dc262688" })));
        const ms = c.addLineSeries({ color: COL.macd, lineWidth: 1, priceLineVisible: false, lastValueVisible: false, title: "MACD" });
        ms.setData(lineData(mc.m));
        const ss = c.addLineSeries({ color: COL.sig, lineWidth: 1, priceLineVisible: false, lastValueVisible: false, title: "Signal" });
        ss.setData(lineData(mc.s));
        legendVals.macd = mc.m; legendVals.sig = mc.s;
        subs.push(c);
      }

      // keep time scales in step
      const all = [chart, ...subs];
      let busy = false;
      all.forEach((src) => src.timeScale().subscribeVisibleLogicalRangeChange((r) => {
        if (busy || !r) return; busy = true;
        all.forEach((dst) => { if (dst !== src) dst.timeScale().setVisibleLogicalRange(r); });
        busy = false;
      }));
      chart.timeScale().fitContent();

      // legend: OHLC and indicator values for the bar under the cursor (last bar by default)
      const show = (i) => {
        if (i == null || i < 0) return;
        const chg = i > 0 ? ((C[i] / C[i - 1] - 1) * 100) : 0;
        const parts = [`<b>${T[i]}</b>`, `O ${O[i].toFixed(1)}`, `H ${Hh[i].toFixed(1)}`, `L ${L[i].toFixed(1)}`, `C <b>${C[i].toFixed(1)}</b>`, `<span class="${chg >= 0 ? "up" : "dn"}">${chg >= 0 ? "+" : ""}${chg.toFixed(2)}%</span>`];
        const vals = Object.keys(legendVals).filter((k) => legendVals[k] && legendVals[k][idx[i]] != null);
        const label = { sma20: "SMA20", sma50: "SMA50", sma200: "SMA200", ema21: "EMA21", bbU: "BB+", bbL: "BB-", rsi: "RSI", macd: "MACD", sig: "Sig" };
        for (const k of vals) parts.push(`${label[k]} ${Number(legendVals[k][idx[i]]).toFixed(k === "rsi" ? 1 : 2)}`);
        legend.innerHTML = parts.join(" · ");
      };
      show(T.length - 1);
      chart.subscribeCrosshairMove((p) => {
        if (!p || !p.time) return show(T.length - 1);
        const i = pos.get(p.time);
        show(i);
      });
      el._dlIdx = { T, O, Hh, L, C };
      if (opts.onBuild) opts.onBuild({ chart, candle, wrap, host, priceDiv, bar, T, O, Hh, L, C, tf: state.tf });
    }

    function toolbar() {
      bar.innerHTML = "";
      const chip = (on, label, fn) => { const b = document.createElement("button"); b.className = "chip " + (on ? "on" : ""); b.textContent = label; b.onclick = fn; bar.appendChild(b); };
      if (opts.tfChips !== false) {
        [["D", "Daily"], ["W", "Weekly"], ["M", "Monthly"]].forEach(([v, n]) => chip(state.tf === v, n, () => { state.tf = v; remember(); build(); toolbar(); }));
      }
      const items = [["sma20", "SMA 20"], ["sma50", "SMA 50"], ["sma200", "SMA 200"], ["ema21", "EMA 21"], ["bb", "Bollinger"], ["vol", "Volume"], ["rsi", "RSI"], ["macd", "MACD"]];
      if (!opts.symbol) items.forEach(([k, n]) => chip(!!state.overlays[k], n, () => { state.overlays[k] = !state.overlays[k]; remember(); build(); toolbar(); }));
      if (opts.symbol) chip(false, "⤢ Pro chart", () => openPro(typeof opts.symbol === "object" ? opts.symbol.s : opts.symbol));
      if (layoutKey) chip(false, "Reset layout", () => {
        layouts.reset(layoutKey);
        state.tf = opts.tf || "D";
        state.overlays = Object.assign({}, DEFAULT_OVERLAYS, opts.overlays || {});
        build(); toolbar();
      });
      state.refresh = toolbar;
      if (opts.onToolbar && !opts.symbol) opts.onToolbar(bar, state, host);
    }

    toolbar();
    build();
    const ctl = { destroy() { charts.splice(0).forEach((c) => { try { c.remove(); } catch (e) {} }); el.innerHTML = ""; el._dl = null; } };
    el._dl = ctl;
    return ctl;
  }

  // Chart layouts: the timeframe and indicator toggles a user picked are remembered per chart key in this browser.
  const LAYOUT_PREFIX = "dl_layout:";
  const layouts = {
    load(key) { try { const j = JSON.parse(localStorage.getItem(LAYOUT_PREFIX + key)); return j && typeof j === "object" ? j : null; } catch (e) { return null; } },
    save(key, s) { try { localStorage.setItem(LAYOUT_PREFIX + key, JSON.stringify({ v: 1, tf: s.tf, overlays: s.overlays })); return true; } catch (e) { return false; } },
    reset(key) { try { localStorage.removeItem(LAYOUT_PREFIX + key); } catch (e) {} },
    // Keep only values the chart understands; anything else falls back to defaults.
    clean(saved) {
      const tf = ["D", "W", "M"].includes(saved.tf) ? saved.tf : "D";
      const overlays = {};
      if (saved.overlays && typeof saved.overlays === "object") for (const k of Object.keys(DEFAULT_OVERLAYS)) if (typeof saved.overlays[k] === "boolean") overlays[k] = saved.overlays[k];
      return { tf, overlays };
    }
  };

  window.DLChart = { openPro, mount, aggregate, sma, ema, bollinger, rsi, macd, dayStr, layouts };
  if (typeof module !== "undefined") module.exports = window.DLChart;
})();
