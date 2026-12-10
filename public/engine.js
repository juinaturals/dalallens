/* DalalLens analysis engine. Pure functions, no DOM, no network.
   Runs in the browser (window.Engine), the Cloudflare Worker and Node (scan script).
   Input: daily OHLCV {t (epoch s), o, h, l, c, v}. Weekly and monthly bars are built from it. */
(function (G) {
"use strict";
const E = {};
const mean = (a) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return a.length ? s / a.length : 0; };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const r2 = (x, d = 2) => (typeof x === "number" && isFinite(x) ? +x.toFixed(d) : null);
const maxA = (a, i, j) => { let m = -Infinity; for (let k = Math.max(0, Math.floor(i)); k <= Math.min(a.length - 1, j); k++) if (a[k] > m) m = a[k]; return m; };
const minA = (a, i, j) => { let m = Infinity; for (let k = Math.max(0, Math.floor(i)); k <= Math.min(a.length - 1, j); k++) if (a[k] < m) m = a[k]; return m; };
const argmax = (a, i, j) => { let m = -Infinity, r = i; for (let k = Math.max(0, i); k <= Math.min(a.length - 1, j); k++) if (a[k] > m) { m = a[k]; r = k; } return r; };
const argmin = (a, i, j) => { let m = Infinity, r = i; for (let k = Math.max(0, i); k <= Math.min(a.length - 1, j); k++) if (a[k] < m) { m = a[k]; r = k; } return r; };
const f0 = (x, d = 0) => (x == null || !isFinite(x) ? "–" : Number(x).toLocaleString("en-IN", { maximumFractionDigits: d }));

// ---------------------------------------------------------------- indicators
function sma(a, n) { const o = new Array(a.length).fill(null); let s = 0; for (let i = 0; i < a.length; i++) { s += a[i]; if (i >= n) s -= a[i - n]; if (i >= n - 1) o[i] = s / n; } return o; }
function ema(a, n) { const k = 2 / (n + 1), o = []; let e = a[0]; for (let i = 0; i < a.length; i++) { e = i ? e + k * (a[i] - e) : a[0]; o.push(e); } return o; }
function rsiS(c, n = 14) {
  const o = new Array(c.length).fill(null); if (c.length <= n) return o;
  let g = 0, l = 0;
  for (let i = 1; i <= n; i++) { const d = c[i] - c[i - 1]; if (d > 0) g += d; else l -= d; }
  g /= n; l /= n; o[n] = l ? 100 - 100 / (1 + g / l) : 100;
  for (let i = n + 1; i < c.length; i++) { const d = c[i] - c[i - 1]; g = (g * (n - 1) + (d > 0 ? d : 0)) / n; l = (l * (n - 1) + (d < 0 ? -d : 0)) / n; o[i] = l ? 100 - 100 / (1 + g / l) : 100; }
  return o;
}
function macdS(c) { const a = ema(c, 12), b = ema(c, 26), m = a.map((v, i) => v - b[i]), s = ema(m, 9); return { m, s, h: m.map((v, i) => v - s[i]) }; }
function atrS(h, l, c, n = 14) {
  const o = new Array(c.length).fill(null); if (c.length <= n) return o;
  const tr = (i) => (i ? Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1])) : h[i] - l[i]);
  let s = 0; for (let i = 1; i <= n; i++) s += tr(i);
  let a = s / n; o[n] = a;
  for (let i = n + 1; i < c.length; i++) { a = (a * (n - 1) + tr(i)) / n; o[i] = a; }
  return o;
}
function adxS(h, l, c, n = 14) {
  const N = c.length, adx = new Array(N).fill(null), pdi = adx.slice(), mdi = adx.slice();
  if (N < 2 * n + 1) return { adx, pdi, mdi };
  const dm = (i) => { const up = h[i] - h[i - 1], dn = l[i - 1] - l[i]; return [up > dn && up > 0 ? up : 0, dn > up && dn > 0 ? dn : 0]; };
  const tr = (i) => Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1]));
  let sT = 0, sP = 0, sM = 0; const dx = [];
  for (let i = 1; i <= n; i++) { const [p, m] = dm(i); sT += tr(i); sP += p; sM += m; }
  const push = (i) => { const P = sT ? 100 * sP / sT : 0, M = sT ? 100 * sM / sT : 0; pdi[i] = P; mdi[i] = M; dx[i] = P + M ? 100 * Math.abs(P - M) / (P + M) : 0; };
  push(n);
  for (let i = n + 1; i < N; i++) { const [p, m] = dm(i); sT = sT - sT / n + tr(i); sP = sP - sP / n + p; sM = sM - sM / n + m; push(i); }
  let a = 0; for (let i = n; i < 2 * n; i++) a += dx[i]; a /= n; adx[2 * n - 1] = a;
  for (let i = 2 * n; i < N; i++) { a = (a * (n - 1) + dx[i]) / n; adx[i] = a; }
  return { adx, pdi, mdi };
}
function bbS(c, n = 20, k = 2) {
  const mid = sma(c, n), up = [], lo = [], pb = [], bw = [];
  for (let i = 0; i < c.length; i++) {
    if (mid[i] == null) { up.push(null); lo.push(null); pb.push(null); bw.push(null); continue; }
    let s = 0; for (let j = i - n + 1; j <= i; j++) s += (c[j] - mid[i]) ** 2;
    const sd = Math.sqrt(s / n), u = mid[i] + k * sd, l = mid[i] - k * sd;
    up.push(u); lo.push(l); pb.push(u > l ? (c[i] - l) / (u - l) : 0.5); bw.push(mid[i] ? (u - l) / mid[i] : null);
  }
  return { mid, up, lo, pb, bw };
}
function obvS(c, v) { const o = [0]; for (let i = 1; i < c.length; i++) o.push(o[i - 1] + (c[i] > c[i - 1] ? v[i] : c[i] < c[i - 1] ? -v[i] : 0)); return o; }

// ---------------------------------------------------------------- bars
function clean(b) {
  const o = [], h = [], l = [], c = [], v = [], t = [];
  for (let i = 0; i < b.c.length; i++) {
    const C = b.c[i]; if (typeof C !== "number" || !isFinite(C) || C <= 0) continue;
    let O = b.o && b.o[i], H = b.h && b.h[i], L = b.l && b.l[i];
    if (!(O > 0)) O = C; if (!(H > 0)) H = C; if (!(L > 0)) L = C;
    H = Math.max(H, O, C); L = Math.min(L, O, C);
    o.push(O); h.push(H); l.push(L); c.push(C); v.push(b.v && b.v[i] > 0 ? b.v[i] : 0); t.push(b.t[i]);
  }
  return { t, o, h, l, c, v };
}
const shifted = (ts) => new Date((ts + 19800) * 1000);
function weekKey(ts) { const d = shifted(ts), dow = (d.getUTCDay() + 6) % 7; return Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - dow) / 864e5); }
function monthKey(ts) { const d = shifted(ts); return d.getUTCFullYear() * 12 + d.getUTCMonth(); }
function resample(b, mode) {
  const key = mode === "W" ? weekKey : monthKey, out = { t: [], o: [], h: [], l: [], c: [], v: [], k: [] };
  for (let i = 0; i < b.c.length; i++) {
    const k = key(b.t[i]), j = out.k.length - 1;
    if (j < 0 || out.k[j] !== k) { out.k.push(k); out.t.push(b.t[i]); out.o.push(b.o[i]); out.h.push(b.h[i]); out.l.push(b.l[i]); out.c.push(b.c[i]); out.v.push(b.v[i]); }
    else { out.h[j] = Math.max(out.h[j], b.h[i]); out.l[j] = Math.min(out.l[j], b.l[i]); out.c[j] = b.c[i]; out.v[j] += b.v[i]; }
  }
  return out;
}
function isPartial(mode, tLast, now) {
  if (mode === "D") return false;
  if (mode === "M") return monthKey(now) === monthKey(tLast);
  if (weekKey(now) !== weekKey(tLast)) return false;
  const d = shifted(now), dow = d.getUTCDay();
  if (dow === 0 || dow === 6) return false;
  if (dow === 5 && d.getUTCHours() >= 16) return false;
  return true;
}
function swings(h, l, k) {
  const hi = [], lo = [];
  for (let i = k; i < h.length - k; i++) {
    let H = true, L = true;
    for (let j = 1; j <= k; j++) { if (h[i] <= h[i - j] || h[i] < h[i + j]) H = false; if (l[i] >= l[i - j] || l[i] > l[i + j]) L = false; }
    if (H) hi.push({ i, p: h[i] }); if (L) lo.push({ i, p: l[i] });
  }
  return { hi, lo };
}
function levelsOf(sw, price, atr, n) {
  const tol = Math.max(atr * 0.9, price * 0.008), pts = [...sw.hi, ...sw.lo].map((x) => ({ p: x.p, i: x.i })).sort((a, b) => a.p - b.p), cl = [];
  for (const q of pts) { const c = cl[cl.length - 1]; if (c && q.p - c.max <= tol) { c.ps.push(q.p); c.max = q.p; c.last = Math.max(c.last, q.i); } else cl.push({ ps: [q.p], max: q.p, last: q.i }); }
  const L = cl.map((c) => ({ p: mean(c.ps), n: c.ps.length, age: n - 1 - c.last }));
  return { res: L.filter((x) => x.p > price * 1.003).sort((a, b) => a.p - b.p).slice(0, 3), sup: L.filter((x) => x.p < price * 0.997).sort((a, b) => b.p - a.p).slice(0, 3) };
}

// ---------------------------------------------------------------- candlestick patterns
function candlePats(b, atr, end) {
  const { o, h, l, c } = b, out = [];
  const body = (i) => Math.abs(c[i] - o[i]), rng = (i) => h[i] - l[i], uw = (i) => h[i] - Math.max(o[i], c[i]), lw = (i) => Math.min(o[i], c[i]) - l[i], gr = (i) => c[i] > o[i], rd = (i) => c[i] < o[i];
  for (let ago = 0; ago <= 2; ago++) {
    const i = end - ago; if (i < 12) continue;
    const A = atr[i] || mean(c.slice(i - 10, i)) * 0.02, R = rng(i) || 1e-9, B = body(i);
    const dn = c[i - 6] - c[i - 1] >= 1.2 * A, upc = c[i - 1] - c[i - 6] >= 1.2 * A;
    const atLow = l[i] <= minA(l, i - 10, i - 1) * 1.003, atHigh = h[i] >= maxA(h, i - 10, i - 1) * 0.997;
    const P = (name, dir, str, note) => { if (!out.some((x) => x.name === name)) out.push({ name, dir, str, ago, i, ext: dir > 0 ? atLow : dir < 0 ? atHigh : false, note }); };
    if (R >= 0.5 * A) {
      if (B <= 0.35 * R && lw(i) >= 2 * B && lw(i) >= 0.55 * R && uw(i) <= 0.2 * R) { if (dn) P("Hammer", 1, 2, "Sellers pushed price down but buyers took it back up: a rejection of lower prices."); else if (upc) P("Hanging man", -1, 1, "Long lower shadow after a rise: first sign buyers may be tiring."); }
      if (B <= 0.35 * R && uw(i) >= 2 * B && uw(i) >= 0.55 * R && lw(i) <= 0.2 * R) { if (upc) P("Shooting star", -1, 2, "Buyers pushed price up but sellers took it back down: a rejection of higher prices."); else if (dn) P("Inverted hammer", 1, 1, "Buyers tested higher prices after a fall; needs a green close next to confirm."); }
      if (B <= 0.1 * R) {
        if (lw(i) >= 0.6 * R && uw(i) <= 0.1 * R && dn) P("Dragonfly doji", 1, 1, "Opened and closed at the top after a deep dip: selling exhausted.");
        else if (uw(i) >= 0.6 * R && lw(i) <= 0.1 * R && upc) P("Gravestone doji", -1, 1, "Opened and closed at the bottom after a spike: buying exhausted.");
        else if (ago === 0) P("Doji", 0, 1, "Indecision: buyers and sellers are balanced.");
      }
      if (B >= 1.8 * A && uw(i) <= 0.1 * R && lw(i) <= 0.1 * R) P(gr(i) ? "Bullish marubozu" : "Bearish marubozu", gr(i) ? 1 : -1, 1, gr(i) ? "A full-body green candle: buyers controlled the whole period." : "A full-body red candle: sellers controlled the whole period.");
    }
    const pB = body(i - 1);
    if (rd(i - 1) && gr(i) && c[i] >= o[i - 1] && o[i] <= c[i - 1] && B > pB * 1.02 && dn && pB > 0.3 * A) P("Bullish engulfing", 1, 2, "A green candle fully covers the previous red one: buyers have taken control.");
    if (gr(i - 1) && rd(i) && c[i] <= o[i - 1] && o[i] >= c[i - 1] && B > pB * 1.02 && upc && pB > 0.3 * A) P("Bearish engulfing", -1, 2, "A red candle fully covers the previous green one: sellers have taken control.");
    if (rd(i - 1) && pB >= 0.8 * A && gr(i) && o[i] <= c[i - 1] && c[i] > (o[i - 1] + c[i - 1]) / 2 && c[i] < o[i - 1] && dn) P("Piercing line", 1, 2, "Green candle closes above the middle of the prior red one.");
    if (gr(i - 1) && pB >= 0.8 * A && rd(i) && o[i] >= c[i - 1] && c[i] < (o[i - 1] + c[i - 1]) / 2 && c[i] > o[i - 1] && upc) P("Dark cloud cover", -1, 2, "Red candle closes below the middle of the prior green one.");
    if (pB >= A && B <= 0.5 * pB && Math.max(o[i], c[i]) <= Math.max(o[i - 1], c[i - 1]) && Math.min(o[i], c[i]) >= Math.min(o[i - 1], c[i - 1])) {
      if (rd(i - 1) && dn) P("Bullish harami", 1, 1, "Small candle inside a big red one: the fall is losing steam.");
      if (gr(i - 1) && upc) P("Bearish harami", -1, 1, "Small candle inside a big green one: the rise is losing steam.");
    }
    if (rd(i - 1) && gr(i) && Math.abs(l[i] - l[i - 1]) <= 0.1 * A && dn) P("Tweezer bottom", 1, 1, "Two candles with matching lows: support held twice.");
    if (gr(i - 1) && rd(i) && Math.abs(h[i] - h[i - 1]) <= 0.1 * A && upc) P("Tweezer top", -1, 1, "Two candles with matching highs: resistance held twice.");
    if (i >= 8) {
      const q = i - 2, s = i - 1, bq = body(q), dnq = c[i - 7] - c[i - 2] >= 1.2 * A, upq = c[i - 2] - c[i - 7] >= 1.2 * A;
      if (rd(q) && bq >= 0.8 * A && body(s) <= 0.4 * bq && Math.max(o[s], c[s]) <= c[q] * 1.002 && gr(i) && c[i] > (o[q] + c[q]) / 2 && dnq) P("Morning star", 1, 3, "Big red candle, a small pause, then a big green one: a classic bottom.");
      if (gr(q) && bq >= 0.8 * A && body(s) <= 0.4 * bq && Math.min(o[s], c[s]) >= c[q] * 0.998 && rd(i) && c[i] < (o[q] + c[q]) / 2 && upq) P("Evening star", -1, 3, "Big green candle, a small pause, then a big red one: a classic top.");
      if (gr(q) && gr(s) && gr(i) && c[s] > c[q] && c[i] > c[s] && o[s] > o[q] && o[s] < c[q] && o[i] > o[s] && o[i] < c[s] && bq >= 0.6 * A && body(s) >= 0.6 * A && B >= 0.6 * A && uw(i) <= 0.3 * B) P("Three white soldiers", 1, 3, "Three strong green candles in a row, each closing higher.");
      if (rd(q) && rd(s) && rd(i) && c[s] < c[q] && c[i] < c[s] && o[s] < o[q] && o[s] > c[q] && o[i] < o[s] && o[i] > c[s] && bq >= 0.6 * A && body(s) >= 0.6 * A && B >= 0.6 * A && lw(i) <= 0.3 * B) P("Three black crows", -1, 3, "Three strong red candles in a row, each closing lower.");
    }
  }
  return out;
}

// ---------------------------------------------------------------- chart patterns
const PAR = {
  D: { look: 160, minSep: 8, tol: 0.035, minMove: 0.06, recent: 15, flat: 0.02, triMin: 15, base: 30, baseTight: 0.14, pole: 0.15, flagMax: 15, flagMin: 4, k: 3 },
  W: { look: 110, minSep: 5, tol: 0.05, minMove: 0.10, recent: 8, flat: 0.03, triMin: 10, base: 20, baseTight: 0.20, pole: 0.25, flagMax: 10, flagMin: 3, k: 3 },
  M: { look: 60, minSep: 4, tol: 0.07, minMove: 0.15, recent: 4, flat: 0.05, triMin: 6, base: 12, baseTight: 0.28, pole: 0.40, flagMax: 6, flagMin: 2, k: 2 },
};
function chartPats(b, sw, atr, mode) {
  const { h, l, c, v } = b, n = c.length, P = PAR[mode], price = c[n - 1], A = atr[n - 1] || price * 0.02, out = [];
  const lo = sw.lo.filter((x) => x.i >= n - P.look), hi = sw.hi.filter((x) => x.i >= n - P.look);
  const vAvg = mean(v.slice(-50)) || 1;
  for (const dir of [1, -1]) {
    const X = dir > 0 ? lo : hi;
    // double bottom / top
    if (X.length >= 2) {
      const a = X[X.length - 2], z = X[X.length - 1], sep = z.i - a.i;
      if (sep >= P.minSep && Math.abs(z.p / a.p - 1) <= P.tol) {
        const neck = dir > 0 ? maxA(h, a.i, z.i) : minA(l, a.i, z.i), base = (a.p + z.p) / 2, depth = Math.abs(neck / base - 1);
        const pre = dir > 0 ? maxA(h, a.i - P.look / 3, a.i) / a.p - 1 : 1 - minA(l, a.i - P.look / 3, a.i) / a.p;
        if (depth >= P.minMove && pre >= P.minMove * 0.8) {
          let j = -1; for (let k = z.i + 1; k < n; k++) if (dir > 0 ? c[k] > neck * 1.002 : c[k] < neck * 0.998) { j = k; break; }
          const broke = dir > 0 ? price < Math.min(a.p, z.p) * 0.99 : price > Math.max(a.p, z.p) * 1.01;
          if (!broke && (j < 0 || n - 1 - j <= P.recent * 2)) out.push({ name: dir > 0 ? "Double bottom" : "Double top", dir, status: j >= 0 ? "confirmed" : "forming", ago: j >= 0 ? n - 1 - j : null, level: neck, target: neck + dir * Math.abs(neck - base), stop: dir > 0 ? Math.min(a.p, z.p) * 0.985 : Math.max(a.p, z.p) * 1.015, progress: clamp(Math.abs((price - base) / (neck - base)), 0, 2), note: dir > 0 ? "Price fell to the same low twice and bounced: sellers failed to push lower. Confirmed on a close above the neckline." : "Price rose to the same high twice and fell back: buyers failed to push higher. Confirmed on a close below the neckline." });
        }
      }
    }
    // head and shoulders / inverse
    if (X.length >= 3) {
      const p1 = X[X.length - 3], p2 = X[X.length - 2], p3 = X[X.length - 1];
      const head = dir > 0 ? p2.p < p1.p && p2.p < p3.p : p2.p > p1.p && p2.p > p3.p;
      if (head && Math.abs(p3.p / p1.p - 1) <= P.tol * 1.6 && Math.abs((p1.p + p3.p) / 2 / p2.p - 1) >= P.minMove * 0.5 && p2.i - p1.i >= P.minSep && p3.i - p2.i >= P.minSep) {
        const n1 = dir > 0 ? argmax(h, p1.i, p2.i) : argmin(l, p1.i, p2.i), n2 = dir > 0 ? argmax(h, p2.i, p3.i) : argmin(l, p2.i, p3.i);
        const y1 = dir > 0 ? h[n1] : l[n1], y2 = dir > 0 ? h[n2] : l[n2];
        if (Math.abs(y2 / y1 - 1) <= 0.08 && n2 > n1) {
          const slope = (y2 - y1) / (n2 - n1), neckAt = (k) => y2 + slope * (k - n2);
          let j = -1; for (let k = p3.i + 1; k < n; k++) if (dir > 0 ? c[k] > neckAt(k) * 1.002 : c[k] < neckAt(k) * 0.998) { j = k; break; }
          const failed = dir > 0 ? price < p3.p * 0.99 : price > p3.p * 1.01, avgNeck = (y1 + y2) / 2;
          if (!failed && (j < 0 || n - 1 - j <= P.recent * 2)) out.push({ name: dir > 0 ? "Inverse head & shoulders" : "Head & shoulders", dir, status: j >= 0 ? "confirmed" : "forming", ago: j >= 0 ? n - 1 - j : null, level: neckAt(n - 1), target: avgNeck + dir * Math.abs(avgNeck - p2.p), stop: dir > 0 ? p3.p * 0.985 : p3.p * 1.015, progress: null, note: dir > 0 ? "Three lows with the middle one deepest: a major bottoming pattern. Confirmed on a close above the neckline." : "Three highs with the middle one highest: a major topping pattern. Confirmed on a close below the neckline." });
        }
      }
    }
  }
  // triangles and wedges
  {
    const H = hi.slice(-4), L = lo.slice(-4);
    if (H.length >= 2 && L.length >= 2) {
      const h0 = H[0], h1 = H[H.length - 1], l0 = L[0], l1 = L[L.length - 1];
      if (h1.i - h0.i >= P.triMin && l1.i - l0.i >= P.triMin && Math.max(h1.i, l1.i) >= n - 1 - P.triMin) {
        const hs = (h1.p - h0.p) / (h1.i - h0.i), ls = (l1.p - l0.p) / (l1.i - l0.i);
        const Hnow = h1.p + hs * (n - 1 - h1.i), Lnow = l1.p + ls * (n - 1 - l1.i), w0 = h0.p - (l0.p + ls * (h0.i - l0.i)), wN = Hnow - Lnow;
        const dh = h1.p / h0.p - 1, dl = l1.p / l0.p - 1, F = P.flat;
        if (w0 > 0 && wN > 0 && wN < 0.75 * w0) {
          let name = null, dir = 0;
          if (Math.abs(dh) <= F && dl >= 2 * F) { name = "Ascending triangle"; dir = 1; }
          else if (Math.abs(dl) <= F && dh <= -2 * F) { name = "Descending triangle"; dir = -1; }
          else if (dh < -F && dl > F) { name = "Symmetrical triangle"; dir = 0; }
          else if (dh < -F && dl < -F && Math.abs(dh) > Math.abs(dl) * 1.2) { name = "Falling wedge"; dir = 1; }
          else if (dh > F && dl > F && Math.abs(dl) > Math.abs(dh) * 1.2) { name = "Rising wedge"; dir = -1; }
          if (name) {
            const brk = price > Hnow * 1.002 ? 1 : price < Lnow * 0.998 ? -1 : 0, hgt = w0;
            out.push({ name, dir: brk ? brk : dir, bias: dir, status: brk ? "confirmed" : "forming", ago: null, level: brk ? (brk > 0 ? Hnow : Lnow) : (dir < 0 ? Lnow : Hnow), level2: dir === 0 ? Lnow : null, target: brk ? (brk > 0 ? Hnow + hgt : Lnow - hgt) : null, stop: brk > 0 ? Lnow : brk < 0 ? Hnow : null, progress: null, note: "Price is squeezing between two converging trendlines; the break of either line decides direction." });
          }
        }
      }
    }
  }
  // flat base / range breakout
  {
    const w = P.base, i1 = n - 4;
    if (i1 - w > 5) {
      const hiW = maxA(h, i1 - w + 1, i1), loW = minA(l, i1 - w + 1, i1), tight = (hiW - loW) / hiW <= P.baseTight, surge = mean(v.slice(-3)) / vAvg;
      if (tight) {
        const up = c.slice(-3).some((x) => x > hiW * 1.003) && price > hiW, dn = c.slice(-3).some((x) => x < loW * 0.997) && price < loW;
        if (up) out.push({ name: "Base breakout", dir: 1, status: "confirmed", ago: 0, level: hiW, target: hiW + (hiW - loW), stop: loW * 0.99, surge, progress: null, note: `Price escaped a ${w}-bar sideways range${surge >= 1.3 ? " on strong volume" : " (volume not strong)"}.` });
        else if (dn) out.push({ name: "Base breakdown", dir: -1, status: "confirmed", ago: 0, level: loW, target: loW - (hiW - loW), stop: hiW * 1.01, surge, progress: null, note: `Price fell out of a ${w}-bar sideways range.` });
        else if (price >= loW + 0.6 * (hiW - loW) && price <= hiW) out.push({ name: "Tight base (coiling)", dir: 0, status: "forming", ago: null, level: hiW, level2: loW, target: hiW + (hiW - loW), stop: loW * 0.99, progress: null, note: "Price is coiling just under the top of a quiet range; a close above it would be a breakout." });
      }
    }
  }
  // flags
  for (const dir of [1, -1]) {
    for (let f = P.flagMin; f <= P.flagMax; f++) {
      const s = n - f; if (s - 20 < 0) break;
      const fH = maxA(h, s, n - 1), fL = minA(l, s, n - 1);
      if (dir > 0) {
        const pL = minA(l, s - P.flagMax - 5, s), top = maxA(h, s - 3, s + 1), gain = top / pL - 1;
        if (gain >= P.pole && (top - fL) / (top - pL) <= 0.5 && (fH - fL) / fH <= gain * 0.6 && price >= fL) {
          const brk = c.slice(-2).some((x) => x > fH * 0.999) && price >= fH * 0.998;
          out.push({ name: "Bull flag", dir: 1, status: brk ? "confirmed" : "forming", ago: brk ? 0 : null, level: fH, target: fH + (top - pL), stop: fL * 0.99, progress: null, note: `A ${(gain * 100).toFixed(0)}% rally, then a shallow pause: strong stocks often resume after this.` }); break;
        }
      } else {
        const pH = maxA(h, s - P.flagMax - 5, s), bot = minA(l, s - 3, s + 1), drop = 1 - bot / pH;
        if (drop >= P.pole && (fH - bot) / (pH - bot) <= 0.5 && (fH - fL) / fH <= drop * 0.6 && price <= fH) {
          const brk = c.slice(-2).some((x) => x < fL * 1.001) && price <= fL * 1.002;
          out.push({ name: "Bear flag", dir: -1, status: brk ? "confirmed" : "forming", ago: brk ? 0 : null, level: fL, target: fL - (pH - bot), stop: fH * 1.01, progress: null, note: `A ${(drop * 100).toFixed(0)}% fall, then a weak bounce: weak stocks often resume falling after this.` }); break;
        }
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------- divergence
function divergences(b, sw, rsi, macd, mode) {
  const n = b.c.length, P = PAR[mode], recent = { D: 30, W: 20, M: 10 }[mode], out = [];
  for (const dir of [1, -1]) {
    const X = dir > 0 ? sw.lo : sw.hi; if (X.length < 2) continue;
    const a = X[X.length - 2], z = X[X.length - 1];
    if (z.i - a.i < 5 || z.i < n - 1 - recent) continue;
    const priceDiv = dir > 0 ? z.p < a.p * 0.998 : z.p > a.p * 1.002;
    if (!priceDiv) continue;
    const stillValid = dir > 0 ? b.c[n - 1] > z.p * 0.97 : b.c[n - 1] < z.p * 1.03;
    if (!stillValid) continue;
    const ra = rsi[a.i], rz = rsi[z.i];
    if (ra != null && rz != null && (dir > 0 ? rz > ra + 2 && ra < 48 : rz < ra - 2 && ra > 52)) out.push({ name: dir > 0 ? "Bullish RSI divergence" : "Bearish RSI divergence", dir, kind: "rsi", a: { i: a.i, p: a.p, v: ra }, z: { i: z.i, p: z.p, v: rz }, ago: n - 1 - z.i, note: dir > 0 ? `Price made a lower low (${f0(a.p, 1)} to ${f0(z.p, 1)}) but RSI made a higher low (${f0(ra)} to ${f0(rz)}): selling pressure is fading.` : `Price made a higher high (${f0(a.p, 1)} to ${f0(z.p, 1)}) but RSI made a lower high (${f0(ra)} to ${f0(rz)}): buying pressure is fading.` });
    if (dir > 0 ? macd.m[z.i] > macd.m[a.i] : macd.m[z.i] < macd.m[a.i]) out.push({ name: dir > 0 ? "Bullish MACD divergence" : "Bearish MACD divergence", dir, kind: "macd", a: { i: a.i, p: a.p }, z: { i: z.i, p: z.p }, ago: n - 1 - z.i, note: dir > 0 ? "MACD made a higher low while price made a lower low: downside momentum is weakening." : "MACD made a lower high while price made a higher high: upside momentum is weakening." });
  }
  return out;
}

// ---------------------------------------------------------------- one timeframe
const MAS = { D: [20, 50, 200], W: [10, 30, 40], M: [6, 12, 24] };
const MIN_BARS = { D: 60, W: 30, M: 14 };
const WIN = { D: 250, W: 52, M: 60 };
function trendOf(c, ma) {
  const i = c.length - 1, p = c[i], f = ma[0][i], m = ma[1][i], s0 = ma[2][i];
  if (f == null || m == null) return { dir: 0, label: "Not enough history" };
  const S = s0 == null ? m : s0;
  if (p > f && f > m && m > S) return { dir: 2, label: "Strong uptrend" };
  if (p > m && m > S) return { dir: 1, label: "Uptrend" };
  if (p > S && m > S) return { dir: 1, label: "Pullback in uptrend" };
  if (p < f && f < m && m < S) return { dir: -2, label: "Strong downtrend" };
  if (p < m && m < S) return { dir: -1, label: "Downtrend" };
  if (p < S && m > S) return { dir: -1, label: "Broke below long-term average" };
  if (p > m && m < S) return { dir: 0, label: "Recovery attempt" };
  return { dir: 0, label: "Sideways" };
}
function tfAn(raw, mode, now) {
  const n = raw.c.length; if (n < MIN_BARS[mode]) return { mode, insufficient: true, n };
  const b = raw, { o, h, l, c, v } = b, P = PAR[mode], partial = isPartial(mode, b.t[n - 1], now), endC = partial ? n - 2 : n - 1;
  const atr = atrS(h, l, c), rsi = rsiS(c), mac = macdS(c), adx = adxS(h, l, c), bb = bbS(c), obv = obvS(c, v);
  const periods = MAS[mode], ma = periods.map((p) => sma(c, p)), price = c[n - 1], A = atr[n - 1] || price * 0.02;
  const trend = trendOf(c, ma), sw = swings(h, l, P.k), lev = levelsOf(sw, price, A, n);
  const win = Math.min(n, WIN[mode]), hi = maxA(h, n - win, n - 1), lo = minA(l, n - win, n - 1);
  const candles = candlePats(b, atr, endC), chart = chartPats(b, sw, atr, mode), div = divergences(b, sw, rsi, mac, mode);
  const vw = { D: 10, W: 8, M: 6 }[mode]; let up = 0, dn = 0; for (let i = n - vw; i < n; i++) { if (i < 1) continue; if (c[i] >= c[i - 1]) up += v[i]; else dn += v[i]; }
  const obvNow = obv[n - 1], obvOld = obv[Math.max(0, n - 1 - 20)], vol = { ud: dn ? up / dn : up ? 3 : 1, obv: obvNow > obvOld * 1.0 + Math.abs(obvOld) * 0.02 ? "rising" : obvNow < obvOld - Math.abs(obvOld) * 0.02 ? "falling" : "flat", surge: mean(v.slice(-3)) / (mean(v.slice(-50)) || 1), has: v.some((x) => x > 0) };
  const dd = (k) => { const L = { D: 120, W: 52, M: 36 }[mode], pk = maxA(c, n - L, n - 1), tr = minA(c, n - L, n - 1); return k > 0 ? 1 - price / pk : price / tr - 1; };
  const t = { mode, n, partial, endC, price, atr: A, atrPct: A / price * 100, ma: periods.map((p, k) => ({ n: p, v: ma[k][n - 1] })), trend, rsi: rsi[n - 1], rsiArr: rsi, macd: { h: mac.h[n - 1], hPrev: mac.h[n - 2], m: mac.m[n - 1], s: mac.s[n - 1] }, adx: adx.adx[n - 1], pdi: adx.pdi[n - 1], mdi: adx.mdi[n - 1], bb: { pb: bb.pb[n - 1], bw: bb.bw[n - 1], squeeze: bb.bw[n - 1] != null && bb.bw[n - 1] <= Math.min(...bb.bw.slice(-120).filter((x) => x != null)) * 1.15 }, hi, lo, fromHi: (price / hi - 1) * 100, fromLo: (price / lo - 1) * 100, drawdown: dd(1) * 100, runup: dd(-1) * 100, sw, lev, candles, chart, div, vol };
  t.ser = { adx, mac, bb, atr, ma, rsi }; t.b = b;
  t.bull = revScore(t, 1); t.bear = revScore(t, -1);
  return t;
}

// ---------------------------------------------------------------- reversal scoring (per timeframe, dir=+1 bullish turn, -1 bearish turn)
function revScore(t, dir) {
  const { b, mode, n, price, atr: A } = t, { c, h, l } = b, P = PAR[mode], ev = [], ser = t.ser, rsi = ser.rsi, mac = ser.mac;
  const thr = dir > 0 ? { D: 0.10, W: 0.15, M: 0.20 }[mode] : { D: 0.15, W: 0.25, M: 0.40 }[mode];
  const moved = dir > 0 ? t.drawdown / 100 : t.runup / 100;
  const applicable = moved >= thr || (dir > 0 ? t.trend.dir <= -1 && moved >= thr * 0.5 : t.trend.dir >= 1 && moved >= thr * 0.5);
  const res = { dir, applicable, moved: moved * 100, score: 0, ev };
  if (!applicable) { res.note = dir > 0 ? "No meaningful prior fall on this timeframe, so a bullish turn does not apply." : "No big prior rise on this timeframe, so a bearish turn does not apply."; return res; }
  let s = 0; const add = (pts, key, text) => { s += pts; ev.push({ pts, key, text }); };
  const dvs = t.div.filter((x) => x.dir === dir);
  const rd = dvs.find((x) => x.kind === "rsi"), md = dvs.find((x) => x.kind === "macd");
  if (rd) add(20, "div", rd.note); if (md) add(rd ? 6 : 12, "div", md.note);
  let cp = 0; for (const x of t.candles.filter((x) => x.dir === dir)) { const pts = (x.str * 6 + (x.ext ? 4 : 0)) * (x.ago === 0 ? 1 : x.ago === 1 ? 0.8 : 0.6); if (pts > cp) { cp = pts; var best = x; } }
  if (cp) add(Math.min(22, Math.round(cp)), "candle", `${best.name}${best.ago ? ` (${best.ago} bar${best.ago > 1 ? "s" : ""} ago)` : " (latest bar)"}${best.ext ? ` at a ${dir > 0 ? "recent low" : "recent high"}` : ""}. ${best.note}`);
  for (const p of t.chart) {
    if (p.dir === dir && p.status === "confirmed" && (p.ago == null || p.ago <= P.recent)) add(22, "pattern", `${p.name} confirmed${p.ago != null ? ` ${p.ago} bar${p.ago === 1 ? "" : "s"} ago` : ""}. Level ${f0(p.level, 1)}${p.target ? `, measured target ${f0(p.target, 1)}` : ""}. ${p.note}`);
    else if (p.dir === dir && p.status === "forming" && (p.name !== "Double bottom" && p.name !== "Double top" || p.progress >= 0.25)) add(12, "pattern", `${p.name} forming. Trigger ${f0(p.level, 1)}${p.target ? `, target ${f0(p.target, 1)}` : ""}. ${p.note}`);
    else if (p.dir === 0 && p.status === "forming" && p.name === "Tight base (coiling)" && dir > 0) add(5, "pattern", `${p.name}: ${p.note}`);
  }
  const mh = mac.h, k0 = n - 1, crossIdx = (() => { for (let i = k0; i > k0 - 5; i--) if (dir > 0 ? mac.m[i] > mac.s[i] && mac.m[i - 1] <= mac.s[i - 1] : mac.m[i] < mac.s[i] && mac.m[i - 1] >= mac.s[i - 1]) return i; return -1; })();
  if (crossIdx >= 0) add(10, "mom", `MACD crossed ${dir > 0 ? "above" : "below"} its signal line ${k0 - crossIdx === 0 ? "on the latest bar" : (k0 - crossIdx) + " bar(s) ago"}: momentum has flipped.`);
  else if (dir * (mh[k0] - mh[k0 - 1]) > 0 && dir * (mh[k0 - 1] - mh[k0 - 2]) > 0 && dir * (mh[k0 - 2] - mh[k0 - 3]) > 0 && dir * mh[k0] < Math.abs(mh[k0 - 5]) * 0.9) add(8, "mom", `MACD histogram has improved for 3 bars in a row: ${dir > 0 ? "selling" : "buying"} momentum is easing.`);
  const rmin = Math.min(...rsi.slice(-12).filter((x) => x != null)), rmax = Math.max(...rsi.slice(-12).filter((x) => x != null)), rn = rsi[k0];
  if (dir > 0 && rmin <= 35 && rn >= rmin + 8 && rn >= 38) add(10, "rsi", `RSI is recovering from oversold (low ${f0(rmin)}, now ${f0(rn)}).`);
  else if (dir < 0 && rmax >= 65 && rn <= rmax - 8 && rn <= 62) add(10, "rsi", `RSI is rolling over from overbought (high ${f0(rmax)}, now ${f0(rn)}).`);
  else if (dir > 0 && rn >= 38 && rn <= 60 && rn > rsi[k0 - 4]) add(4, "rsi", `RSI is rising through the middle zone (${f0(rn)}).`);
  else if (dir < 0 && rn >= 40 && rn <= 62 && rn < rsi[k0 - 4]) add(4, "rsi", `RSI is falling through the middle zone (${f0(rn)}).`);
  const [fN, mN] = [t.ma[0], t.ma[1]], recentC = c.slice(-11, -1);
  if (dir > 0) {
    if (mN.v && price > mN.v && recentC.some((x) => x < mN.v)) add(14, "ma", `Price has climbed back above its ${mN.n}-${mode === "D" ? "day" : mode === "W" ? "week" : "month"} average (${f0(mN.v, 1)}).`);
    else if (fN.v && price > fN.v && c.slice(-7, -1).some((x) => x < fN.v)) add(10, "ma", `Price has reclaimed its ${fN.n}-${mode === "D" ? "day" : mode === "W" ? "week" : "month"} average (${f0(fN.v, 1)}).`);
  } else {
    if (mN.v && price < mN.v && recentC.some((x) => x > mN.v)) add(14, "ma", `Price has slipped below its ${mN.n}-${mode === "D" ? "day" : mode === "W" ? "week" : "month"} average (${f0(mN.v, 1)}).`);
    else if (fN.v && price < fN.v && c.slice(-7, -1).some((x) => x > fN.v)) add(10, "ma", `Price has lost its ${fN.n}-${mode === "D" ? "day" : mode === "W" ? "week" : "month"} average (${f0(fN.v, 1)}).`);
  }
  const X = dir > 0 ? t.sw.lo : t.sw.hi;
  if (X.length >= 2) { const a = X[X.length - 2], z = X[X.length - 1]; if (z.i >= n - 1 - P.look / 2 && (dir > 0 ? z.p > a.p * 1.003 : z.p < a.p * 0.997)) add(10, "struct", dir > 0 ? `Higher low formed (${f0(a.p, 1)} then ${f0(z.p, 1)}): sellers are losing ground.` : `Lower high formed (${f0(a.p, 1)} then ${f0(z.p, 1)}): buyers are losing ground.`); }
  if (t.vol.has) { if (dir > 0 ? t.vol.ud >= 1.3 : t.vol.ud <= 0.77) add(8, "vol", dir > 0 ? `Volume is heavier on up bars than down bars (ratio ${t.vol.ud.toFixed(1)}): accumulation.` : `Volume is heavier on down bars than up bars (ratio ${t.vol.ud.toFixed(1)}): distribution.`); else if (dir > 0 ? t.vol.obv === "rising" && c[k0] <= c[k0 - 10] * 1.02 : t.vol.obv === "falling" && c[k0] >= c[k0 - 10] * 0.98) add(6, "vol", dir > 0 ? "On-balance volume is rising while price is flat or lower: quiet buying." : "On-balance volume is falling while price is flat or higher: quiet selling."); }
  const lv = dir > 0 ? t.lev.sup[0] : t.lev.res[0];
  if (lv && Math.abs(price - lv.p) <= 1.3 * A) add(6, "level", `Price is sitting on ${dir > 0 ? "support" : "resistance"} near ${f0(lv.p, 1)} (tested ${lv.n} time${lv.n > 1 ? "s" : ""}).`);
  if (t.adx != null && t.adx > 25 && ser.adx.adx[k0] < ser.adx.adx[k0 - 3] && (dir > 0 ? t.mdi > t.pdi : t.pdi > t.mdi)) add(5, "adx", `The ${dir > 0 ? "downtrend" : "uptrend"} is losing strength (ADX ${f0(t.adx)} and falling).`);
  const bbl = ser.bb; if (dir > 0 && bbl.lo[k0] != null && c[k0] > bbl.lo[k0] && c.slice(-6, -1).some((x, i) => x < bbl.lo[k0 - 5 + i])) add(5, "bb", "Price closed back inside the lower Bollinger Band after piercing it.");
  if (dir < 0 && bbl.up[k0] != null && c[k0] < bbl.up[k0] && c.slice(-6, -1).some((x, i) => x > bbl.up[k0 - 5 + i])) add(5, "bb", "Price closed back inside the upper Bollinger Band after piercing it.");
  const fresh = dir > 0 ? c[k0] <= minA(c, k0 - 10, k0 - 1) : c[k0] >= maxA(c, k0 - 10, k0 - 1);
  if (fresh && !rd) { s -= 15; ev.push({ pts: -15, key: "neg", text: dir > 0 ? "Price is still making new lows with no divergence yet: the fall may not be over." : "Price is still making new highs with no divergence yet: the rise may not be over." }); }
  res.score = Math.round(clamp(s, 0, 100));
  res.level = res.score >= 65 ? "Strong" : res.score >= 45 ? "Developing" : res.score >= 25 ? "Early" : "None";
  return res;
}

// ---------------------------------------------------------------- multi-timeframe reversal
const TFN = { D: "Daily", W: "Weekly", M: "Monthly" };
function stubTF(mode) { const z = (dir) => ({ dir, applicable: false, moved: 0, score: 0, ev: [], level: "None", note: "Not enough history for this timeframe." }); return { mode, insufficient: true, trend: { dir: 0, label: "Not enough history" }, bull: z(1), bear: z(-1), lev: { sup: [], res: [] }, candles: [], chart: [], div: [], ma: [], vol: {}, b: { c: [] } }; }
function combine(tf, dir) {
  const key = dir > 0 ? "bull" : "bear", D = tf.D[key], W = tf.W[key], M = tf.M[key], mDir = tf.M.trend.dir;
  const mSupport = M.applicable ? M.score >= 25 : dir > 0 ? mDir >= 1 : mDir <= -1;
  let bonus = 0; if (D.score >= 45 && W.score >= 45) { bonus += 6; if (mSupport) bonus += 6; }
  const score = Math.round(clamp(0.35 * D.score + 0.40 * W.score + 0.25 * M.score + bonus, 0, 100));
  let grade = null, stage = "";
  if (W.score >= 55 && D.score >= 50 && mSupport) { grade = "A"; stage = "Confirmed: weekly and daily have both turned" + (M.applicable ? ", monthly is backing it" : ", and the monthly trend is on the same side"); }
  else if (W.score >= 40 && D.score >= 40) { grade = "B"; stage = "Developing: weekly and daily both show a turn; wait for the trigger price"; }
  else if (D.score >= 50 || W.score >= 45) { grade = "C"; stage = D.score >= 50 && W.score < 40 ? "Early: only the daily chart has turned; the weekly chart has not confirmed" : "Early: weekly shows a turn but the daily chart has not confirmed"; }
  return { score, grade, stage, d: D.score, w: W.score, m: M.score, mSupport };
}
function tradePlan(tf, dir) {
  const D = tf.D, W = tf.W, b = D.b, n = D.n, price = D.price, A = D.atr, out = { dir };
  const pats = D.chart.filter((p) => p.dir === dir && p.level);
  if (dir > 0) {
    const swl = D.sw.lo.filter((x) => x.i >= n - 40).map((x) => x.p), base = Math.min(minA(b.l, n - 10, n - 1), swl.length ? swl[swl.length - 1] : Infinity);
    let stop = Math.max(base - 0.5 * A, price - 3 * A); if (stop >= price * 0.995) stop = price - 1.5 * A;
    const pf = pats.find((p) => p.status === "forming"), r0 = D.lev.res.find((x) => x.p <= price * 1.12);
    let trig = pf ? pf.level : r0 ? r0.p : maxA(b.h, n - 10, n - 1); const triggered = price >= trig; if (triggered) trig = price;
    const risk = Math.max(trig - stop, price * 0.005), cand = [...D.lev.res, ...W.lev.res, ...tf.M.lev.res].map((x) => x.p).filter((p) => p > trig * 1.01).sort((a, c) => a - c);
    const t1 = cand.find((p) => p - trig >= 1.2 * risk) || trig + 2 * risk, mt = Math.max(0, ...pats.map((p) => p.target || 0)), t2 = Math.max(cand.find((p) => p > t1 * 1.03) || 0, mt > t1 * 1.02 ? mt : 0) || trig + 3.5 * risk;
    Object.assign(out, { trigger: trig, triggered, stop, t1, t2, risk, rr: (t1 - trig) / risk, riskPct: risk / trig * 100, pullback: D.ma[0].v && D.ma[0].v < price ? Math.max(D.ma[0].v, D.lev.sup[0] ? D.lev.sup[0].p : 0) : D.lev.sup[0] ? D.lev.sup[0].p : null });
    out.invalid = `A daily close below ${f0(stop, 1)} cancels the bullish setup.`;
  } else {
    const swh = D.sw.hi.filter((x) => x.i >= n - 40).map((x) => x.p), base = Math.max(maxA(b.h, n - 10, n - 1), swh.length ? swh[swh.length - 1] : -Infinity);
    let stop = Math.min(base + 0.5 * A, price + 3 * A); if (stop <= price * 1.005) stop = price + 1.5 * A;
    const pf = pats.find((p) => p.status === "forming"), s0 = D.lev.sup.find((x) => x.p >= price * 0.88);
    let trig = pf ? pf.level : s0 ? s0.p : minA(b.l, n - 10, n - 1); const triggered = price <= trig; if (triggered) trig = price;
    const risk = Math.max(stop - trig, price * 0.005), cand = [...D.lev.sup, ...W.lev.sup, ...tf.M.lev.sup].map((x) => x.p).filter((p) => p < trig * 0.99).sort((a, c) => c - a);
    const t1 = cand.find((p) => trig - p >= 1.2 * risk) || trig - 2 * risk, mt = Math.min(Infinity, ...pats.map((p) => p.target || Infinity));
    Object.assign(out, { trigger: trig, triggered, stop, t1, t2: Math.min(cand.find((p) => p < t1 * 0.97) || Infinity, mt < t1 * 0.98 ? mt : Infinity) === Infinity ? trig - 3.5 * risk : Math.min(cand.find((p) => p < t1 * 0.97) || Infinity, mt < t1 * 0.98 ? mt : Infinity), risk, rr: (trig - t1) / risk, riskPct: risk / trig * 100 });
    out.invalid = `A daily close above ${f0(stop, 1)} cancels the bearish setup.`;
  }
  return out;
}
function retOver(c, k) { return c.length > k ? (c[c.length - 1] / c[c.length - 1 - k] - 1) * 100 : null; }
function leaderOf(tf, bench) {
  const D = tf.D, W = tf.W, M = tf.M, price = D.price, why = [];
  if (M.insufficient || W.insufficient) return null;
  if (!(M.trend.dir >= 1 || (M.trend.dir === 0 && W.trend.dir === 2)) || W.trend.dir < 1 || D.trend.dir < 1) return null;
  if (D.bear.score >= 35 || W.bear.score >= 40) return null;
  const m50 = D.ma[1].v, m20 = D.ma[0].v, hiNear = D.fromHi >= -8;
  const pb = D.rsi >= 35 && D.rsi <= 58 && price <= m20 * 1.01 && m50 && price >= m50 * 0.97 && W.rsi >= 42;
  const bo = [...D.chart.filter((p) => p.dir > 0 && p.status === "confirmed" && p.ago != null && p.ago <= 5), ...W.chart.filter((p) => p.dir > 0 && p.status === "confirmed" && p.ago != null && p.ago <= 2)];
  const brk = bo.length && hiNear && D.rsi < 78 && (!D.vol.has || D.vol.surge >= 1.2 || bo.some((p) => p.name !== "Base breakout"));
  if (!pb && !brk) return null;
  let s = (M.trend.dir === 2 ? 25 : M.trend.dir === 1 ? 15 : 10) + (W.trend.dir === 2 ? 30 : 18) + (D.trend.dir === 2 ? 15 : 8);
  const r6 = retOver(D.b.c, 126), r12 = retOver(D.b.c, 252), rs = bench && r6 != null ? 0.6 * (r6 - (bench.ret6m || 0)) + 0.4 * ((r12 == null ? r6 : r12) - (bench.ret12m == null ? bench.ret6m || 0 : bench.ret12m)) : null;
  if (rs != null) s += clamp((rs + 10) / 50, 0, 1) * 20; else s += 8;
  why.push(`Monthly: ${M.trend.label.toLowerCase()}. Weekly: ${W.trend.label.toLowerCase()}. Daily: ${D.trend.label.toLowerCase()}.`);
  if (rs != null) why.push(`Beating the Nifty by about ${f0(rs, 0)} points over 6 to 12 months.`);
  let setup;
  if (brk) { setup = "Breakout"; s += 8 + (bo.some((p) => p.name !== "Base breakout") ? 4 : 0); why.push(`${bo[0].name} confirmed ${bo[0].ago === 0 ? "on the latest bar" : bo[0].ago + " bars ago"}${D.vol.has ? `, volume ${D.vol.surge.toFixed(1)}x normal` : ""}.`); }
  else { setup = "Pullback"; s += 10; why.push(`Healthy pullback: price is at its 20-day average with RSI ${f0(D.rsi)}, inside a weekly and monthly uptrend.`); }
  if (D.rsi > 70) s -= 10;
  return { score: Math.round(clamp(s, 0, 100)), setup, why, rs: rs == null ? null : r2(rs, 1) };
}
function macdState(t) { const h = t.macd.h, p = t.macd.hPrev; return h > 0 ? (h >= p ? "bullish and strengthening" : "bullish but fading") : (h >= p ? "bearish but improving" : "bearish and weakening"); }
function volAnn(c) { const r = []; for (let i = Math.max(1, c.length - 90); i < c.length; i++) r.push(Math.log(c[i] / c[i - 1])); const m = mean(r); return Math.sqrt(mean(r.map((x) => (x - m) ** 2))) * Math.sqrt(252) * 100; }
const lvl = (a) => a.map((x) => ({ p: r2(x.p, 2), n: x.n }));
function sumTF(t, series) {
  if (t.insufficient) return { insufficient: true, trend: t.trend, bull: t.bull, bear: t.bear, lev: { sup: [], res: [] }, candles: [], chart: [], div: [], ma: [], vol: {} };
  const o = {
    partial: t.partial, trend: t.trend, price: r2(t.price), rsi: r2(t.rsi, 1), macd: { h: r2(t.macd.h, 3), state: macdState(t) }, adx: r2(t.adx, 1), pdi: r2(t.pdi, 1), mdi: r2(t.mdi, 1), atrPct: r2(t.atrPct, 2),
    bb: { pb: r2(t.bb.pb, 2), squeeze: t.bb.squeeze }, ma: t.ma.map((m) => ({ n: m.n, v: r2(m.v, 2) })), hi: r2(t.hi), lo: r2(t.lo), fromHi: r2(t.fromHi, 1), fromLo: r2(t.fromLo, 1), drawdown: r2(t.drawdown, 1), runup: r2(t.runup, 1),
    lev: { sup: lvl(t.lev.sup), res: lvl(t.lev.res) },
    candles: t.candles.map((x) => ({ name: x.name, dir: x.dir, str: x.str, ago: x.ago, ext: x.ext, note: x.note })),
    chart: t.chart.map((x) => ({ name: x.name, dir: x.dir, status: x.status, ago: x.ago, level: r2(x.level), level2: r2(x.level2), target: r2(x.target), stop: r2(x.stop), progress: r2(x.progress, 2), note: x.note })),
    div: t.div.map((x) => ({ name: x.name, dir: x.dir, kind: x.kind, ago: x.ago, note: x.note })),
    vol: { ud: r2(t.vol.ud, 2), obv: t.vol.obv, surge: r2(t.vol.surge, 2), has: t.vol.has },
    bull: { score: t.bull.score, level: t.bull.level, applicable: t.bull.applicable, moved: r2(t.bull.moved, 1), ev: t.bull.ev, note: t.bull.note }, bear: { score: t.bear.score, level: t.bear.level, applicable: t.bear.applicable, moved: r2(t.bear.moved, 1), ev: t.bear.ev, note: t.bear.note },
  };
  if (series) { const K = { D: 130, W: 104, M: 72 }[t.mode], n = t.n, s = Math.max(0, n - K), ma = t.ser.ma; o.series = { t: t.b.t.slice(s), o: t.b.o.slice(s).map((x) => r2(x, 2)), h: t.b.h.slice(s).map((x) => r2(x, 2)), l: t.b.l.slice(s).map((x) => r2(x, 2)), c: t.b.c.slice(s).map((x) => r2(x, 2)), v: t.b.v.slice(s), ma: ma.map((a) => a.slice(s).map((x) => r2(x, 2))), rsi: t.ser.rsi.slice(s).map((x) => r2(x, 1)) }; }
  return o;
}
E.analyse = function (raw, opt) {
  opt = opt || {}; const now = opt.now || Math.floor(Date.now() / 1000), d = clean(raw);
  if (d.c.length < 130) return null;
  const tf = { D: tfAn(d, "D", now), W: tfAn(resample(d, "W"), "W", now), M: tfAn(resample(d, "M"), "M", now) };
  if (tf.D.insufficient || tf.W.insufficient) return null;
  if (tf.M.insufficient) tf.M = stubTF("M");
  const D = tf.D, W = tf.W, M = tf.M, price = D.price;
  const rev = { bull: combine(tf, 1), bear: combine(tf, -1) }, plan = { bull: tradePlan(tf, 1), bear: tradePlan(tf, -1) };
  const leader = leaderOf(tf, opt.bench || null);
  const wl = W.sw.lo.filter((x) => x.i >= W.n - 30).map((x) => x.p), wStop = Math.max(wl.length ? wl[wl.length - 1] * 0.985 : 0, price - 3.2 * (W.atr || D.atr * 2.2));
  const t50 = D.ma[1].v, turnover = mean(d.c.slice(-50).map((x, i) => x * d.v[d.c.length - 50 + i]));
  const a = {
    asOf: d.t[d.t.length - 1], price: r2(price), chg1d: r2((price / d.c[d.c.length - 2] - 1) * 100, 2), bars: d.c.length, turnover: r2(turnover / 1e7, 2), ret6m: r2(retOver(d.c, 126), 1), ret12m: r2(retOver(d.c, 252), 1),
    tf: { D: sumTF(D, opt.series), W: sumTF(W, opt.series), M: M.insufficient ? sumTF(M) : sumTF(M, opt.series) }, rev, plan, leader,
    ctx: { dirs: { D: D.trend.dir, W: W.trend.dir, M: M.trend.dir }, labels: { D: D.trend.label, W: W.trend.label, M: M.trend.label }, atrPct: r2(D.atrPct, 2), volAnn: r2(volAnn(d.c), 1), ext50: t50 ? r2((price / t50 - 1) * 100, 1) : null, rsiD: r2(D.rsi, 1), rsiW: r2(W.rsi, 1), stopTight: r2(plan.bull.stop), stopWide: r2(wStop), sup: [D.lev.sup[0] && r2(D.lev.sup[0].p), W.lev.sup[0] && r2(W.lev.sup[0].p)], res: [D.lev.res[0] && r2(D.lev.res[0].p), W.lev.res[0] && r2(W.lev.res[0].p)], fromHi52: r2(D.fromHi, 1), above200: D.ma[2].v ? price > D.ma[2].v : null },
  };
  return a;
};

// ---------------------------------------------------------------- narrative report
const U = { D: "day", W: "week", M: "month" };
function narrTF(m, t) {
  const p = [];
  if (t.insufficient) return [`Not enough ${TFN[m].toLowerCase()} history for a reliable reading.`];
  const [f, mid, s] = t.ma, px = t.price, rel = (x) => x == null ? null : (px > x.v ? "above" : "below");
  p.push(`Trend: ${t.trend.label.toLowerCase()}. Price ${f0(px, 1)} is ${rel(f)} its ${f.n}-${U[m]} average (${f0(f.v, 1)}), ${rel(mid)} its ${mid.n}-${U[m]} (${f0(mid.v, 1)})${s && s.v ? ` and ${rel(s)} its ${s.n}-${U[m]} (${f0(s.v, 1)})` : ""}.`);
  const r = t.rsi; p.push(`Momentum: RSI ${f0(r)} (${r >= 70 ? "overbought" : r >= 55 ? "firm" : r >= 45 ? "neutral" : r >= 30 ? "weak" : "oversold"}), MACD ${t.macd.state}${t.adx != null ? `, ADX ${f0(t.adx)} (${t.adx >= 25 ? "a trending market" : "no strong trend"}${t.adx >= 25 ? ", " + (t.pdi > t.mdi ? "buyers lead" : "sellers lead") : ""})` : ""}.`);
  p.push(`Position: ${f0(Math.abs(t.fromHi), 0)}% ${t.fromHi >= 0 ? "above" : "below"} its ${m === "D" ? "52-week" : m === "W" ? "1-year" : "5-year"} high and ${f0(t.fromLo, 0)}% above the low.${t.drawdown >= 10 ? ` It has fallen ${f0(t.drawdown, 0)}% from its recent peak.` : ""}${t.bb.squeeze ? " Volatility is unusually tight (Bollinger squeeze): a sharp move may follow." : ""}`);
  if (t.vol && t.vol.has) p.push(`Volume: ${t.vol.ud >= 1.3 ? "buying volume dominates" : t.vol.ud <= 0.77 ? "selling volume dominates" : "balanced"} (up/down volume ratio ${t.vol.ud.toFixed(1)}), on-balance volume ${t.vol.obv}.`);
  return p;
}
E.narrate = function (a, side) {
  const bull = a.rev.bull, bear = a.rev.bear;
  const dir = side ? (side === "bear" ? -1 : 1) : (bull.score >= bear.score ? 1 : -1), R = dir > 0 ? bull : bear, key = dir > 0 ? "bull" : "bear", plan = a.plan[key];
  const out = [], nm = dir > 0 ? "bullish" : "bearish";
  const lead = R.grade ? `${R.grade === "A" ? "Grade A" : R.grade === "B" ? "Grade B" : "Grade C"} ${nm} reversal setup, score ${R.score}/100. ${R.stage}.` : `No ${nm} reversal setup right now (score ${R.score}/100).`;
  out.push({ h: "Verdict", p: [lead, `Scores by timeframe: monthly ${R.m}, weekly ${R.w}, daily ${R.d}. A reversal is stronger when the weekly chart confirms the daily chart and the monthly trend does not fight it.`, `This is a rule-based reading of price and volume. It finds candidates; it does not predict the future, and many setups fail.`] });
  out.push({ h: "Big picture: monthly chart", p: narrTF("M", a.tf.M) });
  out.push({ h: "Intermediate view: weekly chart", p: narrTF("W", a.tf.W) });
  out.push({ h: "Timing: daily chart", p: narrTF("D", a.tf.D) });
  const ev = []; for (const m of ["M", "W", "D"]) { const t = a.tf[m]; if (t.insufficient) continue; const x = t[key]; if (!x.applicable) { ev.push(`${TFN[m]}: ${x.note}`); continue; } ev.push(`${TFN[m]} (score ${x.score}, ${x.level.toLowerCase()}): ${x.ev.length ? "" : "no confirming signs yet."}`); for (const e of x.ev) ev.push(`  ${e.pts > 0 ? "+" : ""}${e.pts}  ${e.text}`); }
  out.push({ h: `Evidence for a ${nm} turn`, p: ev, list: true });
  const pats = []; for (const m of ["M", "W", "D"]) { const t = a.tf[m]; if (t.insufficient) continue; for (const x of t.chart) pats.push(`${TFN[m]} ${x.name} (${x.status}${x.ago != null ? ", " + x.ago + " bars ago" : ""}): ${x.note}${x.level ? ` Key level ${f0(x.level, 1)}.` : ""}${x.target ? ` Target ${f0(x.target, 1)}.` : ""}`); for (const x of t.candles) if (x.dir !== 0 && x.ago <= 1) pats.push(`${TFN[m]} candle: ${x.name} ${x.ago ? "(1 bar ago)" : "(latest)"}. ${x.note}`); }
  out.push({ h: "Patterns detected", p: pats.length ? pats : ["No clear candlestick or chart pattern on any timeframe right now."], list: true });
  const lv = []; for (const m of ["M", "W", "D"]) { const t = a.tf[m]; if (t.insufficient) continue; lv.push(`${TFN[m]}: support ${t.lev.sup.map((x) => f0(x.p, 1)).join(", ") || "none nearby"}; resistance ${t.lev.res.map((x) => f0(x.p, 1)).join(", ") || "none nearby (near highs)"}.`); }
  out.push({ h: "Key price levels", p: lv, list: true });
  const risk = plan.riskPct; out.push({ h: dir > 0 ? "Trade plan (long)" : "Plan for holders (risk control)", p: dir > 0 ? [
    `${plan.triggered ? "Already triggered: price is at or above the breakout level." : `Trigger: a daily close above ${f0(plan.trigger, 1)} confirms the turn.`}${plan.pullback ? ` Lower-risk alternative: scale in near ${f0(plan.pullback, 1)} if price pulls back.` : ""}`,
    `Stop-loss: ${f0(plan.stop, 1)} (${f0(risk, 1)}% below the trigger). ${plan.invalid}`,
    `Targets: ${f0(plan.t1, 1)} (first), ${f0(plan.t2, 1)} (stretch). Reward to risk on the first target is ${plan.rr.toFixed(1)} to 1${plan.rr < 1.5 ? ", which is thin: prefer waiting for a better entry" : ""}.`,
    `Sizing rule: risk about 1% of your portfolio per idea. Position size = (1% of portfolio) divided by (entry minus stop). Buy half on the trigger and half after a successful retest.`] : [
    `${plan.triggered ? "Weakness is already confirmed: price is at or below the breakdown level." : `Warning level: a daily close below ${f0(plan.trigger, 1)} would confirm weakness.`}`,
    `If you hold it: consider trimming part of the position (a quarter to a half) on confirmation and keep the rest only above ${f0(plan.stop, 1)}. ${plan.invalid}`,
    `Downside levels: ${f0(plan.t1, 1)} then ${f0(plan.t2, 1)}.`,
    `Do not short-sell on this alone. Use it to protect profits or to avoid adding.`] });
  const w = []; if (dir > 0 && a.tf.M.trend.dir <= -1) w.push("The monthly trend is still down: even a good reversal can run into long-term sellers. Keep size small."); if (dir > 0 && a.tf.W.trend.dir <= -1) w.push("The weekly trend is still down: wait for a weekly close above the 10-week average before adding more."); if (dir < 0 && a.tf.M.trend.dir >= 1) w.push("The monthly trend is up: a daily or weekly dip may only be a pullback. Do not exit a quality holding on daily weakness alone."); if (a.turnover < 5) w.push(`Average daily turnover is only about ₹${f0(a.turnover, 1)} crore: wide spreads and slippage are likely.`); if (a.tf.D.rsi > 75 && dir > 0) w.push("Daily RSI is very high: chasing here carries more risk."); w.push("Check results dates, promoter pledging and bulk/block deals on NSE/BSE before acting, since news can break any chart.");
  out.push({ h: "What could go wrong", p: w, list: true });
  return out;
};
E.TFN = TFN; E.f0 = f0; E.r2 = r2; E.clamp = clamp; E.mean = mean;
E._t = { sma, ema, rsiS, macdS, atrS, adxS, bbS, obvS, clean, resample, swings, candlePats, chartPats, divergences, tfAn, trendOf };
G.Engine = Object.assign(G.Engine || {}, E);
})(typeof globalThis !== "undefined" ? globalThis : this);
