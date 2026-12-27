// Searches for the highest win rate that still profits at double costs. Choose on data before SPLIT only, then read the later result.
import { readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { indicators, runStrategy } from "./strategy_core.mjs";

const SPLIT = "2023-01-01", day = (t) => new Date(t * 1000 + 19800000).toISOString().slice(0, 10);
const data = new Map();
(function walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) { if (!/^(bhav|daily)$/i.test(e.name)) walk(new URL(e.name + "/", dir)); continue; }
    if (!e.name.endsWith(".json.gz")) continue;
    try {
      const j = JSON.parse(gunzipSync(readFileSync(new URL(e.name, dir))));
      if (!j.bars) continue;
      const B = Array.isArray(j.bars) ? Object.fromEntries(["t", "o", "h", "l", "c", "v"].map((k, i) => [k, j.bars.map((r) => r[i])])) : j.bars;
      const keep = B.c.map((_, i) => i).filter((i) => B.o[i] > 0 && B.h[i] > 0 && B.l[i] > 0 && B.c[i] > 0);
      if (keep.length >= 260) data.set(j.sym, Object.fromEntries(["t", "o", "h", "l", "c", "v"].map((k) => [k, keep.map((i) => (B[k] || B.c)[i])])));
    } catch { /* unreadable file */ }
  }
})(new URL("../history/", import.meta.url));

const breadth = new Map();
for (const b of data.values()) {
  let sum = 0;
  b.c.forEach((v, i) => {
    sum += v - (i >= 200 ? b.c[i - 200] : 0);
    if (i < 199) return;
    const d = day(b.t[i]), e = breadth.get(d) || [0, 0];
    breadth.set(d, [e[0] + (v > sum / 200), e[1] + 1]);
  });
}
const share = (d) => { const e = breadth.get(d); return e ? e[0] / e[1] : 0.5; };

const ENTRY = {
  "below lower Bollinger band": (x, i) => x.c[i] < x.bbLo[i],
  "below band and above 200-day": (x, i) => x.c[i] < x.bbLo[i] && x.c[i] > x.sma200[i],
  "RSI(2) under 5 and above 200-day": (x, i) => x.rsi2[i] < 5 && x.c[i] > x.sma200[i],
  "RSI(14) under 30, price turned up": (x, i) => x.rsi14[i] < 30 && x.c[i] > x.c[i - 1],
};
const EXIT = {
  "close above 5-day average": (x, i) => x.c[i] > x.sma5[i],
  "close above 20-day average": (x, i) => x.c[i] > x.bbMid[i],
  "RSI(14) above 55": (x, i) => x.rsi14[i] > 55,
};
const VARIANTS = {};
for (const [en, entry] of Object.entries(ENTRY)) for (const [ex, exit] of Object.entries(EXIT)) for (const stopAtr of [3, 5]) VARIANTS[`${en}; sell on ${ex}; stop ${stopAtr} ATR`] = { entry, exit, stopAtr, maxHold: 20 };
const rows = Object.fromEntries(Object.keys(VARIANTS).map((k) => [k, []]));
for (const b of data.values()) {
  const x = indicators(b), value = b.c.map((c, i) => c * b.v[i]);
  const liquid = (i) => i >= 20 && value.slice(i - 19, i + 1).reduce((a, v) => a + v, 0) / 20 >= 5e7;
  // unadjusted splits and bad bars show up as huge one-day moves
  const bad = b.c.map((c, i) => i > 0 && Math.abs(c / b.c[i - 1] - 1) > 0.35);
  for (const [name, V] of Object.entries(VARIANTS)) {
    const S = { ...V, id: name, entry: (y, i) => V.entry(y, i) && liquid(i) };
    for (const t of runStrategy(b, S, 0.3, x)) {
      const i = t.entryI - 1;
      if (t.reason === "end" || bad.slice(Math.max(0, i - 14), t.exitI + 1).some(Boolean)) continue;
      rows[name].push({ net: t.net, R: t.net / ((V.stopAtr * x.atr14[i] / t.entryPx) * 100), d: day(t.entryT), exit: day(t.exitT) });
    }
  }
}
const stats = (a) => {
  if (!a.length) return { trades: 0 };
  const s = [...a].map((t) => t.net).sort((p, q) => p - q), gain = s.filter((v) => v > 0).reduce((p, v) => p + v, 0), loss = -s.filter((v) => v <= 0).reduce((p, v) => p + v, 0);
  const avg = (gain - loss) / s.length;
  return { trades: s.length, win: +(100 * s.filter((v) => v > 0).length / s.length).toFixed(1), avg: +avg.toFixed(2), median: +s[s.length >> 1].toFixed(2), pf: +(gain / loss).toFixed(2), doubleCost: +(avg - 0.3).toFixed(2), perRisk: +(a.reduce((p, t) => p + t.R, 0) / a.length).toFixed(3) };
};
console.log("stocks", data.size, "variants", Object.keys(rows).length);
const ranked = Object.keys(rows).map((k) => [k, stats(rows[k].filter((t) => t.exit < SPLIT))]).filter(([, s]) => s.trades >= 500 && s.doubleCost > 0).sort((p, q) => q[1].win - p[1].win);
for (const [k, s] of ranked.slice(0, 4)) console.log("earlier |", k, JSON.stringify(s));
if (!ranked.length) console.log("no variant passed");
else {
  const best = ranked[0][0], later = rows[best].filter((t) => t.d >= SPLIT);
  console.log("CHOSEN", best, "\nlater", JSON.stringify(stats(later)));
  for (let y = 2023; y <= 2026; y++) console.log(y, JSON.stringify(stats(later.filter((t) => t.d.startsWith(String(y))))));
}
