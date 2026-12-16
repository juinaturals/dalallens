// Tests for the Batch B backtest. Synthetic prices, no internet. Run: node test/test_portfolio_backtest.mjs
import { runBacktest, analyse, decide, tradable, marketOk, adjustBars, loadDelisted, DEFAULTS } from "../scripts/portfolio-backtest.mjs";
let fails = 0;
const ok = (name, cond, extra = "") => { if (!cond) fails++; console.log((cond ? "PASS " : "FAIL ") + name + (cond || !extra ? "" : "  [" + extra + "]")); };

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const T0 = Date.UTC(2014, 0, 1) / 1000;
function weekdays(n) { const out = []; let t = T0; while (out.length < n) { const d = new Date(t * 1000).getUTCDay(); if (d !== 0 && d !== 6) out.push(t); t += 86400; } return out; }
function series(seed, n, drift, vol, start = 100) {
  const r = rng(seed), t = weekdays(n), c = [start];
  for (let i = 1; i < n; i++) c.push(c[i - 1] * (1 + drift + (r() - 0.5) * 2 * vol));
  return { t, o: c.map((x, i) => (i ? c[i - 1] : x)), h: c.map((x) => x * 1.008), l: c.map((x) => x * 0.992), c, v: c.map(() => 1e6) };
}
const N = 1000;
const input = {
  stocks: { UPA: series(2, N, 0.0012, 0.012), UPB: series(3, N, 0.0009, 0.014), FLAT: series(4, N, 0, 0.012), DOWN: series(5, N, -0.0010, 0.012), NOISE: series(6, N, 0, 0.02) },
  bench: series(1, N, 0.0004, 0.01),
};

// 1. the rule itself, each branch
ok("held, weekly and monthly down -> SELL_ALL", decide({ held: true, dirs: { W: -1, M: -2 }, bear: "" }) === "SELL_ALL");
ok("held, weekly down and top grade A -> TRIM", decide({ held: true, dirs: { W: -1, M: 1 }, bear: "A" }) === "TRIM");
ok("held, weekly down but no top setup and monthly up -> HOLD", decide({ held: true, dirs: { W: -1, M: 1 }, bear: "" }) === "HOLD");
ok("held, both up -> HOLD", decide({ held: true, dirs: { W: 2, M: 2 }, bear: "" }) === "HOLD");
ok("not held, weekly and monthly up -> BUY", decide({ held: false, dirs: { W: 1, M: 1 }, bear: "" }) === "BUY");
ok("not held, weekly up but monthly flat -> no buy", decide({ held: false, dirs: { W: 1, M: 0 }, bear: "" }) === "NONE");

// 2. determinism
const a1 = runBacktest(input), a2 = runBacktest(input);
ok("same input gives the same result", JSON.stringify(a1.summary) === JSON.stringify(a2.summary) && a1.trades.count === a2.trades.count);

// 3. invariants
ok("equity stays positive", a1.equity.every((v) => v > 0));
ok("never more positions open than maxPositions", a1.maxConcurrent <= DEFAULTS.maxPositions);
ok("rules fired on real decisions", a1.ruleCounts.BUY + a1.ruleCounts.HOLD + a1.ruleCounts.NONE > 0, JSON.stringify(a1.ruleCounts));
ok("every trade has a non-negative holding period", a1.tradeLog.every((t) => t.days >= 0));

// 4. behaviour on known shapes
const up = { stocks: { UP: series(11, N, 0.0015, 0.008) }, bench: input.bench };
const ur = runBacktest(up);
ok("a steady uptrend is bought", ur.tradeLog.length > 0 || ur.ruleCounts.BUY > 0, JSON.stringify(ur.ruleCounts));
const dn = { stocks: { DN: series(12, N, -0.0025, 0.006) }, bench: input.bench };
const dr = runBacktest(dn);
const longHolds = dr.tradeLog.filter((t) => t.kind !== "OPEN" && t.days > 150);
ok("a steady downtrend is not held for long periods", longHolds.length === 0, "long holds=" + longHolds.length);

// 5. costs
const zero = runBacktest(input, { costMultiplier: 0 }), dbl = runBacktest(input, { costMultiplier: 2 });
ok("zero costs end higher than normal costs", zero.equity.at(-1) > a1.equity.at(-1), `${zero.equity.at(-1)} vs ${a1.equity.at(-1)}`);
ok("double costs end lower than normal costs", dbl.equity.at(-1) < a1.equity.at(-1));

// 6. no look-ahead: change every price and the benchmark after day K; history before K must not change
const K = 700, r = rng(99);
const pert = { stocks: {}, bench: { ...input.bench, c: input.bench.c.map((v, i) => (i <= K ? v : v * (0.4 + r() * 1.2))) } };
for (const s of Object.keys(input.stocks)) {
  const S = input.stocks[s], f = (x, i) => (i <= K ? x : x * (0.4 + r() * 1.2));
  pert.stocks[s] = { t: S.t, o: S.o.map(f), h: S.h.map(f), l: S.l.map(f), c: S.c.map(f), v: S.v };
}
const p1 = runBacktest(input), p2 = runBacktest(pert);
let same = true; for (let i = 0; i < K; i++) if (p1.equityFull[i] !== p2.equityFull[i]) { same = false; break; }
ok("equity before the change day is identical (no look-ahead)", same);
const before = (x) => x.tradeLog.filter((t) => t.kind !== "OPEN" && t.sellDate <= new Date(input.bench.t[K - 1] * 1000).toISOString().slice(0, 10));
ok("trades closed before the change day are identical", JSON.stringify(before(p1)) === JSON.stringify(before(p2)));

// 7. analyse() gives the full report
const rep = analyse(input);
ok("report has strategy, Nifty, equal-weight, split, cost sensitivity and rule counts",
  !!(rep.strategy && rep.nifty && rep.equalWeightHold && rep.outOfSampleSplit && rep.costSensitivity.length === 3 && rep.ruleCounts));
ok("report states what is not tested", rep.caveats.some((c) => c.includes("Only trend and chart rules are tested")));
ok("cost sensitivity is in order 0, 1, 2", rep.costSensitivity.map((x) => x.costMultiplier).join(",") === "0,1,2");

// Cost drag measured inside one run: exact and in the right direction.
{
  const zero = runBacktest(input, { costMultiplier: 0 }), one = runBacktest(input, { costMultiplier: 1 });
  ok("no costs: nothing is paid and the drag is zero", zero.costs.paidTotal === 0 && Math.abs(zero.costs.dragPts) < 1e-9, JSON.stringify(zero.costs));
  ok("costs: something is paid and the gross return beats the net return", one.costs.paidTotal > 0 && one.costs.dragPts > 0, JSON.stringify(one.costs));
  ok("gross CAGR is never below net CAGR", one.costs.grossCagrPct >= one.costs.netCagrPct);
}

// Guards
ok("trailing stop sells a held stock", decide({ held: true, dirs: { W: 2, M: 2 }, bear: "", offPeak: 0.3, stopPct: 25 }) === "SELL_ALL");
ok("a smaller fall is held", decide({ held: true, dirs: { W: 2, M: 2 }, bear: "", offPeak: 0.1, stopPct: 25 }) === "HOLD");
ok("cheap stock is not tradable", !tradable({ c: [5], v: [1e9] }, 0, DEFAULTS));
ok("thin stock is not tradable", !tradable({ c: [100], v: [10] }, 0, DEFAULTS));
ok("market filter blocks a falling index", !marketOk([110, 105, 90], 2) && marketOk([90, 100, 120], 2));

{ // split adjustment and delisting
  const a = adjustBars([["2020-01-01", 100, 100, 100, 100, 10], ["2020-01-02", 50, 50, 50, 50, 20], ["2020-01-03", 51, 51, 51, 51, 20]]);
  ok("a 1:2 split is adjusted", a.c[0] === 50 && a.v[0] === 20 && a.c[2] === 51, JSON.stringify(a.c));
  const S = series(2, N, 0.0012, 0.012), cut = 700, gone = { delisted: true };
  for (const k of "tohlcv") gone[k] = S[k].slice(0, cut);
  const r = runBacktest({ stocks: { GONE: gone }, bench: series(1, N, 0.001, 0.005) });
  ok("a delisted holding is sold, not carried forward", r.tradeLog.every((t) => t.kind !== "OPEN"), JSON.stringify(r.tradeLog.slice(-2)));
}

{ // delisted loader: renames joined, funds and listed companies left out
  const fs = await import("node:fs"), zlib = await import("node:zlib"), os = await import("node:os");
  const root = fs.mkdtempSync(os.tmpdir() + "/bh-"), index = {};
  const day = (i) => new Date(Date.UTC(2018, 0, 1) + i * 864e5).toISOString().slice(0, 10);
  const put = (sym, from, to, isin) => {
    fs.mkdirSync(`${root}/bhav/${sym[0]}`, { recursive: true });
    const bars = []; for (let i = from; i < to; i++) bars.push([day(i), 100, 101, 99, 100, 1000]);
    fs.writeFileSync(`${root}/bhav/${sym[0]}/${sym}.json.gz`, zlib.gzipSync(JSON.stringify({ bars })));
    index[sym] = { delisted: true, last: day(to - 1), isin };
  };
  put("OLDNAME", 0, 200, "INE111A01011"); put("NEWNAME", 200, 400, "INE111A01029"); put("GOLDFUND", 0, 400, "INF222B01011");
  put("WAS", 0, 400, "INE333C01011");
  fs.writeFileSync(`${root}/bhav_index.json`, JSON.stringify({ index }));
  const stocks = { WAS: {} }, info = await loadDelisted(stocks, root);
  ok("a rename is joined into one history", stocks.NEWNAME?.c.length === 400 && !stocks.OLDNAME, JSON.stringify(info));
  ok("funds and still-listed symbols are left out", !stocks.GOLDFUND && info.added === 1 && info.funds === 1);
  const up = adjustBars([["2020-01-01", 1, 1, 1, 1, 100], ["2020-01-02", 10, 10, 10, 10, 10]]);
  ok("an unexplained tenfold jump earns nothing", up.c[0] === up.c[1], JSON.stringify(up.c));
  for (const x of Object.values(index)) delete x.isin;
  fs.writeFileSync(`${root}/bhav_index.json`, JSON.stringify({ index }));
  ok("old files without company IDs are not used", (await loadDelisted({}, root)).needsRefetch);
}

console.log(fails ? `\n${fails} failure(s)` : "\nAll Batch B backtest checks passed.");
process.exitCode = fails ? 1 : 0;
