// Quick dip run as one account (10 slots of 10% each, costs 0.3% round trip) against the Nifty 50 price index.
import { readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { indicators } from "./strategy_core.mjs";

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

const raw = JSON.parse(gunzipSync(readFileSync(new URL("../history/I/IDX_NSEI.json.gz", import.meta.url)))).bars;
const nifty = new Map((Array.isArray(raw) ? raw.map((r) => [r[0], r[4]]) : raw.t.map((t, i) => [t, raw.c[i]])).filter(([, c]) => c > 0).map(([t, c]) => [day(t), c]));
const calmDays = new Set([...nifty.keys()].sort().filter((d, i, a) => i >= 199 && nifty.get(d) > a.slice(i - 199, i + 1).reduce((s, x) => s + nifty.get(x), 0) / 200));
const S = new Map();
for (const [sym, b] of data) {
  if (sym.startsWith("IDX_") || /NIFTY|BEES|ETF/.test(sym)) continue;
  S.set(sym, { b, x: indicators(b), at: new Map(b.t.map((t, i) => [day(t), i])) });
}
const signal = ({ b, x }, i) => {
  if (!(calmDays.has(day(b.t[i])) && x.ok[i] && x.rsi2[i] < 5 && b.c[i] > x.sma200[i])) return false;
  let v = 0;
  for (let k = i - 19; k <= i; k++) v += b.c[k] * b.v[k];
  for (let k = i - 14; k <= i; k++) if (Math.abs(b.c[k] / b.c[k - 1] - 1) > 0.35) return false;
  return v / 20 >= 5e7;
};
function run(from, to) {
  const days = [...nifty.keys()].filter((d) => d >= from && d < to).sort();
  let cash = 1, equity = 1, peak = 1, dd = 0, nPeak = 0, nDd = 0, trades = 0, wins = 0, orders = [];
  const pos = new Map(), years = {};
  const sell = (sym, p, px) => { cash += p.qty * px * 0.9985; trades++; if (px * 0.9985 > p.entry * 1.0015) wins++; pos.delete(sym); };
  for (const d of days) {
    for (const [sym, p] of pos) {
      const s = S.get(sym), i = s.at.get(d);
      if (i == null) continue;
      if (p.out) sell(sym, p, s.b.o[i]);
      else if (s.b.l[i] <= p.stop) sell(sym, p, Math.min(s.b.o[i], p.stop));
    }
    for (const o of orders) {
      const s = S.get(o.sym), i = s.at.get(d), amount = Math.min(equity * 0.1, cash);
      if (i == null || pos.size >= 10 || amount < equity * 0.02) continue;
      const px = s.b.o[i];
      cash -= amount;
      pos.set(o.sym, { qty: amount / (px * 1.0015), entry: px, stop: px - 5 * o.atr, held: 0, last: px });
    }
    equity = cash;
    for (const [sym, p] of pos) {
      const s = S.get(sym), i = s.at.get(d);
      if (i != null) { p.last = s.b.c[i]; p.held++; if (s.b.c[i] > s.x.bbMid[i] || p.held >= 20) p.out = true; }
      equity += p.qty * p.last;
    }
    orders = [];
    for (const [sym, s] of S) { const i = s.at.get(d); if (i != null && !pos.has(sym) && signal(s, i)) orders.push({ sym, atr: s.x.atr14[i], r: s.x.rsi2[i] }); }
    orders.sort((a, b) => a.r - b.r);
    orders = orders.slice(0, 10 - pos.size);
    peak = Math.max(peak, equity); dd = Math.max(dd, 1 - equity / peak);
    const n = nifty.get(d); nPeak = Math.max(nPeak, n); nDd = Math.max(nDd, 1 - n / nPeak);
    const y = d.slice(0, 4);
    years[y] ??= { from: equity, nFrom: n };
    years[y].to = equity; years[y].nTo = n;
  }
  const span = (Date.parse(days.at(-1)) - Date.parse(days[0])) / 31557600000, pct = (v) => +(v * 100).toFixed(1);
  console.log(`\n${days[0]} to ${days.at(-1)} | strategy ${pct(equity ** (1 / span) - 1)}%/yr, worst fall ${pct(dd)}% | Nifty ${pct((nifty.get(days.at(-1)) / nifty.get(days[0])) ** (1 / span) - 1)}%/yr, worst fall ${pct(nDd)}% | trades ${trades}, win ${pct(wins / trades)}%`);
  console.log(Object.entries(years).map(([y, v]) => `${y}: ${pct(v.to / v.from - 1)} vs ${pct(v.nTo / v.nFrom - 1)}`).join(" | "));
}
run("2018-01-01", "2023-01-01");
run("2023-01-01", "2027-01-01");
