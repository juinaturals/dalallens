// Loads a stock's 10-year daily history from the packed files (/ph/<folder>/<name>.bin, see scripts/pack_history.py)
// and joins it to the live series. Old days come from the packed file; the last days come from the live feed.
// Needs history-codec.js (window.DLHistory) to be loaded first.
(function () {
  // Same file-name rule as scripts/fetch_history.mjs (safeName and shardOf).
  function safeName(sym) {
    return String(sym).replace(/\^/g, "IDX_").replace(/[^A-Za-z0-9_-]/g, (c) => "_" + c.charCodeAt(0).toString(16));
  }
  function shardOf(name) {
    const c = name[0].toUpperCase();
    return /[A-Z]/.test(c) ? c : /[0-9]/.test(c) ? "0-9" : "_";
  }
  function urlFor(sym) {
    const n = safeName(sym);
    return "/ph/" + shardOf(n) + "/" + n + ".bin";
  }
  const dayOf = (t) => new Date((t + 19800) * 1000).toISOString().slice(0, 10); // IST day, as the portal uses

  // long, live: {t,o,h,l,c,v} arrays. Keeps the packed bars before the live series starts, then the live bars.
  function merge(long, live) {
    if (!long || !long.t || !long.t.length) return live;
    if (!live || !live.t || !live.t.length) return long;
    const firstLive = dayOf(live.t[0]);
    let k = long.t.findIndex((t) => dayOf(t) >= firstLive);
    if (k < 0) k = long.t.length;
    const cat = (a, b) => a.slice(0, k).concat(b);
    return {
      t: cat(long.t, live.t),
      o: cat(long.o, live.o),
      h: cat(long.h, live.h),
      l: cat(long.l, live.l),
      c: cat(long.c, live.c),
      v: cat(long.v || [], live.v || []),
    };
  }

  const cache = new Map(); // sym -> { status: 'loading' | 'done', bars: arrays | null, waiters: [] }

  // Returns the best series right now (joined if the packed file is loaded, otherwise live).
  // The first time a stock is asked for, the packed file loads in the background and onReady() runs once it is ready.
  function get(sym, live, onReady) {
    let e = cache.get(sym);
    if (e && e.status === "done") return merge(e.bars, live);
    if (!e) {
      e = { status: "loading", bars: null, waiters: [] };
      cache.set(sym, e);
      fetch(urlFor(sym))
        .then((r) => (r.ok ? r.arrayBuffer() : null))
        .then((buf) => (buf && window.DLHistory ? window.DLHistory.decodeHistory(buf) : null))
        .catch(() => null)
        .then((bars) => {
          e.status = "done";
          if (bars && bars.length) {
            e.bars = { t: bars.map((b) => b.d), o: bars.map((b) => b.o), h: bars.map((b) => b.h), l: bars.map((b) => b.l), c: bars.map((b) => b.c), v: bars.map((b) => b.v) };
          }
          const w = e.waiters.splice(0);
          w.forEach((f) => { try { f(); } catch (err) {} });
        });
    }
    if (onReady) e.waiters.push(onReady);
    return live;
  }

  const api = { get, merge, urlFor, safeName, shardOf, dayOf };
  if (typeof window !== "undefined") window.DLHist = api;
  if (typeof module !== "undefined") module.exports = api;
})();
