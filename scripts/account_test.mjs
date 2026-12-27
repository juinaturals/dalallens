// Every rule run as one account (10 slots of 10%, 0.25% cost and slippage a side) against Nifty 50. Writes public/rule-verdicts.json.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { load } from "./pit_data.mjs";
import { STRATEGIES, indicators, runStrategy } from "./strategy_core.mjs";
const day = (t) => new Date(t * 1000 + 19800000).toISOString().slice(0, 10), SIDE = 0.0025;
const raw = JSON.parse(gunzipSync(readFileSync(new URL("../history/I/IDX_NSEI.json.gz", import.meta.url)))).bars;
const N = (Array.isArray(raw) ? raw.map((r) => [day(r[0]), r[4]]) : raw.t.map((t, i) => [day(t), raw.c[i]])).filter(([, c]) => c > 0);
const calm = new Set();
let sum = 0;
N.forEach(([d, c], i) => { sum += c - (i >= 200 ? N[i - 200][1] : 0); if (i >= 199 && c > sum / 200) calm.add(d); });
// Nifty with dividends, if imported; otherwise the price index
const triFile = new URL("../history_nifty_tri.json", import.meta.url), tri = new Map(existsSync(triFile) ? JSON.parse(readFileSync(triFile)) : []);
const rules = [...STRATEGIES.filter((s) => !s.benchmark), { id: "quick_dip", name: "Quick dip with Nifty filter", entry: (x, i) => x.rsi2[i] < 5 && x.c[i] > x.sma200[i], exit: (x, i) => x.c[i] > x.bbMid[i], maxHold: 20, stopAtr: 5, nifty: true }];
const orders = rules.map(() => new Map()), { data } = load();
for (const b of data.values()) {
  if (b.c.length < 260) continue;
  const x = indicators(b), d = b.t.map(day), at = new Map(d.map((v, i) => [v, i]));
  let s = 0;
  const value = b.c.map((c, i) => { s += c * b.v[i] - (i >= 20 ? b.c[i - 20] * b.v[i - 20] : 0); return s / 20; });
  rules.forEach((S, k) => {
    const entry = (y, i) => i >= 20 && b.raw[i] >= 20 && value[i] >= 1e7 && (!S.nifty || calm.has(d[i])) && S.entry(y, i);
    for (const t of runStrategy(b, { ...S, entry }, 0.3, x)) {
      const i = t.entryI - 1, open = t.reason === "end";
      if (i < 0 || t.entryI >= b.c.length) continue;
      const list = orders[k].get(d[t.entryI]) || orders[k].set(d[t.entryI], []).get(d[t.entryI]);
      list.push({ b, at, entry: t.entryPx, exit: open && b.delisted ? t.exitPx * 0.5 : t.exitPx, out: open && !b.delisted ? "9999" : d[t.exitI] ?? d.at(-1), rank: /dip|pullback/.test(S.id) ? x.rsi2[i] : -value[i] });
    }
  });
}
function run(map, from, to) {
  const days = N.filter(([d]) => d >= from && d < to);
  let cash = 1, equity = 1, peak = 1, fall = 0, n = 0, wins = 0;
  const pos = [];
  for (const [d] of days) {
    const list = (map.get(d) || []).sort((p, q) => p.rank - q.rank);
    for (const o of list) {
      const amount = Math.min(equity * 0.1, cash);
      if (pos.length >= 10 || amount < equity * 0.02) break;
      cash -= amount;
      pos.push({ ...o, qty: amount / (o.entry * (1 + SIDE)), last: o.entry });
    }
    for (let k = pos.length - 1; k >= 0; k--) {
      const p = pos[k];
      if (p.out > d) continue;
      cash += p.qty * p.exit * (1 - SIDE);
      n++; if (p.exit * (1 - SIDE) > p.entry * (1 + SIDE)) wins++;
      pos.splice(k, 1);
    }
    equity = cash;
    for (const p of pos) { const i = p.at.get(d); if (i != null) p.last = p.b.c[i]; equity += p.qty * p.last; }
    peak = Math.max(peak, equity); fall = Math.max(fall, 1 - equity / peak);
  }
  const span = (Date.parse(days.at(-1)[0]) - Date.parse(days[0][0])) / 31557600000;
  const withDiv = days.every(([d], k) => k % 20 || tri.has(d)) && tri.size > 0;
  let last = withDiv ? tri.get(days[0][0]) : 0;
  const bench = days.map(([d, c]) => [d, withDiv ? (last = tri.get(d) ?? last) : c]);
  let np = 0, nf = 0;
  for (const [, c] of bench) { np = Math.max(np, c); nf = Math.max(nf, 1 - c / np); }
  const pct = (v) => +(v * 100).toFixed(1);
  return { from: days[0][0], to: days.at(-1)[0], perYear: pct(equity ** (1 / span) - 1), worstFall: pct(fall), win: n ? pct(wins / n) : null, trades: n, withDividends: withDiv, nifty: pct((bench.at(-1)[1] / bench[0][1]) ** (1 / span) - 1), niftyFall: pct(nf) };
}
const out = Object.fromEntries(rules.map((S, k) => {
  const periods = [run(orders[k], "2018-01-01", "2023-01-01"), run(orders[k], "2023-01-01", "2100-01-01")];
  const beat = periods.filter((p) => p.perYear > p.nifty).length;
  return [S.id, { name: S.name, verdict: ["Failed: trailed Nifty in both periods", "Mixed: beat Nifty in one period only", "Beat Nifty in both periods"][beat], periods }];
}));
writeFileSync(new URL("../public/rule-verdicts.json", import.meta.url), JSON.stringify({ at: new Date().toISOString(), rules: out }));
for (const r of Object.values(out)) console.log(r.name, "|", r.verdict, "|", r.periods.map((p) => `${p.perYear}% vs ${p.nifty}% fall ${p.worstFall} win ${p.win} n ${p.trades}`).join(" || "));
