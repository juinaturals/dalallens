// Holding-call scorecard, pure logic. A call is recorded on the day it is shown and checked later against Nifty.
(function (root) {
  "use strict";
  const HORIZONS = [1, 3, 6, 12]; // months. 1 month is an early look, not a verdict.
  const COST = 0.5;               // per cent for a sell and a buy together; a call must beat this to count as right
  const MAX_ROWS = 1600, DAY = 864e5;
  const KIND = { "TOP UP": "buy", TRIM: "sell", EXIT: "sell" }; // HOLD and REVIEW are recorded but not graded
  const GOLD = /^(GOLDBEES|GOLDCASE|GOLDETF|GOLDIETF|GOLDSHARE|AXISGOLD|HDFCGOLD|KOTAKGOLD|SBIGETS|AONEGOLD|LICMFGOLD|SETFGOLD|BSLGOLDETF|IVZINGOLD|GOLD1|QGOLDHALF|SILVERBEES|SILVERCASE|SILVERIETF|SILVERETF|AONESILVER|SILVER1)$|^SGB/;

  const dayOf = (sec) => new Date((sec + 19800) * 1000).toISOString().slice(0, 10);
  function addMonths(day, m) {
    const [y, mo, d] = day.split("-").map(Number);
    const last = new Date(Date.UTC(y, mo - 1 + m + 1, 0)).getUTCDate();
    return new Date(Date.UTC(y, mo - 1 + m, Math.min(d, last))).toISOString().slice(0, 10);
  }

  // rows: [{d,s,a,p,x,w}]. One row per stock when its action changes; on the same day the latest call wins.
  // calls: [{s, act, price, stop, why}]. Returns the same array if nothing changed.
  function record(rows, calls, day) {
    let out = rows, changed = false;
    const edit = () => { if (!changed) { out = rows.slice(); changed = true; } };
    for (const c of calls) {
      if (!c || !c.s || !c.act || !(c.price > 0)) continue;
      let i = out.length - 1; while (i >= 0 && out[i].s !== c.s) i--;
      let prev = i >= 0 ? out[i] : null;
      if (prev && prev.d === day) {
        if (prev.a === c.act) continue;
        edit(); out.splice(i, 1);
        let j = i - 1; while (j >= 0 && out[j].s !== c.s) j--;
        prev = j >= 0 ? out[j] : null;
      }
      if (prev && prev.a === c.act) continue;
      edit();
      out.push({ d: day, s: c.s, a: c.act, p: +c.price.toFixed(2), x: c.stop > 0 ? +c.stop.toFixed(2) : 0, w: String(c.why || "").slice(0, 60) });
    }
    return out.length > MAX_ROWS ? out.slice(-MAX_ROWS) : out;
  }

  // series: {t:[seconds], c:[close]} daily, oldest first. Close on or before the day, or null.
  function closeOn(series, day) {
    let v = null;
    for (let i = 0; i < series.t.length; i++) { if (dayOf(series.t[i]) <= day) v = series.c[i]; else break; }
    return v;
  }
  const covers = (series, day) => series && series.t.length &&
    Date.parse(dayOf(series.t[series.t.length - 1])) >= Date.parse(day) - 4 * DAY;

  // One row at one horizon. state: "due" (not old enough), "nodata", or "done".
  // Both prices come from the same adjusted series, so a split or bonus is not counted as a fall.
  function check(row, months, series, nifty, today) {
    const due = addMonths(row.d, months);
    if (due >= today) return { state: "due", due };
    if (!covers(series, due) || !covers(nifty, due)) return { state: "nodata", due };
    const p0 = closeOn(series, row.d), p1 = closeOn(series, due), n0 = closeOn(nifty, row.d), n1 = closeOn(nifty, due);
    if (!p0 || !p1 || !n0 || !n1) return { state: "nodata", due };
    const ret = (p1 / p0 - 1) * 100, excess = ret - (n1 / n0 - 1) * 100;
    const kind = GOLD.test(row.s) ? null : KIND[row.a];
    const ok = kind === "buy" ? excess > COST : kind === "sell" ? excess < -COST : null;
    return { state: "done", due, ret, excess, ok };
  }

  // seriesOf(symbol) returns a series, or null if not loaded.
  function score(rows, seriesOf, nifty, today, horizons = HORIZONS) {
    const out = {};
    for (const hz of horizons) {
      const by = {};
      let nodata = 0;
      for (const r of rows) {
        const res = check(r, hz, seriesOf(r.s), nifty, today);
        if (res.state === "nodata") nodata++;
        if (res.state !== "done") continue;
        const g = (by[r.a] ||= { n: 0, graded: 0, hits: 0, sum: 0 });
        g.n++; g.sum += res.excess;
        if (res.ok !== null) { g.graded++; if (res.ok) g.hits++; }
      }
      for (const g of Object.values(by)) g.avg = g.sum / g.n;
      out[hz] = { by, nodata };
    }
    return out;
  }

  // Symbols whose history is needed now: only calls old enough for the first check.
  const needed = (rows, today) => [...new Set(rows.filter((r) => addMonths(r.d, HORIZONS[0]) < today).map((r) => r.s))];

  const csv = (rows) => "date,symbol,call,price,exit_level,reason\n" +
    rows.map((r) => [r.d, r.s, r.a, r.p, r.x || "", '"' + String(r.w).replace(/"/g, '""') + '"'].join(",")).join("\n");

  // 95% range for a hit rate (Wilson). With few calls the range is wide, which is the point.
  function range(hits, n) {
    if (!n) return null;
    const z = 1.96, p = hits / n, d = 1 + (z * z) / n, mid = p + (z * z) / (2 * n), half = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
    return { lo: Math.max(0, (mid - half) / d) * 100, hi: Math.min(1, (mid + half) / d) * 100 };
  }
  const MIN_SHOW = 5;
  function verdict(hits, n) {
    if (!n) return "not graded";
    if (n < MIN_SHOW) return `${hits} of ${n} right`;
    const r = range(hits, n), v = r.lo > 50 ? "better than a coin toss" : r.hi < 50 ? "worse than a coin toss" : "cannot tell from a coin toss yet";
    return `${Math.round((hits / n) * 100)}% right (${hits} of ${n}, likely ${Math.round(r.lo)} to ${Math.round(r.hi)}%): ${v}`;
  }

  // Latest call of each stock, measured from the call day to the latest close. Not graded: it is still running.
  function soFar(rows, seriesOf, nifty, today) {
    const last = new Map();
    for (const r of rows) last.set(r.s, r);
    const out = [];
    for (const r of last.values()) {
      const s = seriesOf(r.s);
      if (r.d >= today || !s || !s.t.length || !nifty || !nifty.t.length) continue;
      const end = dayOf(s.t[s.t.length - 1]);
      if (end <= r.d) continue;
      const p0 = closeOn(s, r.d), p1 = closeOn(s, end), n0 = closeOn(nifty, r.d), n1 = closeOn(nifty, end);
      if (p0 && p1 && n0 && n1) out.push({ ...r, end, ret: (p1 / p0 - 1) * 100, excess: (p1 / p0 - n1 / n0) * 100 });
    }
    return out.sort((a, b) => (a.d < b.d ? 1 : -1));
  }

  // Calls the older call journal saved before this record began (My Analysis). Real dated calls, taken before the buy checks.
  function importJournal(rows, journal, today) {
    const first = rows.find((r) => r.src !== "j");
    const before = first ? first.d : today, have = new Set(rows.map((r) => r.d + "|" + r.s)), add = new Map();
    for (const e of journal || []) {
      if (!e || !e.s || !e.act || !(e.price > 0) || !(e.d < before) || have.has(e.d + "|" + e.s)) continue;
      add.set(e.d + "|" + e.s, { d: e.d, s: e.s, a: e.act === "REDUCE" ? "TRIM" : e.act, p: +e.price, x: e.exit > 0 ? e.exit : 0, w: String(e.why || "").slice(0, 60), src: "j" });
    }
    if (!add.size) return rows;
    return [...rows, ...add.values()].sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0)).slice(-MAX_ROWS);
  }

  // Replay of one engine input, the weekly trend, at past month ends. Each sample uses only bars up to that day.
  // bars: {t,o,h,l,c,v}. analyse: Engine.analyse. Result: [{dir, excess}] where excess is the next 63 sessions vs Nifty.
  function replay(bars, nifty, analyse, months = 36) {
    const out = [], n = bars.t.length, AHEAD = 63, ends = [];
    for (let i = 0; i + 1 < n; i++) if (dayOf(bars.t[i]).slice(0, 7) !== dayOf(bars.t[i + 1]).slice(0, 7)) ends.push(i);
    for (const i of ends.filter((i) => i + AHEAD < n && i >= 300).slice(-months)) {
      const cut = {};
      for (const k of ["t", "o", "h", "l", "c", "v"]) cut[k] = bars[k].slice(Math.max(0, i - 599), i + 1);
      const a = analyse(cut);
      if (!a || !a.ctx) continue;
      const n0 = closeOn(nifty, dayOf(bars.t[i])), n1 = closeOn(nifty, dayOf(bars.t[i + AHEAD]));
      if (n0 && n1) out.push({ dir: Math.sign(a.ctx.dirs.W), excess: (bars.c[i + AHEAD] / bars.c[i] - n1 / n0) * 100 });
    }
    return out;
  }
  function replaySummary(samples) {
    return [1, 0, -1].map((dir) => {
      const g = samples.filter((x) => x.dir === dir), n = g.length;
      return { dir, n, avg: n ? g.reduce((s, x) => s + x.excess, 0) / n : null, beat: n ? (g.filter((x) => x.excess > 0).length / n) * 100 : null };
    });
  }

  const api = { range, verdict, soFar, importJournal, replay, replaySummary, HORIZONS, COST, KIND, addMonths, record, closeOn, check, score, needed, csv };
  root.CallScore = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
