// Runs a historical portfolio simulation on the stored history and writes public/portfolio-sim.json.
// Env (all optional): RULE (strategy id, default pullback_uptrend), CAPITAL (default 1000000), MAX_POS (default 10),
//   RISK_PCT (default 1), MAX_STOCK_PCT (default 10), COST (round trip %, default 0.3), MIN_TURN_CR (default 2),
//   MAX_STOCKS (most liquid stocks to include, default 800).
// Needs history/ unpacked (python3 scripts/pack_history.py --unpack). Measured results only, not advice.
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { STRATEGIES } from "./strategy_core.mjs";
import { simulate, summarise, segmentsFrom, SIM_DEFAULTS } from "./portfolio_sim_core.mjs";

const ROOT = new URL("../", import.meta.url);
const env = process.env;
const ruleId = (env.RULE || "pullback_uptrend").trim();
const rule0 = STRATEGIES.find((s) => s.id === ruleId);
if (!rule0 || rule0.benchmark) { console.log("Unknown rule. Use one of: " + STRATEGIES.filter((s) => !s.benchmark).map((s) => s.id).join(", ")); process.exit(1); }
// ranking when more signals than slots: the strongest setup first
const RANK = {
  pullback_uptrend: (x, i) => -x.rsi2[i],               // lowest RSI(2) first
  rsi_reversion: (x, i) => -x.rsi14[i],                 // most oversold first
  breakout_20: (x, i) => x.c[i] / x.hh20[i] - 1,        // strongest breakout first
  bollinger_reversion: (x, i) => (x.bbLo[i] - x.c[i]) / x.bbLo[i],
};
const rule = { ...rule0, rank: RANK[ruleId] || (() => 0) };
const cfg = {
  capital: +(env.CAPITAL || SIM_DEFAULTS.capital), maxPositions: +(env.MAX_POS || 10),
  riskPct: +(env.RISK_PCT || 1), maxStockPct: +(env.MAX_STOCK_PCT || 10),
  costPct: Number.isFinite(+env.COST) && env.COST !== "" ? +env.COST : 0.3,
  minTurnoverRs: +(env.MIN_TURN_CR || 2) * 1e7,
};
const MAX_STOCKS = +(env.MAX_STOCKS || 800);

function listFiles(dir, acc = []) {
  if (!existsSync(dir)) return acc;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) { if (!/^(bhav|daily)$/i.test(e.name)) listFiles(new URL(e.name + "/", dir), acc); }
    else if (e.name.endsWith(".json.gz")) acc.push(new URL(e.name, dir).pathname);
  }
  return acc;
}
const readBars = (file) => {
  try {
    const j = JSON.parse(gunzipSync(readFileSync(file)).toString());
    const b = j.bars; if (!b || !b.c || b.c.length < 300) return null;
    return { sym: String(j.sym || "").toUpperCase(), t: b.t, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v || b.c.map(() => 0) };
  } catch (e) { return null; }
};

// universe: the most liquid stocks by average turnover over their history, to keep memory reasonable
const raw = listFiles(new URL("history/", ROOT)).filter((f) => !/IDX_/.test(f)).map(readBars).filter(Boolean);
const liq = raw.map((b) => { let tt = 0; for (let i = 0; i < b.c.length; i++) tt += b.c[i] * b.v[i]; return { b, avg: tt / b.c.length }; }).sort((a, b) => b.avg - a.avg).slice(0, MAX_STOCKS);
const stocks = liq.flatMap(({ b }) => segmentsFrom(b.sym, b));

// Nifty for the benchmark
const nRaw = readBars(new URL("history/I/IDX_NSEI.json.gz", ROOT).pathname);
const nifty = new Map();
if (nRaw) nRaw.t.forEach((ts, i) => nifty.set(new Date(ts * 1000 + 19800000).toISOString().slice(0, 10), nRaw.c[i]));

const res = simulate(stocks, rule, cfg);
const sum = summarise(res, nifty);
const byYear = {};
for (const tr of res.trades) { const y = tr.exitDay.slice(0, 4); (byYear[y] ||= []).push(tr.netPct); }
const years = Object.entries(byYear).sort(([a], [b]) => a.localeCompare(b)).map(([y, v]) => ({ year: y, trades: v.length, winRatePct: +(v.filter((x) => x > 0).length / v.length * 100).toFixed(1), avgNetPct: +(v.reduce((a, x) => a + x, 0) / v.length).toFixed(2) }));
const curve = res.curve.filter((_, i, a) => i % 5 === 0 || i === a.length - 1);
const out = {
  at: new Date().toISOString(),
  rule: { id: rule.id, name: rule.name, stopAtr: rule.stopAtr || null, maxHold: rule.maxHold || null },
  config: cfg, universe: { stocks: liq.length, segments: stocks.length },
  summary: sum, years, curve,
  trades: res.trades.slice(-200).reverse(),
  note: "Historical simulation of one account: fixed capital, limited positions, risk-based sizing, stops and time limits, after costs. Signals use the close, fills use the next open. It ignores taxes, slippage beyond the cost estimate, and any future change in rules. Not advice.",
};
mkdirSync(new URL("public/", ROOT), { recursive: true });
writeFileSync(new URL("public/portfolio-sim.json", ROOT), JSON.stringify(out));
console.log(`rule ${rule.id}: ${res.trades.length} trades, final ${sum ? sum.totalReturnPct : "-"}% over ${sum ? sum.years : "-"} years, CAGR ${sum ? sum.cagrPct : "-"}%, max drawdown ${sum ? sum.maxDrawdownPct : "-"}%`);
