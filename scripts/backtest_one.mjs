// Manual backtest on the stored history, for chosen stocks, rules and dates. Writes public/backtest-run.json.
// Run from GitHub Actions ("Backtest on history", Run workflow) or locally after unpacking history.
// Env: SYMBOLS (comma list, or ALL for the first 300 stocks), RULES (comma list of rule ids, or all),
//      FROM and TO (YYYY-MM-DD, optional), COST (round-trip percent, default 0.3).
import { writeFileSync, mkdirSync } from "node:fs";
import { STRATEGIES, indicators, runStrategy, statsOf, equityOf, splitTrades, gradeOf, benchmarkOOS, COST_PCT, OOS_START } from "./strategy_core.mjs";
import { readBars, listFiles, sliceDates } from "./history_io.mjs";

const ROOT = new URL("../", import.meta.url);
const clean = (s) => String(s || "").trim();
const want = clean(process.env.SYMBOLS || "RELIANCE,TCS").toUpperCase();
const ruleIn = clean(process.env.RULES || "all").toLowerCase();
const FROM = /^\d{4}-\d{2}-\d{2}$/.test(clean(process.env.FROM)) ? clean(process.env.FROM) : "";
const TO = /^\d{4}-\d{2}-\d{2}$/.test(clean(process.env.TO)) ? clean(process.env.TO) : "";
const COST = Number.isFinite(Number(process.env.COST)) && Number(process.env.COST) >= 0 && Number(process.env.COST) <= 2 ? Number(process.env.COST) : COST_PCT;
const rules = ruleIn === "all" ? STRATEGIES : STRATEGIES.filter((s) => ruleIn.split(",").map((x) => x.trim()).includes(s.id));
if (!rules.length) { console.log("No matching rule. Use: " + STRATEGIES.map((s) => s.id).join(", ")); process.exit(1); }

const all = listFiles(new URL("history/", ROOT)).map((f) => readBars(f)).filter(Boolean);
const pickSyms = want === "ALL" ? null : new Set(want.split(/[,\s]+/).filter((s) => /^[A-Z0-9&.-]{1,20}$/.test(s)).slice(0, 50));
const chosen = (pickSyms ? all.filter((b) => pickSyms.has(b.sym)) : all.slice(0, 300));
if (!chosen.length) { console.log("No stocks found for: " + want); process.exit(1); }

const perRule = {};
const perStock = [];
for (const raw of chosen) {
  const b = sliceDates(raw, FROM, TO);
  if (b.c.length < 400) continue;
  const x = indicators(b);
  for (const S of rules) {
    const tr = runStrategy(b, S, COST, x);
    const sp = S.benchmark ? { is: tr, oos: benchmarkOOS(b) } : splitTrades(tr, b);
    const r = (perRule[S.id] ||= { name: S.name, is: [], oos: [], full: [], trades: [], stocks: 0 });
    r.is.push(...sp.is); r.oos.push(...sp.oos); r.full.push(...tr); r.stocks++;
    r.trades.push(...tr.map((t) => ({ sym: b.sym, entry: new Date(t.entryT * 1000 + 19800000).toISOString().slice(0, 10), exit: new Date(t.exitT * 1000 + 19800000).toISOString().slice(0, 10), entryPx: +t.entryPx.toFixed(2), exitPx: +t.exitPx.toFixed(2), netPct: +t.net.toFixed(2), days: t.days, reason: t.reason })));
    if (chosen.length <= 5) perStock.push({ sym: b.sym, rule: S.id, ...equityOf(tr, b) });
  }
}

if (!Object.keys(perRule).length) { console.log("No stock has at least 400 trading days in " + (FROM || "the start") + " to " + (TO || "the latest") + ". Widen the dates or pick other stocks."); process.exit(1); }
const out = { at: new Date().toISOString(), request: { symbols: want, rules: rules.map((s) => s.id), from: FROM || "start", to: TO || "latest", costPct: COST, outOfSampleFrom: OOS_START }, stocksTested: chosen.length, rules: {}, perStock,
  disclaimer: "Measured results of fixed rules on past prices, after costs. Past results do not predict future results. Educational only, not investment advice." };
for (const S of rules) {
  const r = perRule[S.id]; if (!r) continue;
  const is = statsOf(r.is), oos = statsOf(r.oos), all2 = statsOf(r.full);   // each trade counted once
  const eq = equityOf(r.full.slice().sort((a, b) => a.entryI - b.entryI), { t: [0, 1] });
  out.rules[S.id] = { name: r.name, stocks: r.stocks, allPeriod: all2, inSample: is, outOfSample: oos, grade: S.benchmark ? "Benchmark" : gradeOf(is, oos, 1), totalPct: eq.total, maxDDPct: eq.maxDD, recentTrades: r.trades.sort((a, b) => (a.exit < b.exit ? 1 : -1)).slice(0, 200) };
}
mkdirSync(new URL("public/", ROOT), { recursive: true });
writeFileSync(new URL("public/backtest-run.json", ROOT), JSON.stringify(out, null, 1));
console.log(`tested ${Object.values(perRule)[0].stocks} stocks, rules ${rules.map((s) => s.id).join(", ")}, costs ${COST}%`);
for (const [id, r] of Object.entries(out.rules)) console.log(`${id.padEnd(22)} trades ${r.allPeriod.n}  win ${r.allPeriod.winRate}  avg ${r.allPeriod.avgPct}%  OOS avg ${r.outOfSample.avgPct}%  max DD ${r.maxDDPct}%  | ${r.grade}`);
