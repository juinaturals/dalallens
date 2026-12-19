// Proof check engine: tests today's setup against a stock's own history. Pure (no DOM, no network).
// Every figure for a past day uses only prices up to that day. Outcomes start at the NEXT day's close.
(function (G) {
"use strict";
const MIN = 300;                                  // about 14 months of daily bars
const HZ = [[21, "1 month"], [63, "3 months"], [126, "6 months"], [252, "1 year"]];
const minOf = (a) => { let m = Infinity; for (const x of a) if (x < m) m = x; return a.length ? m : null; };
const maxOf = (a) => { let m = -Infinity; for (const x of a) if (x > m) m = x; return a.length ? m : null; };
const med = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const avg = (a) => (a.length ? a.reduce((t, x) => t + x, 0) / a.length : null);
const ist = (t) => new Date((t + 19800) * 1000);
const iso = (t) => ist(t).toISOString().slice(0, 10);
const pct = (a, b) => (a / b - 1) * 100;

function sma(a, n) { const o = new Array(a.length).fill(null); let s = 0; for (let i = 0; i < a.length; i++) { s += a[i]; if (i >= n) s -= a[i - n]; if (i >= n - 1) o[i] = s / n; } return o; }
function rsi(c, n = 14) {
  const o = new Array(c.length).fill(null); let g = 0, l = 0;
  for (let i = 1; i < c.length; i++) {
    const d = c[i] - c[i - 1], u = Math.max(d, 0), w = Math.max(-d, 0);
    if (i <= n) { g += u / n; l += w / n; } else { g = (g * (n - 1) + u) / n; l = (l * (n - 1) + w) / n; }
    if (i >= n) o[i] = l === 0 ? (g === 0 ? 50 : 100) : 100 - 100 / (1 + g / l);
  }
  return o;
}

// Same trend rule and averages as engine.js (trendOf), so past calls match what the portal says today.
function trendDir(p, f, m, s0) {
  if (f == null || m == null) return null;
  const S = s0 == null ? m : s0;
  if (p > f && f > m && m > S) return 2;
  if ((p > m && m > S) || (p > S && m > S)) return 1;
  if (p < f && f < m && m < S) return -2;
  if ((p < m && m < S) || (p < S && m > S)) return -1;
  return 0;
}
const MAS = { W: [10, 30, 40], M: [6, 12, 24] }, MINB = { W: 30, M: 14 };
const weekKey = (t) => { const d = ist(t), dow = (d.getUTCDay() + 6) % 7; return Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - dow) / 864e5); };
const monthKey = (t) => { const d = ist(t); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };
// done = closes of completed periods before today; p = today's price (the live bar of the current period)
function dirAt(done, p, mode) {
  const n = done.length + 1;
  if (n < MINB[mode]) return null;
  const av = (k) => { if (n < k) return null; let s = p; for (let i = done.length - k + 1; i < done.length; i++) s += done[i]; return s / k; };
  const [a, b, c] = MAS[mode];
  return trendDir(p, av(a), av(b), av(c));
}

function features(S) {
  const { t, c } = S, n = c.length, s50 = sma(c, 50), s200 = sma(c, 200), r = rsi(c), W = [], M = [], F = new Array(n);
  let wk = weekKey(t[0]), mk = monthKey(t[0]), wDone = [], mDone = [];
  for (let i = 0; i < n; i++) {
    const w = weekKey(t[i]), m = monthKey(t[i]);
    if (w !== wk) { W.push(c[i - 1]); wk = w; wDone = W.slice(-45); }
    if (m !== mk) { M.push(c[i - 1]); mk = m; mDone = M.slice(-30); }
    F[i] = { W: dirAt(wDone, c[i], "W"), M: dirAt(mDone, c[i], "M"), above200: s200[i] == null ? null : c[i] > s200[i], rsi: r[i], s50: s50[i], s200: s200[i] };
  }
  return { F, wDone, mDone };
}

const sign = (x) => (x > 0 ? 1 : x < 0 ? -1 : 0);
const band = (r) => (r < 40 ? "low" : r > 60 ? "high" : "mid");
const word = (d) => (d > 0 ? "up" : d < 0 ? "down" : "flat");
const MATCH = [
  { text: "same weekly and monthly trend, same side of the 200-day average and similar RSI", key: (f) => [sign(f.W), sign(f.M), f.above200, band(f.rsi)].join() },
  { text: "same weekly and monthly trend and same side of the 200-day average", key: (f) => [sign(f.W), sign(f.M), f.above200].join() },
  { text: "same weekly and monthly trend", key: (f) => [sign(f.W), sign(f.M)].join() },
];
const usable = (f) => f.W != null && f.M != null && f.above200 != null && f.rsi != null;

function benchMap(bench) {
  if (!bench || !bench.c) return null;
  const days = [], px = [];
  bench.t.forEach((x, i) => { if (bench.c[i] > 0) { days.push(iso(x)); px.push(bench.c[i]); } });
  return (d) => { let lo = 0, hi = days.length - 1, r = null; while (lo <= hi) { const m = (lo + hi) >> 1; if (days[m] <= d) { r = px[m]; lo = m + 1; } else hi = m - 1; } return r; };
}

function outcome(S, j, h) { return pct(S.c[j + 1 + h], S.c[j + 1]); }
function stats(list) {
  if (!list.length) return { n: 0 };
  const r = list.map((x) => x.r), ex = list.map((x) => x.ex).filter((x) => x != null);
  return { n: r.length, win: (r.filter((x) => x > 0).length / r.length) * 100, median: med(r), avg: avg(r), worst: minOf(r), best: maxOf(r), vsNifty: med(ex) };
}

function analogs(S, F, bm) {
  const n = S.c.length, now = F[n - 1];
  if (!usable(now)) return null;
  const sample = (match, h, gap) => {
    const out = []; let last = -1e9;
    for (let j = 0; j + 1 + h < n; j++) {
      const f = F[j];
      if (!usable(f) || (match && match.key(f) !== match.key(now)) || j - last < gap) continue;
      last = j;
      const r = outcome(S, j, h);
      let ex = null;
      if (bm) { const a = bm(iso(S.t[j + 1])), b = bm(iso(S.t[j + 1 + h])); if (a && b) ex = r - pct(b, a); }
      out.push({ d: iso(S.t[j]), r, ex });
    }
    return out;
  };
  let level = 0; while (level < MATCH.length - 1 && sample(MATCH[level], 63, 63).length < 8) level++;
  const m = MATCH[level];
  return {
    level, text: m.text,
    state: `Weekly ${word(now.W)}, monthly ${word(now.M)}, ${now.above200 ? "above" : "below"} the 200-day average, RSI ${Math.round(now.rsi)}`,
    // similar days are spaced one full holding period apart so one rally is not counted many times
    rows: HZ.map(([h, label]) => ({ h, label, like: stats(sample(m, h, h)), any: stats(sample(null, h, 5)) })),
    cases: sample(m, 63, 63).slice(-10).reverse(),
  };
}

// The portal's trend rule replayed: buy when weekly and monthly are both up, leave when both are down.
function replay(S, F, cost = 0.25) {
  const n = S.c.length, trades = [], marks = [];
  let start = F.findIndex(usable); if (start < 0) return null;
  let held = null, eq = 1, peak = 1, dd = 0, hp = S.c[start], hdd = 0, inDays = 0, pend = null;
  for (let i = start; i < n; i++) {
    if (i > start && held) { eq *= S.c[i] / S.c[i - 1]; inDays++; held.low = Math.min(held.low, S.c[i]); }
    if (pend === "buy" && !held) { held = { i, buy: S.c[i], low: S.c[i] }; eq *= 1 - cost / 100; marks.push({ i, k: "buy" }); }
    else if (pend === "sell" && held) { eq *= 1 - cost / 100; trades.push(trade(S, held, i, false, cost)); marks.push({ i, k: "sell" }); held = null; }
    pend = null;
    peak = Math.max(peak, eq); dd = Math.min(dd, eq / peak - 1);
    hp = Math.max(hp, S.c[i]); hdd = Math.min(hdd, S.c[i] / hp - 1);
    if ((i - start) % 5 === 0 && usable(F[i])) {
      if (!held && F[i].W > 0 && F[i].M > 0) pend = "buy";
      else if (held && F[i].W < 0 && F[i].M < 0) pend = "sell";
    }
  }
  if (held) trades.push(trade(S, held, n - 1, true, cost));
  const closed = trades.filter((x) => !x.open);
  return {
    from: iso(S.t[start]), trades, marks, start,
    closed: closed.length, winRate: closed.length ? (closed.filter((x) => x.ret > 0).length / closed.length) * 100 : null,
    rule: (eq - 1) * 100, hold: pct(S.c[n - 1], S.c[start]), ruleDD: dd * 100, holdDD: hdd * 100, inMarket: (inDays / Math.max(1, n - 1 - start)) * 100,
  };
}
function trade(S, h, i, open, cost) {
  return { from: iso(S.t[h.i]), buy: h.buy, to: iso(S.t[i]), sell: S.c[i], open, days: i - h.i, ret: ((S.c[i] * (1 - cost / 100)) / (h.buy * (1 + cost / 100)) - 1) * 100, worst: pct(h.low, h.buy) };
}

function seasonality(S, bm, now) {
  const ends = [];                                   // last close of each month
  for (let i = 0; i < S.c.length; i++) {
    const k = monthKey(S.t[i]);
    if (ends.length && ends[ends.length - 1].k === k) ends[ends.length - 1] = { k, c: S.c[i], d: iso(S.t[i]) };
    else ends.push({ k, c: S.c[i], d: iso(S.t[i]) });
  }
  const cur = monthKey(now), grid = {}, by = Array.from({ length: 12 }, () => ({ r: [], ex: [] }));
  for (let i = 1; i < ends.length; i++) {
    const e = ends[i], p = ends[i - 1];
    if (e.k >= cur || e.k !== p.k + 1) continue;     // unfinished or gap month
    const y = Math.floor(e.k / 12), m = e.k % 12, r = pct(e.c, p.c);
    (grid[y] ||= new Array(12).fill(null))[m] = r;
    by[m].r.push(r);
    if (bm) { const a = bm(p.d), b = bm(e.d); if (a && b) by[m].ex.push(r - pct(b, a)); }
  }
  const months = by.map((x) => ({ n: x.r.length, avg: avg(x.r), median: med(x.r), up: x.r.length ? (x.r.filter((v) => v > 0).length / x.r.length) * 100 : null, vsNifty: avg(x.ex) }));
  // the next 3 months starting from this calendar date, in each earlier year
  const last = S.t[S.t.length - 1], d0 = ist(last), window = [];
  for (let back = 1; back <= 10; back++) {
    const from = Date.UTC(d0.getUTCFullYear() - back, d0.getUTCMonth(), d0.getUTCDate()) / 1000;
    const i = S.t.findIndex((x) => x >= from);
    if (i < 0 || S.t[i] - from > 10 * 86400 || i + 63 >= S.c.length) continue;
    window.push({ year: d0.getUTCFullYear() - back, r: pct(S.c[i + 63], S.c[i]) });
  }
  return { grid, months, window };
}

function drawdowns(S) {
  let peak = S.c[0], pi = 0, inFall = null; const falls = [];
  let maxDD = 0;
  for (let i = 1; i < S.c.length; i++) {
    if (S.c[i] >= peak) { if (inFall) { falls.push({ ...inFall, back: i - inFall.pi }); inFall = null; } peak = S.c[i]; pi = i; continue; }
    const d = pct(S.c[i], peak); maxDD = Math.min(maxDD, d);
    if (d <= -20) { if (!inFall) inFall = { pi, depth: d, from: iso(S.t[pi]) }; else inFall.depth = Math.min(inFall.depth, d); }
  }
  return { now: pct(S.c[S.c.length - 1], peak), max: maxDD, falls: falls.length + (inFall ? 1 : 0), recovered: falls.length, medianDays: med(falls.map((x) => x.back)), open: !!inFall };
}

// Price at which a trend reading would change if today's close were different.
function flipPrice(done, price, mode, want) {
  const ok = (p) => { const d = dirAt(done, p, mode); return d != null && (want > 0 ? d > 0 : d < 0); };
  if (ok(price)) return null;
  for (let k = 1; k <= 160; k++) { const p = price * (1 + (want > 0 ? 1 : -1) * k * 0.005); if (p <= 0) break; if (ok(p)) return p; }
  return null;
}

function checks(S, F, bm) {
  const n = S.c.length, i = n - 1, p = S.c[i], f = F[i], out = [];
  const add = (id, label, pass, detail) => out.push({ id, label, pass, detail });
  const hi = Math.max(...S.c.slice(-252)), fromHi = pct(p, hi);
  add("month", "Monthly trend is up", f.M == null ? null : f.M > 0, f.M == null ? "Not enough history" : `Monthly is ${word(f.M)}`);
  add("week", "Weekly trend is up", f.W == null ? null : f.W > 0, f.W == null ? "Not enough history" : `Weekly is ${word(f.W)}`);
  add("d200", "Price above its 200-day average", f.above200, f.s200 ? `${pct(p, f.s200).toFixed(1)}% from the average of ${f.s200.toFixed(1)}` : "Not enough history");
  add("cross", "50-day average above 200-day", f.s200 == null ? null : f.s50 > f.s200, f.s200 == null ? "Not enough history" : `50-day ${f.s50.toFixed(1)}, 200-day ${f.s200.toFixed(1)}`);
  add("rsi", "Momentum neither weak nor overheated (RSI 40 to 70)", f.rsi == null ? null : f.rsi >= 40 && f.rsi <= 70, `RSI ${Math.round(f.rsi)}`);
  let rel = null;
  if (bm && n > 126) { const a = bm(iso(S.t[i - 126])), b = bm(iso(S.t[i])); if (a && b) rel = pct(p, S.c[i - 126]) - pct(b, a); }
  add("rel", "Beat Nifty over 6 months", rel == null ? null : rel > 0, rel == null ? "Nifty history unavailable" : `${rel >= 0 ? "+" : ""}${rel.toFixed(1)} points against Nifty`);
  add("high", "Within 25% of its 1-year high", fromHi >= -25, `${fromHi.toFixed(1)}% from the high`);
  add("stretch", "Not stretched: under 15% above the 50-day average", f.s50 == null ? null : pct(p, f.s50) < 15, f.s50 == null ? "Not enough history" : `${pct(p, f.s50).toFixed(1)}% from the 50-day average`);
  let up = 0, dn = 0; for (let k = Math.max(1, n - 20); k < n; k++) { if (S.c[k] >= S.c[k - 1]) up += S.v[k] || 0; else dn += S.v[k] || 0; }
  add("vol", "More volume on up days than down days (20 days)", up + dn ? up >= dn : null, up + dn ? `${Math.round((up / (up + dn)) * 100)}% of volume on up days` : "No volume data");
  const ret = []; for (let k = Math.max(1, n - 90); k < n; k++) ret.push(Math.log(S.c[k] / S.c[k - 1]));
  const m = avg(ret), vol = Math.sqrt(avg(ret.map((x) => (x - m) ** 2))) * Math.sqrt(252) * 100;
  add("calm", "Yearly swing under 45%", vol < 45, `Swings about ${Math.round(vol)}% a year`);
  return out;
}

function judge(an, ch) {
  const known = ch.filter((x) => x.pass != null), passed = known.filter((x) => x.pass).length;
  const row = an && an.rows.find((r) => r.h === 63), like = row && row.like, any = row && row.any;
  let history = "thin";
  if (like && like.n >= 8) {
    if (like.median <= 0 || like.win < 45 || like.win < any.win - 10) history = "against";
    else if (like.win >= 55 && like.median >= any.median && like.win >= any.win - 2) history = "supports";
    else history = "mixed";
  }
  const chartWeak = known.length >= 6 && passed / known.length < 0.5;
  const verdict = history === "against" || chartWeak ? "block" : history === "supports" && passed / Math.max(1, known.length) >= 0.6 ? "pass" : "caution";
  const h = history === "thin" ? "Too few similar days to judge" : `In ${like.n} similar periods it was higher 3 months later ${Math.round(like.win)}% of the time (any day: ${Math.round(any.win)}%), typical move ${like.median >= 0 ? "+" : ""}${like.median.toFixed(1)}%`;
  return { verdict, history, passed, total: known.length, win: like && like.n ? like.win : null, median: like && like.n ? like.median : null, n: like ? like.n : 0, summary: `${h}. Chart checks passed ${passed} of ${known.length}.` };
}

function analyse(S, bench, opts = {}) {
  if (!S || !S.c || S.c.length < MIN) return { ok: false, reason: `Needs at least ${MIN} days of prices; this stock has ${S && S.c ? S.c.length : 0}.` };
  const now = opts.now || S.t[S.t.length - 1], bm = benchMap(bench);
  const { F, wDone, mDone } = features(S), price = S.c[S.c.length - 1];
  const an = analogs(S, F, bm), ch = checks(S, F, bm);
  return {
    ok: true, price, from: iso(S.t[0]), to: iso(S.t[S.t.length - 1]), bars: S.c.length,
    verdict: judge(an, ch), checks: ch, analogs: an, replay: replay(S, F), season: seasonality(S, bm, now), dd: drawdowns(S),
    flips: { weekUp: flipPrice(wDone, price, "W", 1), weekDown: flipPrice(wDone, price, "W", -1), monthUp: flipPrice(mDone, price, "M", 1), monthDown: flipPrice(mDone, price, "M", -1) },
    line: { t: S.t, c: S.c, s200: F.map((f) => f.s200) },
  };
}

// Results seasons: the move from 10 to 60 days after each quarter end, the window in which companies must file.
// Exact filing dates are not stored, so the whole window is measured rather than guessing one results day.
const addDays = (d, k) => new Date(Date.parse(d + "T00:00:00Z") + k * 864e5).toISOString().slice(0, 10);
function resultsSeason(S, quarterEnds) {
  const days = S.t.map(iso), c = S.c, last = days[days.length - 1];
  const at = (d) => { let lo = 0, hi = days.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (days[m] <= d) { r = m; lo = m + 1; } else hi = m - 1; } return r; };
  const ends = [...new Set((quarterEnds || []).filter((q) => /^\d{4}-\d{2}-\d{2}$/.test(q)))].sort();
  const rows = [];
  for (const q of ends) {
    const end = addDays(q, 60);
    if (end > last) continue;                          // window not finished yet
    const a = at(addDays(q, 10)), b = at(end);
    if (a < 0 || b <= a) continue;                     // no price before the window
    rows.push({ q, from: days[a], to: days[b], r: pct(c[b], c[a]) });
  }
  const ord = [];                                       // every 36-trading-day window (about 50 calendar days), for comparison
  for (let i = 0; i + 36 < c.length; i++) ord.push(pct(c[i + 36], c[i]));
  const rs = rows.map((x) => x.r);
  return {
    rows, n: rows.length,
    up: rs.length ? (rs.filter((x) => x > 0).length / rs.length) * 100 : null,
    median: med(rs), worst: minOf(rs), best: maxOf(rs),
    ordinary: med(ord), vsOrdinary: rs.length && ord.length ? med(rs) - med(ord) : null,
  };
}

G.ProofCore = { analyse, features, trendDir, dirAt, judge, seasonality, drawdowns, replay, resultsSeason, benchMap };
})(typeof globalThis !== "undefined" ? globalThis : this);
