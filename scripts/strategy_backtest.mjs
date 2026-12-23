// Runs every rule on every stock in the history folder. Writes two files:
//   public/strategy-backtest.json  per rule: in-sample and out-of-sample results, grade, and the stock ranking.
//                                  Stocks are picked with the in-sample period only, then judged out of sample.
//   public/strategy-states.json    stocks where a rule's entry condition is met at the latest close, with that stock's record for the rule.
// Run: node scripts/strategy_backtest.mjs     (needs history/ unpacked: python3 scripts/pack_history.py --unpack)
// Measured results only. Not a list of trades to make.
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
// Forward test: every condition met at a close is logged, then graded on the next open to the close 1 and 5 sessions later.
import { gunzipSync } from "node:zlib";
import { STRATEGIES, indicators, runStrategy, statsOf, equityOf, splitTrades, gradeOf, benchmarkOOS, currentStates, rankByIS, selectedCheck, COST_PCT, OOS_START } from "./strategy_core.mjs";

const ROOT = new URL("../", import.meta.url);
const HIST = new URL("history/", ROOT), OUT_BT = new URL("public/strategy-backtest.json", ROOT), OUT_ST = new URL("public/strategy-states.json", ROOT);
const MIN_BARS = 400, MIN_IS_STOCK = 8, PRIOR_K = 20, TOP = 25;

function readBars(file) {
  try {
    const j = JSON.parse(gunzipSync(readFileSync(file)).toString());
    const B = j.bars; if (!B) return null;
    const b = Array.isArray(B)
      ? { t: B.map((r) => r[0]), o: B.map((r) => r[1]), h: B.map((r) => r[2]), l: B.map((r) => r[3]), c: B.map((r) => r[4]), v: B.map((r) => r[5]) }
      : B;
    const keep = b.c.map((_, i) => i).filter((i) => b.c[i] > 0 && b.o[i] > 0 && b.h[i] > 0 && b.l[i] > 0);
    const pick = (a) => keep.map((i) => a[i]);
    const out = { sym: j.sym, t: pick(b.t), o: pick(b.o), h: pick(b.h), l: pick(b.l), c: pick(b.c), v: pick(b.v || b.c) };
    return out.c.length >= MIN_BARS ? out : null;
  } catch (e) { return null; }
}
function listFiles(dir, acc = []) {
  if (!existsSync(dir)) return acc;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) { if (!/^(bhav|daily)$/i.test(e.name)) listFiles(new URL(e.name + "/", dir), acc); }
    else if (e.name.endsWith(".json.gz")) acc.push(new URL(e.name, dir).pathname);
  }
  return acc;
}

const files = listFiles(HIST);
if (!files.length) { console.log("No history files found in history/. Nothing to test."); process.exit(0); }

const FWD = new URL("public/forward-log.json", ROOT);
const fwd0 = existsSync(FWD) ? JSON.parse(readFileSync(FWD)) : {};
const fwd = { totals: fwd0.totals || {}, pending: fwd0.pending || [], recent: fwd0.recent || [] };
const pendingKeys = new Set(fwd.pending.map((e) => e.s + "|" + e.r + "|" + e.d));
const pendingBySym = new Map();
for (const e of fwd.pending) { if (!pendingBySym.has(e.s)) pendingBySym.set(e.s, []); pendingBySym.get(e.s).push(e); }
const dayOf = (ts) => new Date(ts * 1000 + 19800000).toISOString().slice(0, 10);
const addSummary = (rule, h, net) => {
  const k = (fwd.totals[rule] ||= {}), o = (k["h" + h] ||= { n: 0, wins: 0, sum: 0 });
  o.n++; o.sum += net; if (net > 0) o.wins++;
};
const newPending = [];

const perRule = {};      // id -> { is, oos, byStock: [{ sym, is, oos, equity }] }
const states = [];       // stocks with at least one condition met at the latest close
let stocks = 0, skipped = 0, latest = "";
for (const f of files) {
  const b = readBars(f);
  if (!b) { skipped++; continue; }
  stocks++;
  const x = indicators(b);                       // computed once per stock, shared by every rule
  for (const S of STRATEGIES) {
    const tr = runStrategy(b, S, COST_PCT, x);
    const sp = S.benchmark ? { is: tr, oos: benchmarkOOS(b) } : splitTrades(tr, b);
    const r = (perRule[S.id] ||= { is: [], oos: [], byStock: [] });
    r.is.push(...sp.is); r.oos.push(...sp.oos);
    r.byStock.push({ sym: b.sym, is: statsOf(sp.is), oos: statsOf(sp.oos), equity: equityOf(tr, b) });
  }
  // grade earlier logged conditions for this stock on the bars that now exist
  const pend = pendingBySym.get(b.sym);
  if (pend && pend.length) {
    const idxOf = new Map(b.t.map((ts, i) => [dayOf(ts), i]));
    for (const e of pend) {
      const i = idxOf.get(e.d); if (i === undefined || i + 1 >= b.c.length) continue;
      const entry = b.o[i + 1];
      for (const h of [1, 5]) {
        if (e.g[h] != null || i + h >= b.c.length) continue;
        const net = (b.c[i + h] / entry - 1) * 100 - COST_PCT;
        e.g[h] = +net.toFixed(2); addSummary(e.r, h, net);
      }
    }
  }
  const now = currentStates(b, STRATEGIES, x);
  if (now.date > latest) latest = now.date;   // epoch seconds; converted to a date below
  const dnow = dayOf(now.date);
  for (const id of now.armed) {
    const key = b.sym + "|" + id + "|" + dnow;
    if (pendingKeys.has(key)) continue;
    pendingKeys.add(key);
    newPending.push({ s: b.sym, r: id, d: dnow, c: +now.close.toFixed(2), g: { 1: null, 5: null } });
  }
  if (now.armed.length) {
    const ev = {};
    for (const id of now.armed) {
      const st = perRule[id].byStock[perRule[id].byStock.length - 1];
      ev[id] = { isN: st.is.n, isWinRate: st.is.winRate, oosN: st.oos.n, oosWinRate: st.oos.winRate, oosAvgPct: st.oos.avgPct };
    }
    states.push({ sym: b.sym, date: new Date(now.date * 1000).toISOString().slice(0, 10), close: +now.close.toFixed(2), armed: now.armed, evidence: ev });
  }
}
if (!stocks) { console.log("History files found, but none had enough usable bars."); process.exit(0); }

// Settle the forward log: entries fully graded move to "recent" (last 200). Entries older than 30 days without data are dropped.
const cutoff = latest ? dayOf(latest - 30 * 86400) : "";   // relative to the newest bar in the data, not the clock
const allPending = [...fwd.pending, ...newPending];
const stillPending = [];
for (const e of allPending) {
  if (e.g[1] != null && e.g[5] != null) fwd.recent.unshift(e);
  else if (e.d >= cutoff) stillPending.push(e);
}
fwd.recent = fwd.recent.slice(0, 200);
const fwdView = {};
for (const [rule, hs] of Object.entries(fwd.totals)) for (const [h, o] of Object.entries(hs)) {
  (fwdView[rule] ||= {})[h] = { n: o.n, winRate: o.n ? +(o.wins / o.n).toFixed(3) : null, avgPct: o.n ? +(o.sum / o.n).toFixed(2) : null };
}
writeFileSync(FWD, JSON.stringify({
  at: new Date().toISOString(),
  note: "Forward test. Each condition met at a close is logged, then graded: buy at the next open, sell at the close 1 session (h1) or 5 sessions (h5) later, after costs. This is the only test that uses prices after the rule was chosen. It needs weeks to mean anything.",
  summary: fwdView, totals: fwd.totals, pending: stillPending, recent: fwd.recent,
}));

const T = STRATEGIES.filter((s) => !s.benchmark).length;   // rules tested, for the significance correction
const benchOOS = statsOf(perRule.buy_hold ? perRule.buy_hold.oos : []);
const at = new Date().toISOString();
const asOf = latest ? new Date(latest * 1000).toISOString().slice(0, 10) : null;

const rules = STRATEGIES.map((S) => {
  const r = perRule[S.id] || { is: [], oos: [], byStock: [] };
  const is = statsOf(r.is), oos = statsOf(r.oos);
  const prior = is.winRate ?? 0.5;
  const ranked = rankByIS(r.byStock.map((s) => ({ sym: s.sym, is: s.is, oos: s.oos })), prior, PRIOR_K, MIN_IS_STOCK);
  const picked = ranked.slice(0, TOP);
  return {
    id: S.id, name: S.name, benchmark: !!S.benchmark,
    inSample: is, outOfSample: oos,
    grade: S.benchmark ? "Benchmark" : gradeOf(is, oos, T),
    vsBuyAndHoldOOS: S.benchmark || benchOOS.avgPct == null || oos.avgPct == null ? null : +(oos.avgPct - benchOOS.avgPct).toFixed(2),
    stocksWithTrades: r.byStock.filter((s) => s.is.n + s.oos.n > 0).length,
    selectionCheck: S.benchmark ? null : selectedCheck(r.byStock.map((s) => ({ oos: s.oos })), picked.map((p) => ({ oos: { avgPct: p.oosAvgPct } }))),
    pickedByInSample: picked,
  };
});

mkdirSync(new URL("public/", ROOT), { recursive: true });
writeFileSync(OUT_BT, JSON.stringify({
  at, stocks, skipped, costPct: COST_PCT, outOfSampleFrom: OOS_START, rulesTested: T, dataAsOf: asOf,
  method: "Stocks are ranked with the in-sample period only (shrunk win rate), then judged on the out-of-sample period. selectionCheck shows whether the picked stocks did better out of sample than all stocks. If the gap is near zero, the ranking carries no information.",
  significanceNote: "Pooled significance uses trades from many stocks that share market moves, so p-values are optimistic. Treat a grade as a filter, not proof.",
  rules,
  disclaimer: "Measured results of fixed rules on past prices, after costs. Past results do not predict future results. Educational only, not investment advice.",
}, null, 1));
writeFileSync(OUT_ST, JSON.stringify({
  at, dataAsOf: asOf,
  note: "A condition met at the latest close is not a trade call. A backtested trade would fill at the next open. The record next to it is history, not a forecast. Dates show how old each stock's data is.",
  disclaimer: "Educational only, not investment advice.",
  stocks: states.sort((a, b) => b.armed.length - a.armed.length || a.sym.localeCompare(b.sym)),
}));
console.log(`stocks tested ${stocks}, skipped ${skipped}, data as of ${asOf}, conditions met today: ${states.length} stocks`);
for (const r of rules) console.log(`${r.id.padEnd(22)} OOS n=${r.outOfSample.n} avg=${r.outOfSample.avgPct}% | ${r.grade} | pick gap ${r.selectionCheck ? r.selectionCheck.gapPct : "-"}%`);
