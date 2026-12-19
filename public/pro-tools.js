// DLPro: extra overlays, oscillators, Renko bricks and the volume profile used by chart.html.
// chart.html loaded this file but it was missing from the project, so Renko, WMA, Donchian, Keltner,
// CCI, Williams %R, MFI, OBV, ROC and Value area could not draw. Bars: {time,open,high,low,close,volume}.
(function (g) {
  const closes = (B) => B.map((x) => x.close);
  const wma = (a, n) => { const w = (n * (n + 1)) / 2; return a.map((_, i) => { if (i < n - 1) return null; let s = 0; for (let k = 0; k < n; k++) s += a[i - n + 1 + k] * (k + 1); return s / w; }); };
  const sma = (a, n) => a.map((_, i) => { if (i < n - 1) return null; let s = 0; for (let k = i - n + 1; k <= i; k++) s += a[k]; return s / n; });
  const ema = (a, n) => { const k = 2 / (n + 1); let e = null; return a.map((v, i) => { if (v == null) return null; e = e == null ? v : e + (v - e) * k; return i < n - 1 ? null : e; }); };
  const trueRange = (B) => B.map((x, i) => { const pc = i ? B[i - 1].close : x.close; return Math.max(x.high - x.low, Math.abs(x.high - pc), Math.abs(x.low - pc)); });
  function atr(B, n) { const tr = trueRange(B); let a = null; return tr.map((v, i) => { if (i < n - 1) return null; if (a == null) a = tr.slice(0, n).reduce((s, x) => s + x, 0) / n; else a = (a * (n - 1) + v) / n; return a; }); }
  const rollMax = (a, n) => a.map((_, i) => (i < n - 1 ? null : Math.max(...a.slice(i - n + 1, i + 1))));
  const rollMin = (a, n) => a.map((_, i) => (i < n - 1 ? null : Math.min(...a.slice(i - n + 1, i + 1))));

  // Overlays: each entry is a function (bars) => array of values (null while warming up), drawn on the price chart.
  const OVER = {
    WMA20: [(B) => wma(closes(B), 20)],
    Donchian: [
      (B) => rollMax(B.map((x) => x.high), 20),
      (B) => rollMin(B.map((x) => x.low), 20),
      (B) => { const u = rollMax(B.map((x) => x.high), 20), l = rollMin(B.map((x) => x.low), 20); return u.map((v, i) => (v == null ? null : (v + l[i]) / 2)); },
    ],
    Keltner: [
      (B) => ema(closes(B), 20),
      (B) => { const m = ema(closes(B), 20), a = atr(B, 10); return m.map((v, i) => (v == null || a[i] == null ? null : v + 2 * a[i])); },
      (B) => { const m = ema(closes(B), 20), a = atr(B, 10); return m.map((v, i) => (v == null || a[i] == null ? null : v - 2 * a[i])); },
    ],
  };

  // Oscillators drawn in their own strip under the chart.
  const SUB = {
    CCI: (B) => { const n = 20, tp = B.map((x) => (x.high + x.low + x.close) / 3), m = sma(tp, n);
      return tp.map((v, i) => { if (m[i] == null) return null; let d = 0; for (let k = i - n + 1; k <= i; k++) d += Math.abs(tp[k] - m[i]); d /= n; return d ? (v - m[i]) / (0.015 * d) : 0; }); },
    "Williams %R": (B) => { const n = 14, hh = rollMax(B.map((x) => x.high), n), ll = rollMin(B.map((x) => x.low), n);
      return B.map((x, i) => (hh[i] == null ? null : hh[i] === ll[i] ? -50 : (-100 * (hh[i] - x.close)) / (hh[i] - ll[i]))); },
    MFI: (B) => { const n = 14, tp = B.map((x) => (x.high + x.low + x.close) / 3), up = [], dn = [];
      B.forEach((x, i) => { const f = tp[i] * (x.volume || 0), d = i ? tp[i] - tp[i - 1] : 0; up.push(d > 0 ? f : 0); dn.push(d < 0 ? f : 0); });
      return B.map((_, i) => { if (i < n) return null; let u = 0, d = 0; for (let k = i - n + 1; k <= i; k++) { u += up[k]; d += dn[k]; } return d ? 100 - 100 / (1 + u / d) : 100; }); },
    OBV: (B) => { let s = 0; return B.map((x, i) => { if (i) s += x.close > B[i - 1].close ? x.volume || 0 : x.close < B[i - 1].close ? -(x.volume || 0) : 0; return s; }); },
    ROC: (B) => { const n = 12; return B.map((x, i) => (i < n || !B[i - n].close ? null : (x.close / B[i - n].close - 1) * 100)); },
  };

  // Volume profile: where most volume traded. Returns the point of control (POC) and the 70% value area.
  function profile(B, bins = 30) {
    if (!B.length) return { poc: 0, vah: 0, val: 0 };
    const lo = Math.min(...B.map((x) => x.low)), hi = Math.max(...B.map((x) => x.high)), w = (hi - lo) / bins || 1, v = Array(bins).fill(0);
    B.forEach((x) => { v[Math.min(bins - 1, Math.max(0, Math.floor(((x.high + x.low + x.close) / 3 - lo) / w)))] += x.volume || 0; });
    const total = v.reduce((s, x) => s + x, 0), pi = v.indexOf(Math.max(...v));
    let a = pi, b = pi, got = v[pi];
    while (got < total * 0.7 && (a > 0 || b < bins - 1)) {
      const up = b < bins - 1 ? v[b + 1] : -1, dn = a > 0 ? v[a - 1] : -1;
      if (up >= dn) { b++; got += v[b]; } else { a--; got += v[a]; }
    }
    return { poc: lo + (pi + 0.5) * w, vah: lo + (b + 1) * w, val: lo + a * w };
  }

  // Renko: brick size = ATR(14) (at least 0.2% of price); reversal needs two bricks. Times only need to rise.
  function renko(B) {
    if (B.length < 2) return [];
    const a = atr(B, Math.min(14, B.length)), box = Math.max(a.filter((v) => v != null).pop() || 0, B.at(-1).close * 0.002) || 1;
    let last = Math.round(B[0].close / box) * box, dir = 0, prevT = 0;
    const out = [], push = (o, c, t) => { const tt = t <= prevT ? prevT + 1 : t; prevT = tt; out.push({ time: tt, open: o, high: Math.max(o, c), low: Math.min(o, c), close: c }); };
    for (const x of B) {
      const c = x.close;
      for (let guard = 0; guard < 500; guard++) {
        if (dir >= 0 && c >= last + box) { push(last, last + box, x.time); last += box; dir = 1; }
        else if (dir < 0 && c >= last + 2 * box) { push(last + box, last + 2 * box, x.time); last += 2 * box; dir = 1; }
        else if (dir <= 0 && c <= last - box) { push(last, last - box, x.time); last -= box; dir = -1; }
        else if (dir > 0 && c <= last - 2 * box) { push(last - box, last - 2 * box, x.time); last -= 2 * box; dir = -1; }
        else break;
      }
    }
    return out.slice(-800);
  }

  g.DLPro = { OVER, SUB, profile, renko, wma, atr };
  if (typeof module !== "undefined") module.exports = g.DLPro;
})(typeof window !== "undefined" ? window : globalThis);
