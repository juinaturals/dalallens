// Offline tests with known answers. Run: node test/test_analytics_core.mjs
import assert from "node:assert/strict";
import { loadBrowserScript } from "../scripts/browser_loader.mjs";
const A = loadBrowserScript(new URL("../public/analytics-core.js", import.meta.url), "AnalyticsCore");

// deterministic random series
let seed = 7; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
const series = (n, mu, sig) => Array.from({ length: n }, () => mu + sig * gauss());

// volatility: a constant +/-1% series has 1% daily sd -> about 15.9% annual
const alt = Array.from({ length: 500 }, (_, i) => (i % 2 ? 0.01 : -0.01));
const v = A.annualVol(alt);
assert.ok(Math.abs(v - 1.0 * Math.sqrt(252) * Math.sqrt(500 / 499)) < 0.05, "annual vol " + v);

// beta: a stock that moves exactly twice the market has beta 2
const m = series(300, 0, 0.01);
assert.equal(A.beta(m.map((x) => 2 * x), m), 2);
assert.equal(A.beta(series(100, 0, 0.01), null), null);   // needs market data
// a stock uncorrelated with the market has beta near 0
const u = series(400, 0, 0.01), mm = series(400, 0, 0.01);
assert.ok(Math.abs(A.beta(u, mm)) < 0.2);

// correlation: identical series give 1, opposite give -1, unrelated near 0
assert.equal(A.corr(m, m), 1);
assert.equal(A.corr(m, m.map((x) => -x)), -1);
assert.ok(Math.abs(A.corr(u, mm)) < 0.25);
assert.equal(A.corr([1, 2, 3], [1, 2, 3]), null, "too few points");

// max drawdown: 100 -> 150 -> 75 -> 120 is a fall of 50% from the peak
assert.equal(A.maxDrawdown([100, 150, 75, 120]), -50);
assert.equal(A.maxDrawdown([1, 2, 3]), 0);

// cumulative return: +10% then -10% is -1%
assert.ok(Math.abs(A.cumReturn([0.1, -0.1]) - (-1)) < 1e-9);

// portfolio risk: two uncorrelated holdings with equal weight and equal risk.
// Weekly returns that are independent: correlation near 0, so portfolio sd is about sigma / sqrt(2).
const wk = 400;
const a = series(wk, 0, 0.04), b = series(wk, 0, 0.04);
const sa = A.sd(a), sb = A.sd(b);
const stats = { X: { vol: sa * Math.sqrt(52) * 100, beta: 1, weekly: a, weeklySd: sa },
                Y: { vol: sb * Math.sqrt(52) * 100, beta: 1, weekly: b, weeklySd: sb } };
const pr = A.portfolioRisk([{ s: "X", weight: 50 }, { s: "Y", weight: 50 }], stats);
const expected = Math.sqrt(0.25 * sa * sa + 0.25 * sb * sb) * Math.sqrt(52) * 100;
assert.ok(Math.abs(pr.volPct - expected) / expected < 0.08, "portfolio vol " + pr.volPct + " vs " + expected.toFixed(2));
assert.equal(pr.coveragePct, 100);
assert.ok(Math.abs(pr.riskContrib.reduce((p, r) => p + r.rcPct, 0) - 100) < 0.5, "risk shares add to 100");
assert.equal(pr.corrMatrix.symbols.length, 2);
assert.equal(pr.corrMatrix.values[0][0], 1);
assert.ok(pr.diversificationRatio > 1, "two holdings diversify (ratio above 1)");

// a single holding: its risk share is 100% and the ratio is 1
const one = A.portfolioRisk([{ s: "X", weight: 100 }], { X: stats.X });
assert.equal(one.riskContrib[0].rcPct, 100);
assert.ok(Math.abs(one.diversificationRatio - 1) < 1e-9);

// a holding with no weekly history is estimated and is counted as not covered
const mix = A.portfolioRisk([{ s: "X", weight: 60 }, { s: "Z", weight: 40 }],
  { X: stats.X, Z: { vol: 30, beta: 1.5, weekly: null } });
assert.equal(mix.coveragePct, 60);
assert.equal(mix.beta, 1.2, "beta is the weighted average, 0.6 x 1 + 0.4 x 1.5");

// holdings with zero weight or no stats are ignored
assert.equal(A.portfolioRisk([{ s: "Q", weight: 10 }], {}), null);

// sector trail: a sector that rises 10% more than the Nifty ends at 110
const t = A.trail([100, 110, 121], [100, 100, 100]);
assert.equal(t[0], 100);
assert.ok(Math.abs(t[2] - 121) < 0.01);
const t2 = A.trail([100, 110], [100, 110]);
assert.ok(Math.abs(t2[1] - 100) < 0.01, "same move as the Nifty keeps the line at 100");

console.log("ALL PASS");

// ---- benchmark: each holding since purchase, against the Nifty over the same months ----
const M = ["2025-01", "2025-02", "2025-03", "2025-04"];
const mon = { months: M, nifty: [100, 110, 120, 130], stocks: {} };
const bh = A.benchmarkHoldings([
  { s: "WIN", weight: 50, a: 100, price: 180, d: "2025-01-15" },     // +80% vs Nifty +30% from Jan
  { s: "LAG", weight: 50, a: 100, price: 110, d: "2025-02-10" },     // +10% vs Nifty +18.2% from Feb
], mon);
assert.equal(bh.rows.find((r) => r.s === "WIN").excess, 50);
assert.equal(bh.rows.find((r) => r.s === "LAG").beat, false);
assert.equal(bh.beatCount, 1);
assert.equal(bh.total, 2);
assert.ok(Math.abs(bh.weightedExcess - 20.91) < 0.02, 'weighted excess ' + bh.weightedExcess);
// a purchase date before the history uses the first month; no price or cost gives no row
const early = A.benchmarkHoldings([{ s: "X", weight: 100, a: 50, price: 50, d: "2019-01-01" }], mon);
assert.equal(early.rows[0].niftyRet, 30);
assert.equal(A.benchmarkHoldings([{ s: "Y", weight: 100, a: null, price: 50 }], mon).total, 0);

// ---- factors: percentile ranks within the universe ----
const uni = [
  { symbol: "CHEAP", pe: 8, roe: 25, de: 0.2, ret6m: 30, mcap: 500 },
  { symbol: "MID", pe: 20, roe: 15, de: 0.8, ret6m: 5, mcap: 5000 },
  { symbol: "DEAR", pe: 60, roe: 5, de: 2.5, ret6m: -20, mcap: 50000 },
  { symbol: "OK", pe: 15, roe: 18, de: 0.5, ret6m: 10, mcap: 2000 },
];
const fx = A.factorExposure([{ s: "CHEAP", weight: 100 }], uni);
const get = (k) => fx.summary.find((x) => x.k === k);
const cheap = fx.rows[0].scores;
assert.equal(cheap.value, 100, "lowest PE ranks at the top of value");
assert.equal(cheap.quality, 100, "highest ROE ranks at the top of quality");
assert.equal(cheap.momentum, 100);
assert.equal(cheap.size, 100, "smallest market cap ranks at the top of small size");
assert.equal(get("value").tilt, "tilted toward value");
// a highly levered holding is capped on quality
const lev = A.factorExposure([{ s: "LEV", weight: 100 }], [...uni, { symbol: "LEV", pe: 10, roe: 40, de: 3, ret6m: 0, mcap: 100 }]);
assert.ok(lev.rows[0].scores.quality <= 40, "debt above 1x caps the quality score");
// two holdings: the score is the weighted average
const two = A.factorExposure([{ s: "CHEAP", weight: 75 }, { s: "DEAR", weight: 25 }], uni);
assert.ok(two.summary.find((x) => x.k === "value").score > 50);
assert.equal(A.factorExposure([{ s: "NOPE", weight: 100 }], uni).holdingsScored, 0);
console.log("ALL PASS (benchmark and factors)");
