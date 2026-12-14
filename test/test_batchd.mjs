// Tests for Batch C (cash-flow valuation and tax-aware sale). Run: node test/test_batchd.mjs
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
const here = dirname(fileURLToPath(import.meta.url));
const ctx = { window: {}, console };
vm.createContext(ctx);
vm.runInContext(readFileSync(join(here, "../public/batchd.js"), "utf8"), ctx);
const B = ctx.window.BatchD;
let fails = 0;
const ok = (name, cond, extra = "") => { if (!cond) fails++; console.log((cond ? "PASS " : "FAIL ") + name + (cond || !extra ? "" : "  [" + extra + "]")); };

const NOW = Date.UTC(2026, 11, 13), DAY = 864e5;
const RATES = { st: 20, lt: 12.5, exemption: 125000, cess: 4 };

// 1. valuation
const base = B.dcf({ fcf0: 50, g: 0.10, gT: 0.05, r: 0.12 });
ok("valuation rises with growth", B.dcf({ fcf0: 50, g: 0.15, gT: 0.05, r: 0.12 }) > base);
ok("valuation falls with a higher discount rate", B.dcf({ fcf0: 50, g: 0.10, gT: 0.05, r: 0.14 }) < base);
ok("no value when discount rate is not above long-run growth", B.dcf({ fcf0: 50, g: 0.10, gT: 0.05, r: 0.04 }) === null);
const rg = B.valuationRange({ fcf0: 50, g: 0.10 });
ok("range is ordered low <= base <= high", rg.low <= rg.base && rg.base <= rg.high, JSON.stringify(rg));
ok("base of the range equals the plain valuation", Math.abs(rg.base - B.dcf({ fcf0: 50, g: 0.10, gT: 0.05, r: 0.12 })) < 1e-9);
ok("history growth from 100, 110, 121 is 10%", Math.abs(B.historicGrowth([100, 110, 121]) - 0.10) < 1e-9);
ok("history growth needs three positive years", B.historicGrowth([100, -5, 121]) === null);
ok("robust growth is the median of yearly changes", Math.abs(B.robustGrowth([100, 110, 121, 133.1]) - 0.10) < 1e-6);
ok("robust growth refuses a history that flips sign", B.robustGrowth([100, -5, 121, 130]) === null);
ok("robust growth refuses a history with a single year above 100%", B.robustGrowth([100, 400, 150, 170]) === null, String(B.robustGrowth([100, 400, 150, 170])));
ok("robust growth needs at least three years", B.robustGrowth([100, 110]) === null);

// 2. tax rules
ok("a short-term loss reduces a long-term gain under the exemption to nothing", B.taxOfTotals(-50000, 80000, RATES) === 0);
ok("a short-term loss offsets a long-term gain above the exemption", Math.abs(B.taxOfTotals(-50000, 225000, RATES) - 50000 * 0.125 * 1.04) < 1e-6, String(B.taxOfTotals(-50000, 225000, RATES)));
ok("long-term gain under the exemption pays no tax", B.taxOfTotals(0, 100000, RATES) === 0);
const t1 = B.taxOfTotals(0, 225000, RATES);
ok("long-term gain above the exemption is taxed at 12.5% plus 4% cess", Math.abs(t1 - (100000 * 0.125 * 1.04)) < 1e-6, String(t1));
ok("short-term gain taxed at 20% plus 4% cess", Math.abs(B.taxOfTotals(100000, 0, RATES) - 100000 * 0.2 * 1.04) < 1e-6);

// 3. sale planner
const lots = [
  { q: 100, p: 120, d: NOW - 60 * DAY },    // short-term gain (bought 2 months ago)
  { q: 100, p: 100, d: NOW - 400 * DAY },   // long-term gain
  { q: 100, p: 200, d: NOW - 30 * DAY },    // short-term LOSS at price 150
];
const price = 150;
const plan = B.planSale(lots, 100, price, NOW, RATES, { st: 0, lt: 0 });
ok("planner sells exactly the requested quantity", plan.aware.picks.reduce((a, p) => a + p.n, 0) === 100 && plan.aware.unfilled < 1e-9);
ok("planner is never worse than first-in-first-out", plan.aware.tax <= plan.fifo.tax + 1e-9, `${plan.aware.tax} vs ${plan.fifo.tax}`);
// Case where the loss matters: long-term gains already near the exemption this year.
const lots2 = [
  { q: 100, p: 120, d: NOW - 60 * DAY },    // short-term gain at 150
  { q: 1000, p: 10, d: NOW - 400 * DAY },   // long-term gain at 150 (large) — first-in-first-out sells this one
  { q: 100, p: 200, d: NOW - 30 * DAY },    // short-term loss at 150
];
const booked = { st: 0, lt: 120000 };
const p2 = B.planSale(lots2, 100, 150, NOW, RATES, booked);
ok("planner uses the loss lot when long-term gains are near the exemption", p2.aware.tax < p2.fifo.tax && p2.aware.picks.some((p) => p.p === 200), `aware ${p2.aware.tax} vs fifo ${p2.fifo.tax}`);
ok("the saving is reported", p2.saving > 0 && p2.usesFIFO === false, String(p2.saving));
// randomised check: planner never worse than FIFO, and always fills the quantity when lots allow
let seed = 7; const r = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
let worse = 0, short = 0;
for (let k = 0; k < 300; k++) {
  const L = Array.from({ length: 2 + Math.floor(r() * 5) }, () => ({ q: 10 + Math.floor(r() * 200), p: 50 + r() * 200, d: NOW - Math.floor(r() * 900) * DAY }));
  const total = L.reduce((a, l) => a + l.q, 0), q = Math.max(1, Math.floor(total * (0.1 + r() * 0.8)));
  const pr = 40 + r() * 260, pl = B.planSale(L, q, pr, NOW, RATES, { st: r() * 1e5, lt: r() * 2e5 });
  if (pl.aware.tax > pl.fifo.tax + 1e-6) worse++;
  if (Math.abs(pl.aware.picks.reduce((a, p) => a + p.n, 0) - q) > 1e-6) short++;
}
ok("300 random portfolios: planner never worse than FIFO", worse === 0, "worse=" + worse);
ok("300 random portfolios: planner always fills the quantity", short === 0, "short=" + short);

console.log(fails ? `\n${fails} failure(s)` : "\nAll Batch C checks passed.");
process.exitCode = fails ? 1 : 0;
