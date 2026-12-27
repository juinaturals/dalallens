// Offline tests for the sector and portfolio computations. Run: node test/test_sector_core.mjs
import assert from "node:assert/strict";
import { loadBrowserScript } from "../scripts/browser_loader.mjs";
const SC = loadBrowserScript(new URL("../public/sector-core.js", import.meta.url), "SectorCore");

const stocks = [
  { symbol: "AAA", sector: "Bank", price: 100, chg1d: 1.0, ret6m: 10, above200: true, pe: 12, profitGrowth: 8, mcap: 300, scores: { total: 70 } },
  { symbol: "BBB", sector: "Bank", price: 50, chg1d: 3.0, ret6m: 20, above200: true, pe: 14, profitGrowth: 12, mcap: 100, scores: { total: 60 } },
  { symbol: "CCC", sector: "Bank", price: 200, chg1d: -1.0, ret6m: -5, above200: false, pe: 16, profitGrowth: 4, mcap: 200, scores: { total: 50 } },
  { symbol: "DDD", sector: "IT", price: 400, chg1d: -2.0, ret6m: -20, above200: false, pe: 30, profitGrowth: -5, mcap: 400, scores: { total: 40 } },
  { symbol: "EEE", sector: "IT", price: 80, chg1d: 0.5, ret6m: 4, above200: true, pe: 25, profitGrowth: 10, mcap: 100, scores: { total: 65 } },
];
const NIFTY6M = 5;

// sector table: Bank beats the market over six months, so it ranks first
const sec = SC.sectorStats(stocks, NIFTY6M);
assert.equal(sec[0].sector, "Bank");
const bank = sec.find((s) => s.sector === "Bank");
assert.equal(bank.stocks, 3);
assert.equal(bank.ret6m, 10);                    // median of 10, 20, -5
assert.equal(bank.vsNifty6m, 5);                 // 10 - 5
assert.equal(bank.breadthPct, 67);               // 2 of 3 above the 200 day average
assert.equal(bank.mcap, 600);
assert.equal(bank.chg1d, 1);                     // average of 1, 3, -1
const it = sec.find((s) => s.sector === "IT");
assert.equal(it.breadthPct, 50);

// rotation quadrants
const rot = SC.rotation(sec);
assert.equal(rot.find((r) => r.sector === "Bank").quadrant, "Leading");   // above the market and up today
assert.equal(rot.find((r) => r.sector === "IT").quadrant, "Lagging");     // below the market and down today

// portfolio: values, P&L and weights
const holdings = [
  { s: "AAA", q: 10, a: 80 },    // value 1000, cost 800
  { s: "BBB", q: 20, a: 40 },    // value 1000, cost 800
  { s: "DDD", q: 1, a: 500 },    // value 400, cost 500 (a loss)
];
const p = SC.portfolio(stocks, holdings, 25);
assert.equal(p.concentration.totalValue, 2400);
assert.equal(p.concentration.holdings, 3);
const aaa = p.rows.find((r) => r.s === "AAA");
assert.equal(aaa.value, 1000);
assert.equal(aaa.pl, 200);
assert.equal(aaa.plPct, 25);
assert.equal(aaa.todayValue, 10);                // 1000 x 1%
assert.equal(p.rows.find((r) => r.s === "DDD").pl, -100);
assert.equal(p.concentration.plValue, 200 + 200 - 100);

// sector weights and limit: Bank is 2000 of 2400 (83%), above the 25% limit
const bankSec = p.sectors.find((s) => s.sector === "Bank");
assert.equal(bankSec.value, 2000);
assert.equal(bankSec.weightPct, 83.3);
assert.equal(bankSec.overLimit, true);
assert.equal(JSON.stringify(p.concentration.sectorsOverLimit), JSON.stringify(["Bank"]));
// market weight of Bank: 600 of 1100 total market cap = 54.5%
assert.equal(bankSec.marketWeightPct, 54.5);
assert.equal(bankSec.activeWeightPct, 28.8);

// concentration: top holding, top five, effective holdings
assert.equal(p.concentration.topHoldingPct, 41.7);
assert.ok(p.concentration.effectiveHoldings > 1 && p.concentration.effectiveHoldings <= 3);

// edge cases: no holdings, unknown symbols, missing prices
const empty = SC.portfolio(stocks, [], 25);
assert.equal(empty.concentration, null);
const ghost = SC.portfolio(stocks, [{ s: "ZZZ", q: 5, a: 10 }], 25);
assert.equal(ghost.rows.length, 0, "unknown symbol is not valued");
const noPrice = SC.sectorStats([{ symbol: "X", sector: "Z" }], null);
assert.equal(noPrice[0].vsNifty6m, null);
assert.equal(SC.median([]), null);

console.log("ALL PASS");
