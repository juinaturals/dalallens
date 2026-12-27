// Standard 12-1 month momentum: top 20 of the 300 most traded stocks, monthly; cash when Nifty is below its 200-day average.
// Settings were fixed before the first run. Costs 0.15% per side.
import { readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";

const SPLIT = "2023-01-01", day = (t) => new Date(t * 1000 + 19800000).toISOString().slice(0, 10);
// Point-in-time universe from the bhavcopy archive, delisted companies included. Prices there are raw,
// so a fall that opens near a standard split or bonus ratio is treated as one and earlier prices are scaled down.
const info = JSON.parse(readFileSync(new URL("../history/bhav_index.json", import.meta.url))).index;
const RATIOS = [4 / 3, 1.5, 2, 2.5, 3, 4, 5, 6, 10, 20];
const data = new Map();
let adjusted = 0;
for (const [sym, m] of Object.entries(info)) {
  if (!String(m.isin).startsWith("INE")) continue; // company shares only, no funds
  let j;
  try { j = JSON.parse(gunzipSync(readFileSync(new URL(`../history/bhav/${sym[0]}/${encodeURIComponent(sym)}.json.gz`, import.meta.url)))); } catch { continue; }
  const b = { d: j.bars.map((r) => r[0]), o: j.bars.map((r) => r[1]), c: j.bars.map((r) => r[4]), v: j.bars.map((r) => r[5]) };
  let f = 1;
  for (let i = b.c.length - 1; i > 0; i--) {
    const rawPrev = b.c[i - 1], rawOpen = b.o[i] * 1, scale = f;
    const gap = rawPrev / (rawOpen / 1);
    const ratio = gap > 1.3 ? RATIOS.find((r) => Math.abs(gap / r - 1) < 0.04) : null;
    b.o[i] /= scale; b.c[i] /= scale;
    if (ratio && b.c[i] * scale / rawPrev < 0.85) { f *= ratio; adjusted++; }
  }
  b.o[0] /= f; b.c[0] /= f;
  data.set(sym, b);
}
const raw = JSON.parse(gunzipSync(readFileSync(new URL("../history/I/IDX_NSEI.json.gz", import.meta.url)))).bars;
const nifty = new Map((Array.isArray(raw) ? raw.map((r) => [r[0], r[4]]) : raw.t.map((t, i) => [t, raw.c[i]])).filter(([, c]) => c > 0).map(([t, c]) => [day(t), c]));
let S = [];
const build = (survivorsOnly) => [...data].filter(([sym]) => !survivorsOnly || !info[sym].delisted).map(([sym, b]) => ({ sym, b, end: b.d.at(-1), at: new Map(b.d.map((d, i) => [d, i])) }));
const all = [...nifty.keys()].sort();
const calm = (d) => { const k = all.indexOf(d); return k >= 199 && nifty.get(d) > all.slice(k - 199, k + 1).reduce((a, x) => a + nifty.get(x), 0) / 200; };
function picks(d) {
  const rows = [];
  for (const s of S) {
    const i = s.at.get(d), { b } = s;
    if (i == null || i < 252) continue;
    let v = 0, bad = false;
    for (let k = i - 19; k <= i; k++) v += b.c[k] * b.v[k];
    for (let k = i - 251; k <= i; k++) if (Math.abs(b.c[k] / b.c[k - 1] - 1) > 0.35) { bad = true; break; }
    if (!bad) rows.push({ s, v, m: b.c[i - 21] / b.c[i - 252] });
  }
  return rows.sort((p, q) => q.v - p.v).slice(0, 300).sort((p, q) => q.m - p.m).slice(0, 20).map((r) => r.s);
}
function run(from, to) {
  const days = all.filter((d) => d >= from && d < to);
  let cash = 1, equity = 1, peak = 1, dd = 0, nPeak = 0, nDd = 0, next = null;
  const pos = new Map(), years = {};
  days.forEach((d, k) => {
    if (next) { // rebalance at today's open
      for (const [s, p] of pos) { const i = s.at.get(d); cash += p.qty * (i != null ? s.b.o[i] : s.end < d ? p.last * 0.5 : p.last) * 0.9985; }
      pos.clear();
      const slot = cash / 20;
      for (const s of next) { const i = s.at.get(d); if (i == null) continue; pos.set(s, { qty: slot / (s.b.o[i] * 1.0015), last: s.b.o[i] }); cash -= slot; }
      next = null;
    }
    equity = cash;
    for (const [s, p] of pos) { const i = s.at.get(d); if (i != null) p.last = s.b.c[i]; equity += p.qty * p.last; }
    if (k + 1 < days.length && days[k + 1].slice(0, 7) !== d.slice(0, 7)) next = calm(d) ? picks(d) : [];
    peak = Math.max(peak, equity); dd = Math.max(dd, 1 - equity / peak);
    const n = nifty.get(d); nPeak = Math.max(nPeak, n); nDd = Math.max(nDd, 1 - n / nPeak);
    const y = d.slice(0, 4);
    years[y] ??= { from: equity, nFrom: n };
    years[y].to = equity; years[y].nTo = n;
  });
  const span = (Date.parse(days.at(-1)) - Date.parse(days[0])) / 31557600000, pct = (v) => +(v * 100).toFixed(1);
  console.log(`\n${days[0]} to ${days.at(-1)} | strategy ${pct(equity ** (1 / span) - 1)}%/yr, worst fall ${pct(dd)}% | Nifty ${pct((nifty.get(days.at(-1)) / nifty.get(days[0])) ** (1 / span) - 1)}%/yr, worst fall ${pct(nDd)}%`);
  console.log(Object.entries(years).map(([y, v]) => `${y}: ${pct(v.to / v.from - 1)} vs ${pct(v.nTo / v.nFrom - 1)}`).join(" | "));
}
console.log("companies", data.size, "delisted", [...data.keys()].filter((k) => info[k].delisted).length, "split/bonus adjustments", adjusted);
for (const survivorsOnly of [false, true]) {
  S = build(survivorsOnly);
  console.log(survivorsOnly ? "\n=== same data, survivors only ===" : "\n=== delisted included ===");
  run("2018-01-01", "2023-01-01");
  run("2023-01-01", "2027-01-01");
}
