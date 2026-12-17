// Pure logic for the chart page: price alerts, compare lines, and replay steps. No DOM, so it can be tested offline.
(function () {
  const KEY = "dl-alerts";

  function loadAlerts(storage) {
    try { return JSON.parse(storage.getItem(KEY) || "[]"); } catch (e) { return []; }
  }
  function saveAlerts(storage, arr) {
    try { storage.setItem(KEY, JSON.stringify(arr)); } catch (e) {}
  }

  // op: 'above' or 'below'. The alert is made in the browser and fires once, the first time price crosses the level.
  function makeAlert(sym, op, value, now) {
    if (op !== "above" && op !== "below") throw new Error("op must be above or below");
    const v = Number(value);
    if (!isFinite(v) || v <= 0) throw new Error("price must be a positive number");
    return { id: Math.random().toString(36).slice(2, 9), sym: String(sym).toUpperCase(), op, value: v, created: now || Date.now(), lastPrice: null, fired: false, firedAt: null };
  }

  // Checks alerts for one symbol against its latest price. Returns the updated list and the alerts that just fired.
  // Crossing, not just being beyond the level: it needs the previous price on the other side.
  function evaluateAlerts(alerts, sym, price, now) {
    const fired = [];
    if (price == null || !isFinite(price)) return { alerts, fired };
    const out = alerts.map((a) => {
      if (a.sym !== sym || a.fired) return a;
      const prev = a.lastPrice == null ? price : a.lastPrice;
      const hit = a.op === "above" ? prev < a.value && price >= a.value : prev > a.value && price <= a.value;
      const next = Object.assign({}, a, { lastPrice: price });
      if (hit) { next.fired = true; next.firedAt = now || Date.now(); fired.push(next); }
      return next;
    });
    return { alerts: out, fired };
  }

  // Compare: both series as percent change from their first shared bar. Only bars present in both are kept.
  function compareLines(main, cmp) {
    const cm = new Map(cmp.map((x) => [x.time, x.close]));
    const common = main.filter((x) => cm.has(x.time));
    if (!common.length) return { main: [], cmp: [] };
    const m0 = common[0].close, c0 = cm.get(common[0].time);
    return {
      main: common.map((x) => ({ time: x.time, value: (x.close / m0 - 1) * 100 })),
      cmp: common.map((x) => ({ time: x.time, value: (cm.get(x.time) / c0 - 1) * 100 })),
    };
  }

  // Replay: move the replay position by dir (+1 or -1), kept inside the available bars.
  function replayStep(pos, total, dir) {
    if (total <= 0) return 0;
    return Math.max(0, Math.min(total - 1, pos + (dir >= 0 ? 1 : -1)));
  }
  // Where replay starts: a window of recent bars so there is history on screen.
  function replayStart(total, window) {
    return Math.max(Math.min(total - 1, 59), total - (window || 300) - 1);
  }


  // Measure: change between two chart points, as percent and as calendar days (bar times are unix seconds).
  function measure(a, b) {
    const pct = a.value ? ((b.value / a.value) - 1) * 100 : null;
    const days = Math.round((b.time - a.time) / 86400);
    return { pct, days, up: pct != null && pct >= 0 };
  }

  // Magnet: snap a price to the nearest open, high, low or close of the bar it sits on.
  function snapToBar(bar, price) {
    if (!bar || price == null || !isFinite(price)) return price;
    const opts = [bar.open, bar.high, bar.low, bar.close].filter((v) => typeof v === "number");
    if (!opts.length) return price;
    return opts.reduce((best, v) => (Math.abs(v - price) < Math.abs(best - price) ? v : best), opts[0]);
  }

  // Anchored VWAP: volume-weighted average typical price from the first bar at or after anchorTime onward.
  // Returns one value per bar: null before the anchor.
  function anchoredVwap(bars, anchorTime) {
    let pv = 0, vv = 0, started = false;
    return bars.map((x) => {
      if (!started && x.time >= anchorTime) started = true;
      if (!started) return null;
      const t = (x.high + x.low + x.close) / 3, v = x.volume || 0;
      pv += t * v; vv += v;
      return vv ? pv / vv : null;
    });
  }

  // Templates: a named set of indicators and chart options, saved in this browser.
  const TKEY = "dl-templates";
  const MAX_TEMPLATES = 20;
  function loadTemplates(storage) {
    try { const a = JSON.parse(storage.getItem(TKEY) || "[]"); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }
  function saveTemplate(storage, name, state) {
    const clean = String(name || "").replace(/<[^>]*>/g, "").replace(/[<>]/g, "").trim().slice(0, 40);
    if (!clean) throw new Error("name the template");
    const list = loadTemplates(storage).filter((t) => t.name !== clean);
    if (list.length >= MAX_TEMPLATES) throw new Error("you can keep up to " + MAX_TEMPLATES + " templates");
    const t = { name: clean, on: (state.on || []).map(String).slice(0, 20), type: String(state.type || "Candles"), logMode: !!state.logMode, saved: new Date().toISOString().slice(0, 10) };
    list.push(t);
    try { storage.setItem(TKEY, JSON.stringify(list)); } catch (e) {}
    return t;
  }
  function deleteTemplate(storage, name) {
    const list = loadTemplates(storage).filter((t) => t.name !== name);
    try { storage.setItem(TKEY, JSON.stringify(list)); } catch (e) {}
    return list;
  }

  // Undo: drop the last drawing. Returns a new list; the original is not changed.
  function undoDrawing(marks) {
    return marks.slice(0, -1);
  }

  // Data freshness line for the chart: the last bar's date in India time and whether it is today.
  // lastTime is unix seconds with the India offset already added by the server (as the chart uses it).
  function freshness(lastTime, nowMs) {
    if (!lastTime) return "No data";
    const d = new Date((lastTime) * 1000).toISOString().slice(0, 10);
    const today = new Date((nowMs + 19800000)).toISOString().slice(0, 10);
    const ageDays = Math.round((Date.parse(today) - Date.parse(d)) / 86400000);
    const when = ageDays <= 0 ? "today" : ageDays === 1 ? "yesterday" : d;
    return "Last bar " + when + " · prices may be delayed, NSE data";
  }


  // Relative strength: the stock against a benchmark (Nifty), rebased to 100 at the first shared bar.
  // Rising means the stock is outperforming the benchmark.
  function relativeStrength(main, bench) {
    const bm = new Map(bench.map((x) => [x.time, x.close]));
    const common = main.filter((x) => bm.has(x.time));
    if (!common.length) return [];
    const m0 = common[0].close, b0 = bm.get(common[0].time);
    return common.map((x) => ({ time: x.time, value: 100 * (x.close / m0) / (bm.get(x.time) / b0) }));
  }

  // Joins the packed 10-year daily bars (older days) to the recent live bars (newer days).
  // Both lists are {time, open, high, low, close, volume} with time in the chart's day convention.
  function mergeBars(long, live) {
    if (!long || !long.length) return live || [];
    if (!live || !live.length) return long;
    const firstLiveDay = Math.floor(live[0].time / 86400);
    let k = long.findIndex((b) => Math.floor(b.time / 86400) >= firstLiveDay);
    if (k < 0) k = long.length;
    return long.slice(0, k).concat(live);
  }

  // A random id for this browser, kept in localStorage. Server alerts are stored under it.
  function getClientId(storage) {
    let id = null;
    try { id = storage.getItem("dl-client"); } catch (e) {}
    if (id && /^[A-Za-z0-9_-]{16,64}$/.test(id)) return id;
    const raw = (typeof crypto !== "undefined" && crypto.randomUUID) ? crypto.randomUUID() : Array.from({ length: 32 }, () => Math.floor(Math.random() * 36).toString(36)).join("");
    id = raw.replace(/[^A-Za-z0-9_-]/g, "");
    try { storage.setItem("dl-client", id); } catch (e) {}
    return id;
  }

  const api = { loadAlerts, saveAlerts, makeAlert, evaluateAlerts, compareLines, replayStep, replayStart, measure, snapToBar, anchoredVwap, loadTemplates, saveTemplate, deleteTemplate, undoDrawing, freshness, relativeStrength, mergeBars, getClientId };
  if (typeof window !== "undefined") window.ChartLogic = api;
  if (typeof module !== "undefined") module.exports = api;
})();
