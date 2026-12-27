// Two tests with a Nifty-above-200-day filter. "Large" = top 100 by 120-day traded value on that date (stand-in for Nifty 100 / F&O).
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { load } from "./pit_data.mjs";
import { indicators, runStrategy } from "./strategy_core.mjs";
const raw = JSON.parse(gunzipSync(readFileSync(new URL("../history/I/IDX_NSEI.json.gz", import.meta.url)))).bars;
const N = (Array.isArray(raw) ? raw.map((r) => [r[0], r[4]]) : raw.t.map((t, i) => [t, raw.c[i]])).filter(([, c]) => c > 0);
const day = (t) => new Date(t * 1000 + 19800000).toISOString().slice(0, 10);
const up = new Set();
let sum = 0;
N.forEach(([t, c], i) => { sum += c - (i >= 200 ? N[i - 200][1] : 0); if (i >= 199 && c > sum / 200) up.add(day(t)); });
const { data } = load();
const avgValue = (b, n) => { let s = 0; return b.c.map((c, i) => { s += c * b.v[i] - (i >= n ? b.c[i - n] * b.v[i - n] : 0); return i >= n - 1 ? s / n : 0; }); };
const byDay = new Map();
for (const [sym, b] of data) avgValue(b, 120).forEach((v, i) => { if (v) { const d = day(b.t[i]); (byDay.get(d) || byDay.set(d, []).get(d)).push([v, sym]); } });
const large = new Map([...byDay].map(([d, a]) => [d, new Set(a.sort((p, q) => q[0] - p[0]).slice(0, 100).map((r) => r[1]))]));
const out = { "RSI(2)<5, large, Nifty up": [], "50-day breakout, Nifty up": [] };
for (const [sym, b] of data) {
  if (b.c.length < 260) continue;
  const x = indicators(b), v20 = avgValue(b, 20);
  const base = (i) => { const d = day(b.t[i]); return up.has(d) && b.raw[i] >= 20 && b.c[i] > x.sma200[i] ? d : null; };
  const tests = [
    { id: "a", maxHold: 10, stopAtr: 3, entry: (y, i) => { const d = base(i); return !!d && y.rsi2[i] < 5 && !!large.get(d)?.has(sym); }, exit: (y, i) => y.c[i] > y.sma5[i] },
    // exit: close under the lowest low of the previous 20 days; no other stop
    { id: "b", maxHold: 100000, stopAtr: 1000, entry: (y, i) => i > 50 && v20[i] >= 2e8 && !!base(i) && b.c[i] > Math.max(...b.h.slice(i - 50, i)), exit: (y, i) => i > 20 && b.c[i] < Math.min(...b.l.slice(i - 20, i)) },
  ];
  tests.forEach((S, k) => {
    for (const t of runStrategy(b, S, 0.3, x)) {
      const net = t.reason === "end" && b.delisted ? ((t.exitPx * 0.5) / t.entryPx - 1) * 100 - 0.3 : t.net;
      Object.values(out)[k].push({ net, y: day(b.t[t.entryI]).slice(0, 4), days: t.days });
    }
  });
}
const st = (a) => {
  const s = a.map((t) => t.net).sort((p, q) => p - q), sum = (z) => z.reduce((p, v) => p + v, 0), w = s.filter((v) => v > 0), l = s.filter((v) => v <= 0);
  const r = (v) => +v.toFixed(2);
  return { n: s.length, win: r((100 * w.length) / s.length), avg: r(sum(s) / s.length), median: r(s[s.length >> 1]), avgWin: r(sum(w) / w.length), avgLoss: r(sum(l) / l.length), pf: r(sum(w) / -sum(l)), withoutTop1pct: r(sum(s.slice(0, Math.floor(s.length * 0.99))) / Math.floor(s.length * 0.99)), days: r(sum(a.map((t) => t.days)) / a.length) };
};
for (const [k, a] of Object.entries(out)) {
  console.log("\n" + k, "all", JSON.stringify(st(a)));
  console.log("2023+", JSON.stringify(st(a.filter((t) => t.y >= "2023"))));
  console.log([...new Set(a.map((t) => t.y))].sort().map((y) => { const s = st(a.filter((t) => t.y === y)); return `${y}:n${s.n} w${s.win} a${s.avg}`; }).join(" | "));
}
