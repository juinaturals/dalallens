// Tunes Quick dip: highest win rate on trades entered before 2023 that still averages over +0.3%, then checked on 2023+.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { load } from "./pit_data.mjs";
import { indicators, runStrategy } from "./strategy_core.mjs";
const raw = JSON.parse(gunzipSync(readFileSync(new URL("../history/I/IDX_NSEI.json.gz", import.meta.url)))).bars;
const N = (Array.isArray(raw) ? raw.map((r) => [r[0], r[4]]) : raw.t.map((t, i) => [t, raw.c[i]])).filter(([, c]) => c > 0);
const day = (t) => new Date(t * 1000 + 19800000).toISOString().slice(0, 10), up = new Set();
let sum = 0;
N.forEach(([t, c], i) => { sum += c - (i >= 200 ? N[i - 200][1] : 0); if (i >= 199 && c > sum / 200) up.add(day(t)); });
const V = [];
for (const rsi of [2, 5, 10]) for (const ex of ["sma5", "bbMid"]) for (const stopAtr of [3, 5, 8]) for (const nifty of [false, true])
  V.push({ rsi, ex, stopAtr, nifty, early: [], late: [] });
for (const b of load().data.values()) {
  if (b.c.length < 260) continue;
  const x = indicators(b);
  let s = 0;
  const liquid = b.c.map((c, i) => { s += c * b.v[i] - (i >= 20 ? b.c[i - 20] * b.v[i - 20] : 0); return i >= 20 && b.raw[i] >= 20 && s / 20 >= 1e7; });
  const good = b.t.map((t) => up.has(day(t)));
  for (const v of V) {
    const S = { id: "t", maxHold: 20, stopAtr: v.stopAtr, entry: (y, i) => y.rsi2[i] < v.rsi && y.c[i] > y.sma200[i] && liquid[i] && (!v.nifty || good[i]), exit: (y, i) => y.c[i] > y[v.ex][i] };
    for (const t of runStrategy(b, S, 0.3, x)) {
      if (t.reason === "end" && !b.delisted) continue;
      (day(t.entryT) < "2023" ? v.early : v.late).push(t.reason === "end" ? ((t.exitPx * 0.5) / t.entryPx - 1) * 100 - 0.3 : t.net);
    }
  }
}
const st = (a) => ({ n: a.length, win: +((100 * a.filter((x) => x > 0).length) / a.length).toFixed(1), avg: +(a.reduce((p, x) => p + x, 0) / a.length).toFixed(2) });
const name = (v) => `RSI2<${v.rsi}, sell above ${v.ex}, stop ${v.stopAtr} ATR, Nifty filter ${v.nifty ? "on" : "off"}`;
const ok = V.map((v) => ({ v, s: st(v.early) })).filter((r) => r.s.n >= 500 && r.s.avg > 0.3).sort((a, b) => b.s.win - a.s.win);
console.log("passed", ok.length, "of", V.length);
for (const r of ok.slice(0, 4)) console.log(name(r.v), "early", JSON.stringify(r.s), "later", JSON.stringify(st(r.v.late)));
const base = V.find((v) => v.rsi === 5 && v.ex === "bbMid" && v.stopAtr === 5 && !v.nifty);
console.log("current", JSON.stringify(st(base.early)), JSON.stringify(st(base.late)));
console.log("highest win regardless of profit:", ...V.map((v) => ({ v, s: st(v.early) })).sort((a, b) => b.s.win - a.s.win).slice(0, 1).map((r) => `${name(r.v)} ${JSON.stringify(r.s)} later ${JSON.stringify(st(r.v.late))}`));
