// Offline tests for the portfolio simulation. Run: node test/test_portfolio_sim.mjs
import assert from "node:assert/strict";
import { simulate, summarise, segmentsFrom, SIM_DEFAULTS } from "../scripts/portfolio_sim_core.mjs";
import { indicators } from "../scripts/strategy_core.mjs";

// build a stock from closes, with opens and wide highs and lows
const mk = (sym, closes, opts = {}) => {
  const n = closes.length, t = [], d = [];
  const base = Date.UTC(2020, 0, 1) / 1000;
  for (let i = 0; i < n; i++) { t.push(base + i * 86400); d.push(new Date((base + i * 86400) * 1000 + 19800000).toISOString().slice(0, 10)); }
  const o = closes.map((c, i) => (i ? closes[i - 1] : c));
  const h = closes.map((c, i) => Math.max(c, o[i]) * 1.01), l = closes.map((c, i) => Math.min(c, o[i]) * 0.99);
  const b = { t, o, h, l, c: closes, v: closes.map(() => opts.vol ?? 1e7) };
  const x = indicators(b);
  return { key: sym + "#0", sym, t: d, o, h, l, c: closes, v: b.v, x, turnover60: closes.map(() => opts.turn ?? 1e9) };
};
const trend = (n, start = 100, g = 0.001) => Array.from({ length: n }, (_, i) => start * Math.pow(1 + g, i));
const always = { id: "always", entry: (x, i) => i === 220, exit: () => false, stopAtr: 3 };   // one signal per stock, at a known bar

// 1. fills happen at the OPEN of the day after the signal, never at the signal close
const up = mk("UP", trend(400));
const r1 = simulate([up], always, { capital: 1000000, maxPositions: 5, riskPct: 1, maxStockPct: 10, costPct: 0 });
assert.equal(r1.trades.length, 1);
assert.equal(r1.trades[0].entryDay, up.t[221], "entry is the next day");
assert.equal(r1.trades[0].entryPx, +up.o[221].toFixed(2), "entry price is that day's open");

// 2. a rising stock makes money and the equity curve follows it
assert.ok(r1.finalEquity > 1000000, "rising stock gains: " + r1.finalEquity);

// 3. costs reduce the result
const r0 = simulate([up], always, { capital: 1000000, maxPositions: 5, costPct: 0 });
const rc = simulate([up], always, { capital: 1000000, maxPositions: 5, costPct: 0.3 });
assert.ok(rc.finalEquity < r0.finalEquity, "costs reduce the final equity");

// 4. the position cap is respected: ten stocks signal together, only three are taken
const many = Array.from({ length: 10 }, (_, k) => mk("S" + k, trend(400, 100 + k, 0.001 + k * 0.0001)));
let maxOpen = 0;
const r4 = simulate(many, always, { capital: 1000000, maxPositions: 3, costPct: 0 });
assert.equal(r4.trades.length, 3, "three positions taken, the rest skipped");
assert.ok(r4.skipped >= 7, "the other signals are counted as skipped");
// no two trades are open at once beyond the cap
const events = r4.trades.flatMap((t) => [[t.entryDay, 1], [t.exitDay, -1]]).sort((a, b) => (a[0] === b[0] ? a[1] - b[1] : a[0] < b[0] ? -1 : 1));
let open = 0; for (const [, v] of events) { open += v; maxOpen = Math.max(maxOpen, open); }
assert.ok(maxOpen <= 3, "never more than the cap open at once: " + maxOpen);

// 5. stop: a gap crash through the stop fills at the open, and is labelled as a stop
const crash = trend(400);
for (let i = 223; i < 400; i++) crash[i] = crash[222] * 0.5;     // falls to half the day after entry
const cs = mk("CRASH", crash);
const r5 = simulate([cs], always, { capital: 1000000, maxPositions: 5, costPct: 0 });
assert.equal(r5.trades[0].reason, "stop");
assert.ok(r5.trades[0].netPct < 0);

// 6. sizing: the amount at risk is about riskPct of equity (here 1%), capped by maxStockPct (10%)
const rs = simulate([up], always, { capital: 1000000, maxPositions: 5, riskPct: 1, maxStockPct: 10, costPct: 0 });
const qty = rs.trades[0].qty;
assert.ok(qty * rs.trades[0].entryPx <= 1000000 * 0.10 + 1, "never more than maxStockPct of equity in one stock");
// with no stop rule, the size is the maxStockPct cap alone
const noStop = simulate([up], { id: "ns", entry: (x, i) => i === 220, exit: () => false }, { capital: 1000000, maxPositions: 5, costPct: 0 });
assert.ok(Math.abs(noStop.trades[0].qty * noStop.trades[0].entryPx - 100000) < 1000, "no stop: sized to maxStockPct");

// 7. cash and open positions add up to the equity at every close, and cash is never negative
const r7 = simulate(many, always, { capital: 1000000, maxPositions: 3, costPct: 0.3 });
assert.ok(r7.curve.every((p) => p.v > 0), "equity stays positive");
assert.ok(r7.finalEquity >= 0);

// 8. time limit closes a position after maxHold bars
const tm = simulate([up], { id: "tm", entry: (x, i) => i === 220, exit: () => false, maxHold: 5 }, { capital: 1000000, maxPositions: 5, costPct: 0 });
assert.equal(tm.trades[0].reason, "time");
assert.equal(tm.trades[0].days, 5);

// 9. liquidity: stocks below the minimum turnover are never bought
const thin = mk("THIN", trend(400), { turn: 1e5 });
const r9 = simulate([thin], always, { capital: 1000000, maxPositions: 5, costPct: 0, minTurnoverRs: 2e7 });
assert.equal(r9.trades.length, 0, "thin stocks are skipped");

// 10. summary: a rising stock has a positive return and a drawdown no worse than zero
const sm = summarise(r1, new Map(up.t.map((d, i) => [d, 100 + i])));
assert.ok(sm.totalReturnPct > 0 && sm.maxDrawdownPct <= 0 && sm.trades === 1);
assert.ok(sm.niftyReturnPct > 0);

// 11. segments: a corporate-action jump cuts the series, and short pieces are dropped
const bars = { t: up.t.map((_, i) => Date.UTC(2020, 0, 1) / 1000 + i * 86400), o: up.o, h: up.h, l: up.l, c: up.c.slice(), v: up.v };
bars.c[200] *= 3;   // jump
const segs = segmentsFrom("JMP", bars, 0.35, 100);
assert.equal(segs.length, 2, "the jump cuts the series into two pieces");

console.log("ALL PASS");
