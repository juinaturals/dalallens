// DLScan: one-tap pattern scanner. Candlestick patterns on every recent bar, market signals (breakouts, crosses,
// RSI divergence, squeeze, gaps, volume), support/resistance clusters and an overall lean.
// Rule based and educational: these are common chart readings, not forecasts. Bars: {time,open,high,low,close,volume}.
(function (g) {
  const body = (k) => Math.abs(k.close - k.open), rng = (k) => k.high - k.low || 1e-9, bull = (k) => k.close > k.open, bear = (k) => k.close < k.open;
  const sma = (a, n) => a.map((_, i) => { if (i < n - 1) return null; let s = 0; for (let k = i - n + 1; k <= i; k++) s += a[k]; return s / n; });
  const ema = (a, n) => { const k = 2 / (n + 1); let e = a[0]; return a.map((v) => (e += (v - e) * k)); };
  function rsiArr(c, n = 14) {
    const out = Array(c.length).fill(null); if (c.length <= n) return out;
    let u = 0, d = 0;
    for (let i = 1; i <= n; i++) { const x = c[i] - c[i - 1]; u += Math.max(x, 0); d += Math.max(-x, 0); }
    u /= n; d /= n; out[n] = 100 - 100 / (1 + u / (d || 1e-9));
    for (let i = n + 1; i < c.length; i++) { const x = c[i] - c[i - 1]; u = (u * (n - 1) + Math.max(x, 0)) / n; d = (d * (n - 1) + Math.max(-x, 0)) / n; out[i] = 100 - 100 / (1 + u / (d || 1e-9)); }
    return out;
  }

  const MEAN = {
    "Doji": "Open and close are almost equal: buyers and sellers are balanced. A turn is possible if it follows a long move.",
    "Dragonfly doji": "Price fell, then buyers pushed it back to the open. Often a sign of support.",
    "Gravestone doji": "Price rose, then sellers pushed it back to the open. Often a sign of resistance.",
    "Hammer": "After a fall, sellers drove price down but buyers lifted it back. Possible bottom.",
    "Hanging man": "Hammer shape after a rise. Buyers are tiring; a pullback is possible.",
    "Inverted hammer": "After a fall, buyers made a first push up. Needs a green candle next to confirm a bottom.",
    "Shooting star": "After a rise, price spiked up and was rejected. Possible top.",
    "Bullish marubozu": "Strong green candle with almost no wicks: buyers controlled the whole day.",
    "Bearish marubozu": "Strong red candle with almost no wicks: sellers controlled the whole day.",
    "Spinning top": "Small body, wicks both sides: indecision.",
    "Bullish engulfing": "A green candle fully covers the previous red one. Buyers took over; possible bottom.",
    "Bearish engulfing": "A red candle fully covers the previous green one. Sellers took over; possible top.",
    "Bullish harami": "Small green candle inside a big red one after a fall. Selling is slowing.",
    "Bearish harami": "Small red candle inside a big green one after a rise. Buying is slowing.",
    "Piercing line": "Green candle closes above the middle of the previous red one. Early reversal sign.",
    "Dark cloud cover": "Red candle closes below the middle of the previous green one. Early reversal sign.",
    "Tweezer bottom": "Two candles with the same low after a fall: support held twice.",
    "Tweezer top": "Two candles with the same high after a rise: resistance held twice.",
    "Inside bar": "Today stayed inside yesterday's range: the market is coiling. A breakout either way follows.",
    "Morning star": "Big red, small candle, then big green. Classic three-candle bottom.",
    "Evening star": "Big green, small candle, then big red. Classic three-candle top.",
    "Three white soldiers": "Three strong green candles in a row, each closing higher. Sustained buying.",
    "Three black crows": "Three strong red candles in a row, each closing lower. Sustained selling.",
  };
  const CODE = { "Doji": "Doji", "Dragonfly doji": "DrDoji", "Gravestone doji": "GrDoji", "Hammer": "Ham", "Hanging man": "Hang", "Inverted hammer": "InvH", "Shooting star": "Star", "Bullish marubozu": "Maru", "Bearish marubozu": "Maru", "Spinning top": "Spin", "Bullish engulfing": "Engulf", "Bearish engulfing": "Engulf", "Bullish harami": "Harami", "Bearish harami": "Harami", "Piercing line": "Pierce", "Dark cloud cover": "Cloud", "Tweezer bottom": "Tweez", "Tweezer top": "Tweez", "Inside bar": "Inside", "Morning star": "MStar", "Evening star": "EStar", "Three white soldiers": "3WS", "Three black crows": "3BC" };

  // Candlestick patterns on the last `last` bars. Trend context = the move over the 5 bars before the pattern.
  function candles(B, o = {}) {
    const n = B.length, out = []; if (n < 8) return out;
    const from = Math.max(6, n - (o.last || 120));
    const volAvg = (i) => { let s = 0, c = 0; for (let k = Math.max(0, i - 20); k < i; k++) { s += B[k].volume || 0; c++; } return c ? s / c : 0; };
    for (let i = from; i < n; i++) {
      const x = B[i], p = B[i - 1], a = B[i - 2], r = rng(x), b = body(x);
      const top = x.high - Math.max(x.open, x.close), bot = Math.min(x.open, x.close) - x.low;
      const down = p.close < B[i - 6].close && p.close < B[i - 3].close, up = p.close > B[i - 6].close && p.close > B[i - 3].close;
      const va = volAvg(i), hv = va > 0 && (x.volume || 0) > 1.5 * va;
      const add = (name, dir) => out.push({ i, time: x.time, name, dir, vol: hv, note: MEAN[name] });
      if (b < r * 0.1) { if (bot > r * 0.6 && top < r * 0.1) add("Dragonfly doji", 1); else if (top > r * 0.6 && bot < r * 0.1) add("Gravestone doji", -1); else add("Doji", 0); }
      else if (bot >= 2 * b && top <= b * 0.5) { if (down) add("Hammer", 1); else if (up) add("Hanging man", -1); }
      else if (top >= 2 * b && bot <= b * 0.5) { if (up) add("Shooting star", -1); else if (down) add("Inverted hammer", 1); }
      else if (b >= r * 0.9) add(bull(x) ? "Bullish marubozu" : "Bearish marubozu", bull(x) ? 1 : -1);
      else if (b < r * 0.3 && top > b && bot > b) add("Spinning top", 0);
      const pb = body(p), pTop = Math.max(p.open, p.close), pBot = Math.min(p.open, p.close), xTop = Math.max(x.open, x.close), xBot = Math.min(x.open, x.close), mid = (p.open + p.close) / 2;
      if (pb > rng(p) * 0.3) {
        if (bear(p) && bull(x) && xTop >= pTop && xBot <= pBot && b > pb) add("Bullish engulfing", 1);
        else if (bull(p) && bear(x) && xTop >= pTop && xBot <= pBot && b > pb) add("Bearish engulfing", -1);
        else if (bear(p) && bull(x) && xTop <= pTop && xBot >= pBot && b < pb * 0.6 && down) add("Bullish harami", 1);
        else if (bull(p) && bear(x) && xTop <= pTop && xBot >= pBot && b < pb * 0.6 && up) add("Bearish harami", -1);
        if (bear(p) && bull(x) && x.open < p.close && x.close > mid && x.close < p.open) add("Piercing line", 1);
        if (bull(p) && bear(x) && x.open > p.close && x.close < mid && x.close > p.open) add("Dark cloud cover", -1);
      }
      if (Math.abs(x.low - p.low) <= r * 0.05 && down && bear(p) && bull(x)) add("Tweezer bottom", 1);
      if (Math.abs(x.high - p.high) <= r * 0.05 && up && bull(p) && bear(x)) add("Tweezer top", -1);
      if (x.high < p.high && x.low > p.low) add("Inside bar", 0);
      const ab = body(a), aMid = (a.open + a.close) / 2;
      if (ab > rng(a) * 0.5 && pb < ab * 0.4) {
        if (bear(a) && bull(x) && x.close > aMid && down) add("Morning star", 1);
        if (bull(a) && bear(x) && x.close < aMid && up) add("Evening star", -1);
      }
      const strong = [a, p, x].every((k) => body(k) > rng(k) * 0.5);
      if (strong && [a, p, x].every(bull) && p.close > a.close && x.close > p.close && p.open > a.open && p.open < a.close && x.open > p.open && x.open < p.close) add("Three white soldiers", 1);
      if (strong && [a, p, x].every(bear) && p.close < a.close && x.close < p.close && p.open < a.open && p.open > a.close && x.open < p.open && x.open > p.close) add("Three black crows", -1);
    }
    return out;
  }

  // Chart markers: one per bar and side, with short codes. Neutral patterns only for the last 10 bars.
  function markers(list, B) {
    const n = B ? B.length : Infinity, by = new Map();
    list.forEach((m) => { if (m.dir === 0 && m.i < n - 10) return; const k = m.time + ":" + m.dir; (by.get(k) || by.set(k, []).get(k)).push(m); });
    return [...by.values()].map((a) => { const d = a[0].dir, codes = [...new Set(a.map((m) => CODE[m.name] || m.name))].slice(0, 2).join("+");
      return { time: a[0].time, position: d > 0 ? "belowBar" : "aboveBar", shape: d > 0 ? "arrowUp" : d < 0 ? "arrowDown" : "circle", color: d > 0 ? "#22c55e" : d < 0 ? "#ef4444" : "#94a3b8", text: codes }; })
      .sort((x, y) => x.time - y.time);
  }

  function pivots(B, w = 4) {
    const out = [];
    for (let i = w; i < B.length - w; i++) {
      let hi = true, lo = true;
      for (let k = 1; k <= w; k++) { if (B[i].high <= B[i - k].high || B[i].high < B[i + k].high) hi = false; if (B[i].low >= B[i - k].low || B[i].low > B[i + k].low) lo = false; }
      if (hi) out.push({ i, p: B[i].high, t: "H" });
      if (lo) out.push({ i, p: B[i].low, t: "L" });
    }
    return out;
  }

  // Support and resistance: swing highs/lows that cluster within a small band; more touches = stronger.
  function levels(B, o = {}) {
    const n = B.length; if (n < 30) return [];
    const z = B.slice(-(o.lookback || 250)), last = B[n - 1].close;
    let ar = 0; z.slice(-14).forEach((x) => (ar += x.high - x.low)); ar /= Math.min(14, z.length);
    const tol = Math.max(last * 0.006, ar * 0.5), pv = pivots(z, 4).sort((a, b) => a.p - b.p), cl = [];
    pv.forEach((q) => { const c = cl[cl.length - 1]; if (c && q.p - c.sum / c.n <= tol) { c.sum += q.p; c.n++; c.last = Math.max(c.last, q.i); } else cl.push({ sum: q.p, n: 1, last: q.i }); });
    const all = cl.filter((c) => c.n >= 2).map((c) => ({ price: c.sum / c.n, touches: c.n, kind: c.sum / c.n < last ? "support" : "resistance" }));
    const pick = (kind) => all.filter((x) => x.kind === kind).sort((a, b) => Math.abs(a.price - last) / (a.touches + 1) - Math.abs(b.price - last) / (b.touches + 1)).slice(0, o.max || 3);
    return [...pick("support"), ...pick("resistance")].sort((a, b) => a.price - b.price);
  }

  // RSI divergence between the last two swing lows (bullish) or highs (bearish) in the last 80 bars.
  function divergences(B) {
    const n = B.length, out = []; if (n < 40) return out;
    const r = rsiArr(B.map((x) => x.close)), from = n - 80, pv = pivots(B, 3).filter((p) => p.i >= from && r[p.i] != null);
    const L = pv.filter((p) => p.t === "L").slice(-2), H = pv.filter((p) => p.t === "H").slice(-2);
    if (L.length === 2 && L[1].p < L[0].p && r[L[1].i] > r[L[0].i] + 2 && L[1].i >= n - 20) out.push({ i: L[1].i, time: B[L[1].i].time, dir: 1, name: "Bullish RSI divergence", note: "Price made a lower low but RSI made a higher low: selling momentum is fading." });
    if (H.length === 2 && H[1].p > H[0].p && r[H[1].i] < r[H[0].i] - 2 && H[1].i >= n - 20) out.push({ i: H[1].i, time: B[H[1].i].time, dir: -1, name: "Bearish RSI divergence", note: "Price made a higher high but RSI made a lower high: buying momentum is fading." });
    return out;
  }
  const divMarkers = (B) => divergences(B).map((d) => ({ time: d.time, position: d.dir > 0 ? "belowBar" : "aboveBar", shape: "circle", color: d.dir > 0 ? "#38bdf8" : "#f59e0b", text: "Div" }));

  // Market signals on the latest bar.
  function signals(B) {
    const n = B.length, out = []; if (n < 30) return out;
    const c = B.map((x) => x.close), last = B[n - 1], prev = B[n - 2], add = (name, dir, note) => out.push({ name, dir, note });
    const hi = (k) => Math.max(...B.slice(Math.max(0, n - 1 - k), n - 1).map((x) => x.high)), lo = (k) => Math.min(...B.slice(Math.max(0, n - 1 - k), n - 1).map((x) => x.low));
    if (n > 252 && last.close > hi(251)) add("52-week high breakout", 1, "Closed above the highest price of the past year.");
    else if (n > 252 && last.close < lo(251)) add("52-week low breakdown", -1, "Closed below the lowest price of the past year.");
    else if (n > 51 && last.close > hi(50)) add("50-bar high breakout", 1, "Closed above the highest high of the last 50 bars.");
    else if (n > 51 && last.close < lo(50)) add("50-bar low breakdown", -1, "Closed below the lowest low of the last 50 bars.");
    else if (n > 21 && last.close > hi(20)) add("20-bar high breakout", 1, "Closed above the highest high of the last 20 bars.");
    else if (n > 21 && last.close < lo(20)) add("20-bar low breakdown", -1, "Closed below the lowest low of the last 20 bars.");
    const s50 = sma(c, 50), s200 = sma(c, 200);
    if (s200[n - 1] != null) {
      for (let k = n - 1; k > Math.max(200, n - 11); k--) {
        const a = s50[k] - s200[k], b = s50[k - 1] - s200[k - 1];
        if (a > 0 && b <= 0) { add("Golden cross", 1, "The 50-bar average crossed above the 200-bar average in the last 10 bars."); break; }
        if (a < 0 && b >= 0) { add("Death cross", -1, "The 50-bar average crossed below the 200-bar average in the last 10 bars."); break; }
      }
    }
    if (s50[n - 1] != null) {
      const a50 = last.close > s50[n - 1], a200 = s200[n - 1] == null ? null : last.close > s200[n - 1];
      if (a200 === null) add(a50 ? "Above 50-bar average" : "Below 50-bar average", a50 ? 1 : -1, "Price against its medium-term average.");
      else if (a50 && a200) add("Above 50 and 200-bar averages", 1, "Trend is up on both medium and long averages.");
      else if (!a50 && !a200) add("Below 50 and 200-bar averages", -1, "Trend is down on both medium and long averages.");
      else add("Mixed against averages", 0, a50 ? "Above the 50 but below the 200: a recovery that is not yet a long-term uptrend." : "Below the 50 but above the 200: a pullback inside a long-term uptrend.");
    }
    const r = rsiArr(c)[n - 1];
    if (r != null && r >= 70) add("RSI " + r.toFixed(0) + ": overbought", 0, "Stretched after a rise. Strong stocks can stay here; avoid chasing.");
    else if (r != null && r <= 30) add("RSI " + r.toFixed(0) + ": oversold", 0, "Stretched after a fall. A bounce is common, but wait for a turn in price.");
    divergences(B).forEach((d) => add(d.name, d.dir, d.note));
    // Bollinger squeeze: band width near its lowest in 120 bars.
    if (n >= 60) {
      const m = sma(c, 20), bw = c.map((_, i) => { if (m[i] == null) return null; let s = 0; for (let k = i - 19; k <= i; k++) s += (c[k] - m[i]) ** 2; return (4 * Math.sqrt(s / 20)) / m[i]; }).filter((v) => v != null).slice(-120);
      if (bw.length > 40 && bw.at(-1) <= Math.min(...bw) * 1.05) add("Bollinger squeeze", 0, "Volatility is at a 6-month low. Big moves often follow; direction is unknown until a breakout.");
    }
    if (n >= 8 && [1, 2, 3, 4, 5, 6].every((k) => rng(last) < rng(B[n - 1 - k]))) add("NR7 (narrowest range in 7 bars)", 0, "Very quiet day. Often comes before a bigger move.");
    const gap = (last.open / prev.close - 1) * 100;
    if (Math.abs(gap) >= 1) add((gap > 0 ? "Gap up " : "Gap down ") + Math.abs(gap).toFixed(1) + "%", gap > 0 ? 1 : -1, "Opened well away from the previous close.");
    let va = 0; for (let k = n - 21; k < n - 1; k++) va += B[k].volume || 0; va /= 20;
    if (va > 0 && last.volume > 2 * va) add(bull(last) ? "High-volume up day" : "High-volume down day", bull(last) ? 1 : -1, "Volume is more than double the 20-bar average: big players are active.");
    const e12 = ema(c, 12), e26 = ema(c, 26), mac = e12.map((v, i) => v - e26[i]), sg = ema(mac, 9);
    for (let k = n - 1; k > n - 4; k--) {
      if (mac[k] > sg[k] && mac[k - 1] <= sg[k - 1]) { add("MACD bullish cross", 1, "MACD crossed above its signal line in the last 3 bars."); break; }
      if (mac[k] < sg[k] && mac[k - 1] >= sg[k - 1]) { add("MACD bearish cross", -1, "MACD crossed below its signal line in the last 3 bars."); break; }
    }
    return out;
  }

  // Everything in one report, with an overall lean from signals, recent candles and chart patterns (analysis from DLDetect).
  function report(B, chart) {
    const cp = candles(B, { last: 120 }).reverse(), sg = signals(B), lv = levels(B);
    let score = 0;
    sg.forEach((s) => (score += s.dir));
    cp.filter((x) => x.i >= B.length - 3).forEach((x) => (score += x.dir));
    if (chart && chart.list) chart.list.forEach((m) => (score += (m.dir || 0) * (m.confirmed ? 2 : 1)));
    const label = score >= 4 ? "Strong bullish lean" : score >= 2 ? "Bullish lean" : score <= -4 ? "Strong bearish lean" : score <= -2 ? "Bearish lean" : "Mixed / neutral";
    return { score, label, candles: cp.slice(0, 14), allCandles: cp, signals: sg, levels: lv };
  }

  g.DLScan = { candles, markers, signals, levels, divergences, divMarkers, pivots, report, rsiArr, MEAN };
  if (typeof module !== "undefined") module.exports = g.DLScan;
})(typeof window !== "undefined" ? window : globalThis);
