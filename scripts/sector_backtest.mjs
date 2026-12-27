// How sector quadrants did afterwards, from stored history. Writes public/sector-backtest.json.
// Run: python3 scripts/pack_history.py --unpack && node scripts/sector_backtest.mjs
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { join } from "node:path";
const root = new URL("../", import.meta.url).pathname;
const week = (t) => Math.floor(((t + 19800) / 86400 + 3) / 7);
const read = (f) => { try { return JSON.parse(gunzipSync(readFileSync(f))); } catch { return null; } };
const files = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? (/^(bhav|daily)$/i.test(e.name) ? [] : files(join(d, e.name))) : e.name.endsWith(".json.gz") ? [join(d, e.name)] : []);
const sectorOf = new Map(JSON.parse(readFileSync(root + "public/data-list.json")).stocks.map((s) => [s.symbol, s.sector]));
const weekly = (b) => { const m = new Map(); b.t.forEach((t, i) => b.c[i] > 0 && m.set(week(t), { c: b.c[i], v: b.v ? b.v[i] * b.c[i] : 0 })); return m; };
const nifty = weekly(read(root + "history/I/IDX_NSEI.json.gz").bars), weeks = [...nifty.keys()].sort((a, b) => a - b);
const sum = new Map();                       // sector -> per week [total return, count]
for (const f of files(root + "history")) {
  if (/IDX_/.test(f)) continue;
  const j = read(f), sec = j && sectorOf.get(String(j.sym).toUpperCase());
  if (!sec || sec === "Other" || !j.bars) continue;
  const w = weekly(j.bars);
  if (!sum.has(sec)) sum.set(sec, weeks.map(() => [0, 0]));
  for (let i = 1; i < weeks.length; i++) {
    const a = w.get(weeks[i - 1]), b = w.get(weeks[i]);
    if (!a || !b || a.v < 2e6) continue;     // thinly traded at that time (daily turnover under Rs 20 lakh)
    const r = b.c / a.c - 1;
    if (Math.abs(r) > 0.6) continue;         // likely a split or bonus
    const x = sum.get(sec)[i]; x[0] += r; x[1]++;
  }
}
const lvl = new Map([...sum].map(([s, a]) => { let l = 1; return [s, a.map(([r, n]) => (l *= 1 + (n >= 5 ? r / n : 0)))]; }));
const first = Math.max(30, weeks.findIndex((_, i) => [...sum.values()].filter((a) => a[i][1] >= 5).length >= 8) + 26);
const out = { at: new Date().toISOString(), costPct: 0.4, horizons: {} };
for (const [label, h] of [["1 month", 4], ["3 months", 13], ["6 months", 26]]) {
  const got = {};
  for (let i = first; i + h < weeks.length; i += 4) {
    const rel = (k) => { const v = [...lvl].map(([s, l]) => [s, l[k] / l[i - 25]]); const m = v.reduce((p, x) => p + x[1], 0) / v.length; return new Map(v.map(([s, x]) => [s, x / m])); };
    const now = rel(i), before = rel(i - 4), nf = (nifty.get(weeks[i + h]).c / nifty.get(weeks[i]).c - 1) * 100;
    for (const [s, l] of lvl) {
      const x = now.get(s) - 1, y = now.get(s) - before.get(s), q = x >= 0 ? (y >= 0 ? "Leading" : "Weakening") : y >= 0 ? "Improving" : "Lagging";
      (got[q] ||= []).push((l[i + h] / l[i] - 1) * 100 - out.costPct - nf);
    }
  }
  out.horizons[label] = Object.fromEntries(Object.entries(got).map(([q, a]) => [q, { n: a.length, avg: +(a.reduce((p, x) => p + x, 0) / a.length).toFixed(2), beat: Math.round((a.filter((x) => x > 0).length / a.length) * 100), worst: +Math.min(...a).toFixed(1) }]));
}
const day = (w) => new Date((w * 7 - 3) * 86400000).toISOString().slice(0, 10);
out.from = day(weeks[first]); out.to = day(weeks.at(-1));
writeFileSync(root + "public/sector-backtest.json", JSON.stringify(out));
console.log(JSON.stringify(out));
