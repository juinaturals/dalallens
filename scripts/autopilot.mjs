// Nightly: pick 20 stocks, run the rules, keep one forward-only paper account in public/autopilot.json.
import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";
import { STRATEGIES, indicators, runStrategy, splitTrades, statsOf } from "./strategy_core.mjs";

const RULES = STRATEGIES.filter((s) => !s.benchmark);
const START = 1000000, MAX_POS = 10, RISK = 0.01, MAX_WEIGHT = 0.1, SIDE = 0.0015;
export const day = (t) => new Date((t + 19800) * 1000).toISOString().slice(0, 10);

export function pick(data, meta, asOf, n = 20) {
  const rows = [];
  for (const [sym, b] of data) {
    const m = meta.get(sym), L = b.c.length - 1;
    if (!m || L < 500 || day(b.t[L]) !== asOf || b.c[L] < 50 || !(m.mcap >= 5e10)) continue;
    const tv = b.c.slice(-60).map((c, i) => c * b.v[L - 59 + i]).sort((p, q) => p - q)[30];
    if (tv < 2e8) continue;
    rows.push({ sym, mcap: m.mcap, tv, mom: b.c[L] / b.c[L - 126] - 1, quality: m.scores?.total ?? 0 });
  }
  const W = { mcap: 0.25, tv: 0.25, mom: 0.3, quality: 0.2 };
  for (const [k, w] of Object.entries(W)) [...rows].sort((p, q) => p[k] - q[k]).forEach((r, i) => (r.score = (r.score || 0) + (w * 100 * i) / Math.max(1, rows.length - 1)));
  return rows.sort((p, q) => q.score - p.score).slice(0, n);
}

export function step(state, data, meta, asOf, fresh) {
  const s = state || { since: asOf, date: "", cash: START, pos: [], orders: [], closed: [], curve: [] };
  if (asOf <= s.date) return s;
  const sell = (p, px, date, reason) => {
    s.cash += p.qty * px * (1 - SIDE);
    s.closed.push({ sym: p.sym, rule: p.rule, qty: p.qty, entry: p.entry, entryDate: p.entryDate, exit: px, exitDate: date, reason, pl: p.qty * (px * (1 - SIDE) - p.entry * (1 + SIDE)) });
  };
  // 1. replay every new bar for pending buys and open positions
  const items = [...s.pos, ...s.orders];
  s.pos = []; s.orders = [];
  for (let p of items) {
    const b = data.get(p.sym), S = RULES.find((r) => r.id === p.rule);
    const at = b ? b.t.findIndex((t) => day(t) === p.refDate) : -1;
    if (at < 0) { (p.entry ? s.pos : s.orders).push(p); continue; }
    // splits and bonuses: history is re-adjusted, so rescale stored prices
    const f = b.c[at] / p.refClose;
    if (Math.abs(f - 1) > 0.02) p = { ...p, refClose: b.c[at], atr: p.atr * f, ...(p.entry && { entry: p.entry * f, stop: p.stop * f, qty: Math.round(p.qty / f) }) };
    const x = indicators(b);
    let gone = false;
    for (let i = at + 1; i < b.c.length && !gone; i++) {
      const d = day(b.t[i]);
      if (d <= s.date) continue;
      if (!p.entry) {
        const stop = b.o[i] - S.stopAtr * p.atr;
        const qty = Math.floor(Math.min((p.equity * RISK) / (b.o[i] - stop), (p.equity * MAX_WEIGHT) / b.o[i], s.cash / (b.o[i] * (1 + SIDE))));
        if (qty < 1) { gone = true; break; }
        s.cash -= qty * b.o[i] * (1 + SIDE);
        p = { ...p, qty, entry: b.o[i], entryDate: d, stop };
      } else if (p.sellNext) { sell(p, b.o[i], d, p.sellNext); gone = true; break; }
      if (b.l[i] <= p.stop) { sell(p, Math.min(b.o[i], p.stop), d, "stop"); gone = true; break; }
      const held = i - b.t.findIndex((t) => day(t) === p.entryDate) + 1;
      if (S.maxHold && held >= S.maxHold) p.sellNext = "time";
      else if (S.exit(x, i)) p.sellNext = "signal";
    }
    if (!gone) { p.last = b.c.at(-1); (p.entry ? s.pos : s.orders).push(p); }
  }
  // 2. today's list and new orders
  const equity = s.cash + s.pos.reduce((a, p) => a + p.qty * (p.last ?? p.entry), 0);
  s.top = pick(data, meta, asOf).map((r) => {
    const b = data.get(r.sym), x = indicators(b), L = b.c.length - 1;
    const rec = RULES.map((S) => ({ S, st: statsOf(splitTrades(runStrategy(b, S, 0.3, x), b).is), oos: statsOf(splitTrades(runStrategy(b, S, 0.3, x), b).oos) }));
    const armed = rec.filter((e) => x.ok[L] && e.S.entry(x, L) && e.st.n >= 8 && e.st.avgPct > 0).sort((p, q) => q.st.avgPct - p.st.avgPct)[0];
    const held = [...s.pos, ...s.orders].some((p) => p.sym === r.sym);
    if (armed && fresh && !held && s.pos.length + s.orders.length < MAX_POS)
      s.orders.push({ sym: r.sym, rule: armed.S.id, refDate: asOf, refClose: b.c[L], atr: x.atr14[L], equity });
    return { ...r, close: b.c[L], signal: armed?.S.name ?? null, oosAvg: armed?.oos.avgPct ?? null, oosN: armed?.oos.n ?? null };
  });
  s.date = asOf; s.equity = equity; s.fresh = fresh; s.startCash = START;
  s.curve.push({ d: asOf, v: Math.round(equity) });
  return s;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = new URL("../", import.meta.url), out = new URL("public/autopilot.json", root);
  const meta = new Map(JSON.parse(readFileSync(new URL("public/data-list.json", root))).stocks.map((m) => [m.symbol, m]));
  const data = new Map();
  const walk = (dir) => { for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) { if (!/^(bhav|daily)$/i.test(e.name)) walk(new URL(e.name + "/", dir)); continue; }
    if (!e.name.endsWith(".json.gz")) continue;
    try {
      const j = JSON.parse(gunzipSync(readFileSync(new URL(e.name, dir))));
      if (!meta.has(j.sym) || !j.bars) continue;
      const B = Array.isArray(j.bars) ? Object.fromEntries(["t", "o", "h", "l", "c", "v"].map((k, i) => [k, j.bars.map((r) => r[i])])) : j.bars;
      const keep = B.c.map((_, i) => i).filter((i) => B.o[i] > 0 && B.h[i] > 0 && B.l[i] > 0 && B.c[i] > 0);
      data.set(j.sym, Object.fromEntries(["t", "o", "h", "l", "c", "v"].map((k) => [k, keep.map((i) => (B[k] || B.c)[i])])));
    } catch (err) { console.log("skipped", e.name, err.message); }
  } };
  walk(new URL("history/", root));
  // refresh large companies from Yahoo (same source as the portal); stored history is the fallback
  const now = new Date(Date.now() + 19800000);
  let got = 0;
  for (const [sym, m] of meta) {
    if (!(m.mcap >= 5e10)) continue;
    try {
      const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}.NS?range=10y&interval=1d`, { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(15000) });
      const x = (await r.json()).chart.result[0], q = x.indicators.quote[0];
      let rows = x.timestamp.map((t, i) => [t, q.open[i], q.high[i], q.low[i], q.close[i], q.volume[i] || 0]).filter((v) => v.slice(1, 5).every((n) => n > 0));
      if (rows.length && day(rows.at(-1)[0]) === now.toISOString().slice(0, 10) && now.getUTCHours() < 16) rows = rows.slice(0, -1);
      if (rows.length) { data.set(sym, Object.fromEntries(["t", "o", "h", "l", "c", "v"].map((k, i) => [k, rows.map((v) => v[i])]))); got++; }
    } catch (err) { /* keep stored history */ }
    await new Promise((res) => setTimeout(res, 250));
  }
  console.log("refreshed from Yahoo:", got);
  // market date = the latest date that at least 100 stocks share
  const count = {};
  for (const b of data.values()) { const d = day(b.t.at(-1)); count[d] = (count[d] || 0) + 1; }
  const asOf = Object.keys(count).filter((d) => count[d] >= 100).sort().at(-1);
  if (!asOf) throw new Error("No usable price history");
  const fresh = (Date.now() - Date.parse(asOf)) / 864e5 <= 4;
  const s = step(existsSync(out) ? JSON.parse(readFileSync(out)) : null, data, meta, asOf, fresh);
  writeFileSync(out, JSON.stringify(s));
  console.log("autopilot", asOf, "fresh", fresh, "top", s.top?.length, "orders", s.orders.length, "positions", s.pos.length);
}
