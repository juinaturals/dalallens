// Offline tests for the strategy backtester. Run: node test/test_strategy_core.mjs
import assert from "node:assert/strict";
import { STRATEGIES, runStrategy, indicators, wilson, erf, meanP, statsOf, equityOf, splitTrades, gradeOf, COST_PCT, rankByIS, selectedCheck, currentStates } from "../scripts/strategy_core.mjs";

// deterministic price path so every run is the same
let seed = 42; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
function bars(n, drift = 0, vol = 0.012, start = 100) {
  const t = [], o = [], h = [], l = [], c = []; let p = start;
  for (let i = 0; i < n; i++) {
    const open = p, close = p * (1 + drift + vol * (rnd() * 2 - 1));
    t.push(1600000000 + i * 86400); o.push(open); c.push(close);
    h.push(Math.max(open, close) * (1 + vol * rnd() * 0.5)); l.push(Math.min(open, close) * (1 - vol * rnd() * 0.5));
    p = close;
  }
  return { t, o, h, l, c, v: t.map(() => 1e6) };
}

// ---- statistics ----
const w = wilson(60, 100);
assert.ok(Math.abs(w.lo - 0.502) < 0.01 && Math.abs(w.hi - 0.693) < 0.01, JSON.stringify(w));
assert.ok(wilson(6, 10).lo < 0.4, "10 trades give a wide range");
assert.ok(Math.abs(erf(0)) < 1e-6 && Math.abs(erf(1) - 0.8427) < 1e-3);
assert.ok(meanP(Array.from({ length: 100 }, () => 1 + (rnd() - 0.5) * 0.1)) < 0.001);
assert.ok(meanP(Array.from({ length: 200 }, () => (rnd() - 0.5) * 4)) > 0.05, "pure noise should not look significant");

// ---- engine: no look-ahead, fills, stops and time exits ----
const B = bars(400);
const at = (i) => ({ id: "t", name: "t", entry: (x, k) => k === i, exit: () => false });
const ex = runStrategy(B, at(300));
assert.equal(ex.length, 1, "one trade");
assert.equal(ex[0].entryI, 301, "signal on day 300 fills on day 301");
assert.equal(ex[0].entryPx, B.o[301], "fill is the open of the next day");
assert.equal(ex[0].reason, "end", "open position is closed at the last close");

// stop: a crash through the stop fills at the stop or the open, whichever is lower
const C = bars(400); const x0 = indicators(C);
const stopS = { id: "s", name: "s", entry: (x, k) => k === 300, exit: () => false, stopAtr: 1 };
const sPx = C.o[301] - 1 * x0.atr14[300];
C.l[305] = sPx * 0.9; C.o[305] = Math.min(C.o[305], sPx * 0.95);   // crash below the stop with a gap
const st = runStrategy(C, stopS);
assert.equal(st[0].reason, "stop");
assert.ok(st[0].exitPx <= sPx + 1e-9, "stop never fills above the stop level");

// time exit: maxHold 3 closes three days after entry
const tm = runStrategy(bars(400), { id: "m", name: "m", entry: (x, k) => k === 300, exit: () => false, maxHold: 3 });
assert.equal(tm[0].reason, "time");
assert.equal(tm[0].days, 3);

// costs: buy and hold on an uptrend is positive, and the cost is taken once
const up = bars(600, 0.001, 0.0005);
const bh = runStrategy(up, STRATEGIES.find((s) => s.id === "buy_hold"));
assert.equal(bh.length, 1);
assert.ok(bh[0].net > 0, "uptrend buy and hold is positive");
assert.ok(Math.abs(bh[0].net - ((up.c[up.c.length - 1] / up.o[1] - 1) * 100 - COST_PCT)) < 1e-9, "cost charged once");

// trades never overlap, every result is a finite number, every strategy runs
for (const seedRun of [1, 2, 3]) {
  const R = bars(1200, 0.0003, 0.015);
  for (const S of STRATEGIES) {
    const tr = runStrategy(R, S);
    assert.ok(Array.isArray(tr));
    tr.forEach((t, k) => {
      assert.ok(Number.isFinite(t.net), S.id + " net is finite");
      if (k) assert.ok(t.entryI > tr[k - 1].exitI - 1, S.id + " trades do not overlap");
      assert.ok(t.exitI >= t.entryI);
    });
  }
}

// out-of-sample split: trades are assigned by entry date
const R2 = bars(1000, 0.0002, 0.01);
const tr2 = runStrategy(R2, STRATEGIES.find((s) => s.id === "golden_cross") || at(400));
const sp = splitTrades(tr2, R2);
assert.equal(sp.is.length + sp.oos.length, tr2.length);
assert.ok(sp.oos.every((t) => t.entryI >= Math.floor(R2.c.length * 0.7)));
assert.ok(sp.is.every((t) => t.entryI < Math.floor(R2.c.length * 0.7)));

// equity and stats do not crash on empty or small inputs
assert.equal(statsOf([]).n, 0);
assert.equal(equityOf([], R2).total, null);
assert.ok(equityOf([{ net: 10, entryT: 0 }, { net: -5 }], { t: [0, 31557600 * 2] }).total !== undefined);

// grading: too few trades, both periods working, and a single period
const good = (n) => ({ n, avgPct: 1.5, p: 0.001 });
assert.equal(gradeOf({ avgPct: 1 }, { n: 10, avgPct: 2, p: 0.001 }), "Too few out-of-sample trades");
assert.equal(gradeOf({ avgPct: 1 }, good(50), 1), "Works in both periods, significant after correction");
assert.equal(gradeOf({ avgPct: 1 }, { n: 50, avgPct: 1, p: 0.02 }, 10), "Works in both periods, not significant after correction");
assert.equal(gradeOf({ avgPct: -1 }, good(50), 1), "Works recently, not in the older data");
assert.equal(gradeOf({ avgPct: 1 }, { n: 50, avgPct: -1, p: 0.5 }, 1), "Did not work out of sample");

// ---- batch 2: shared indicators give the same trades ----
const SH = bars(900, 0.0003, 0.012), xs = indicators(SH);
for (const S of STRATEGIES) {
  const a = JSON.stringify(runStrategy(SH, S)), b2 = JSON.stringify(runStrategy(SH, S, COST_PCT, xs));
  assert.equal(a, b2, "shared indicators changed the result for " + S.id);
}

// ---- batch 2: ranking uses only the in-sample record ----
// A stock that was excellent in-sample and bad out of sample must rank above a stock that was average in-sample and good out of sample.
const mk = (n, win, avg) => ({ n, wins: Math.round(n * win), winRate: win, winLo: win - 0.1, avgPct: avg });
const ranked = rankByIS([
  { sym: "GOODIS_BADOOS", is: mk(30, 0.7, 2), oos: mk(20, 0.2, -3) },
  { sym: "AVGIS_GOODOOS", is: mk(30, 0.5, 0.1), oos: mk(20, 0.8, 4) },
  { sym: "TOOFEW", is: mk(3, 1, 9), oos: mk(20, 1, 9) },
], 0.5, 20, 8);
assert.equal(ranked[0].sym, "GOODIS_BADOOS", "ranking follows the in-sample record");
assert.ok(!ranked.some((r) => r.sym === "TOOFEW"), "too few in-sample trades is excluded");

// selection check: the picked stocks' out-of-sample average against everyone's
const all = [{ oos: { avgPct: 1 } }, { oos: { avgPct: -1 } }, { oos: { avgPct: 0 } }, { oos: { avgPct: 2 } }];
const picked = [{ oos: { avgPct: 2 } }, { oos: { avgPct: 1 } }];
const chk = selectedCheck(all, picked);
assert.equal(chk.pickedOOSAvgPct, 1.5);
assert.equal(chk.allOOSAvgPct, 0.5);
assert.equal(chk.gapPct, 1);
assert.equal(chk.pickedPositiveShare, 1);

// current state: armed only when the condition holds on the last bar and the warm-up is done
const CUR = bars(600, 0.0002, 0.01);
const cs = currentStates(CUR);
assert.equal(cs.date, CUR.t[CUR.t.length - 1]);
assert.ok(!cs.armed.includes("buy_hold"), "benchmark is never armed");
const forced = [{ id: "always", name: "a", entry: () => true, exit: () => false }];
assert.deepEqual(currentStates(CUR, forced).armed, ["always"]);
const never = [{ id: "never", name: "n", entry: () => false, exit: () => false }];
assert.deepEqual(currentStates(CUR, never).armed, []);
// a short history never arms anything (indicators are not warmed up)
assert.deepEqual(currentStates(bars(150), forced).armed, []);

console.log("ALL PASS");
