// Batch 1: drawing tools on top of the chart (trend line, horizontal level, box, Fibonacci, note).
// Drawings are stored by price and date, so they stay in place when you zoom or change timeframe.
// Saved per stock in this browser (localStorage key "dl-draw:<symbol>").
(function () {
  const COL = { trend: "#3b82f6", hline: "#d9a441", rect: "#a855f7", fib: "#06b6d4", note: "#e5e7eb" };
  const FIB = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
  const MODES = [["select", "Select"], ["trend", "Trend"], ["hline", "Level"], ["rect", "Box"], ["fib", "Fib"], ["note", "Note"]];
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const store = {
    key: (sym) => "dl-draw:" + sym,
    load(sym) { try { return JSON.parse(localStorage.getItem(this.key(sym)) || "[]"); } catch (e) { return []; } },
    save(sym, arr) { try { localStorage.setItem(this.key(sym), JSON.stringify(arr)); } catch (e) {} },
  };

  // Fibonacci levels between a start and an end price (pure).
  function fibLevels(start, end) {
    return FIB.map((r) => ({ r, p: end - (end - start) * r }));
  }

  // A drawing: a and b are points {t: 'YYYY-MM-DD', p: price}. b is null for level and note.
  function makeDrawing(type, a, b, text) {
    return { id: Math.random().toString(36).slice(2, 9), type, a, b: b || null, text: text || "" };
  }

  // Pure: SVG markup for one drawing. xOf(date) and yOf(price) return pixels or null. width in pixels.
  function svgFor(d, xOf, yOf, width) {
    const c = COL[d.type] || "#888";
    const ax = xOf(d.a.t), ay = yOf(d.a.p);
    if (d.type === "hline") {
      if (ay == null) return "";
      return `<line x1="0" x2="${width}" y1="${ay}" y2="${ay}" stroke="${c}" stroke-width="1.5"/><text x="4" y="${ay - 4}" fill="${c}" font-size="11">${esc(d.text || d.a.p.toFixed(1))}</text>`;
    }
    if (d.type === "note") {
      if (ax == null || ay == null) return "";
      return `<text x="${ax}" y="${ay}" fill="${c}" font-size="12">${esc(d.text || "Note")}</text>`;
    }
    if (!d.b) return "";
    const bx = xOf(d.b.t), by = yOf(d.b.p);
    if (ax == null || ay == null || bx == null || by == null) return "";
    if (d.type === "trend") {
      return `<line x1="${ax}" y1="${ay}" x2="${bx}" y2="${by}" stroke="${c}" stroke-width="1.5"/><circle cx="${ax}" cy="${ay}" r="3" fill="${c}"/><circle cx="${bx}" cy="${by}" r="3" fill="${c}"/>`;
    }
    if (d.type === "rect") {
      const x = Math.min(ax, bx), y = Math.min(ay, by);
      return `<rect x="${x}" y="${y}" width="${Math.abs(bx - ax)}" height="${Math.abs(by - ay)}" fill="${c}" fill-opacity="0.12" stroke="${c}" stroke-width="1"/>`;
    }
    if (d.type === "fib") {
      const x0 = Math.min(ax, bx);
      return fibLevels(d.a.p, d.b.p).map(({ r, p }) => {
        const y = yOf(p);
        if (y == null) return "";
        return `<line x1="${x0}" x2="${width}" y1="${y}" y2="${y}" stroke="${c}" stroke-width="1" stroke-dasharray="4 3"/><text x="${x0 + 4}" y="${y - 3}" fill="${c}" font-size="10">${(r * 100).toFixed(1)}% ${p.toFixed(1)}</text>`;
      }).join("");
    }
    return "";
  }

  // Date from a Lightweight Charts time (string or {year, month, day}).
  function dateFrom(time) {
    if (!time) return null;
    if (typeof time === "string") return time;
    if (typeof time === "object" && time.year) {
      const m = String(time.month).padStart(2, "0"), d = String(time.day).padStart(2, "0");
      return `${time.year}-${m}-${d}`;
    }
    return null;
  }

  const hosts = new Set(); // every chart host with drawings, so one window resize redraws them all

  // Wires the drawing layer into one chart build. ctx comes from chart-pro's onBuild.
  function attach(ctx, sym) {
    const { chart, candle, host, priceDiv } = ctx;
    if (host._dlOverlay) host._dlOverlay.remove();
    host.style.position = "relative";
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%";
    host.appendChild(svg);
    host._dlOverlay = svg;
    if (!host._dlMode) host._dlMode = "select";
    host._dlPending = null;
    host._dlSym = sym;

    const xOf = (t) => { try { const x = chart.timeScale().timeToCoordinate(t); return x == null ? null : x; } catch (e) { return null; } };
    const yOf = (p) => { try { const y = candle.priceToCoordinate(p); return y == null ? null : y; } catch (e) { return null; } };

    function redraw() {
      const w = priceDiv.clientWidth, h = priceDiv.clientHeight;
      svg.setAttribute("width", w);
      svg.setAttribute("height", h);
      svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
      svg.innerHTML = store.load(sym).map((d) => svgFor(d, xOf, yOf, w)).join("");
      svg.style.pointerEvents = host._dlMode === "select" ? "none" : "auto";
    }
    host._dlRedraw = redraw;
    hosts.add(host);

    function toPoint(clientX, clientY) {
      const r = svg.getBoundingClientRect();
      const x = clientX - r.left, y = clientY - r.top;
      const date = dateFrom(chart.timeScale().coordinateToTime(x));
      const price = candle.coordinateToPrice(y);
      if (!date || price == null || !isFinite(price)) return null;
      return { t: date, p: Math.round(price * 100) / 100 };
    }

    svg.onclick = (e) => {
      const mode = host._dlMode;
      if (mode === "select") return;
      const pt = toPoint(e.clientX, e.clientY);
      if (!pt) return;
      const arr = store.load(sym);
      if (mode === "hline") {
        arr.push(makeDrawing("hline", pt, null, ""));
      } else if (mode === "note") {
        const text = window.prompt("Note text", "");
        if (text) arr.push(makeDrawing("note", pt, null, text));
      } else if (!host._dlPending) {
        host._dlPending = pt; // first point of a two-point drawing
        return redraw();
      } else {
        arr.push(makeDrawing(mode, host._dlPending, pt, ""));
        host._dlPending = null;
      }
      store.save(sym, arr);
      redraw();
    };

    chart.timeScale().subscribeVisibleLogicalRangeChange(redraw);
    if (!window._dlToolsResize) {
      window._dlToolsResize = true;
      window.addEventListener("resize", () => hosts.forEach((h) => h._dlRedraw && h._dlRedraw()));
    }
    redraw();
    return { redraw };
  }

  // Toolbar: mode buttons, undo and clear. state.refresh re-draws the bar after a change.
  function toolbarHook(sym) {
    return (bar, state, host) => {
      const chip = (on, label, fn) => {
        const b = document.createElement("button");
        b.className = "chip " + (on ? "on" : "");
        b.textContent = label;
        b.onclick = fn;
        bar.appendChild(b);
      };
      const changed = () => { if (host._dlRedraw) host._dlRedraw(); if (state.refresh) state.refresh(); };
      MODES.forEach(([m, n]) => chip(host._dlMode === m, n, () => { host._dlMode = m; host._dlPending = null; changed(); }));
      chip(false, "Undo", () => { const a = store.load(sym); a.pop(); store.save(sym, a); changed(); });
      chip(false, "Clear", () => { if (window.confirm("Remove all drawings on this chart?")) { store.save(sym, []); changed(); } });
    };
  }

  const api = { store, fibLevels, makeDrawing, svgFor, attach, toolbarHook, dateFrom, MODES };
  if (typeof window !== "undefined") window.DLTools = api;
  if (typeof module !== "undefined") module.exports = api;
})();
