import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const source = await readFile(new URL("../public/v28.js", import.meta.url), "utf8");
const storage = {};
const context = vm.createContext({
  MAIN: [],
  EXTRA: [],
  TABS: [],
  H: [],
  ls(key) {
    return storage[key];
  },
  nav() {},
  render() {},
});
context.window = context;
vm.runInContext(source, context);

const { ledger, heldOverYear, due, fyOf } = context.window.dlTaxEngine;
const date = value => Date.parse(`${value}T00:00:00Z`);
const trade = (s, day, buy, q, p) => ({ s, d: date(day), buy, q, p });

const firstInFirstOut = ledger([
  trade("ABC", "2025-01-01", true, 10, 100),
  trade("ABC", "2025-03-01", true, 10, 150),
  trade("ABC", "2025-04-01", false, 12, 200),
]);
assert.equal(firstInFirstOut.matches.length, 2);
assert.equal(firstInFirstOut.matches[0].q, 10);
assert.equal(firstInFirstOut.matches[0].gain, 1000);
assert.equal(firstInFirstOut.matches[1].q, 2);
assert.equal(firstInFirstOut.matches[1].gain, 100);
assert.equal(firstInFirstOut.unknown.length, 0);
assert.equal(firstInFirstOut.openLots.ABC[0].q, 8);

const splitAction = [{ s: "SPLT", d: date("2025-03-01"), type: "split", factor: 2 }];
const splitLedger = ledger([
  trade("SPLT", "2025-01-01", true, 10, 100),
  trade("SPLT", "2025-04-01", false, 10, 75),
], splitAction);
assert.equal(splitLedger.matches[0].q, 10);
assert.equal(splitLedger.matches[0].b, 50);
assert.equal(splitLedger.matches[0].gain, 250);
assert.equal(splitLedger.openLots.SPLT[0].q, 10);

const bonusAction = [{ s: "BONUS", d: date("2025-03-01"), type: "bonus", factor: 1 }];
const bonusLedger = ledger([
  trade("BONUS", "2025-01-01", true, 10, 100),
  trade("BONUS", "2025-04-01", false, 10, 75),
], bonusAction);
assert.equal(bonusLedger.matches[0].gain, -250);
assert.equal(bonusLedger.openLots.BONUS[0].q, 10);
assert.equal(bonusLedger.openLots.BONUS[0].p, 0);
assert.equal(bonusLedger.openLots.BONUS[0].d, date("2025-03-01"));

const sameDay = ledger([
  trade("XYZ", "2025-02-05", true, 5, 100),
  trade("XYZ", "2025-02-05", false, 2, 110),
]);
assert.equal(sameDay.matches[0].term, "intraday");
assert.equal(sameDay.matches[0].gain, 20);
assert.equal(sameDay.openLots.XYZ[0].q, 3);

const uncovered = ledger([trade("MISSING", "2025-02-05", false, 2, 110)]);
assert.equal(uncovered.unknown[0].q, 2);
assert.equal(heldOverYear(date("2024-02-29"), date("2025-02-28")), false);
assert.equal(heldOverYear(date("2024-02-29"), date("2025-03-01")), true);
assert.equal(fyOf(date("2025-04-01")), "2025-2026");

const liability = due([
  { term: "st", gain: -1000 },
  { term: "lt", gain: 2000 },
], 20, 12.5, 0, 4);
assert.equal(liability.stTaxable, 0);
assert.equal(liability.ltTaxable, 1000);
assert.equal(liability.tax, 130);

const recentDay = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
storage.dl_trades = [trade("TCS", recentDay, true, 10, 100)];
context.H.push({ s: "TCS", q: 10, a: 100, d: recentDay });
const estimate = context.window.dlTaxEngine.taxEstimate("TCS", 5, 200);
assert.equal(estimate.unknown, false);
assert.equal(estimate.st, 500);
assert.equal(estimate.delta, 104);
assert.equal(context.window.dlTaxEngine.taxEstimate("TCS", 11, 200).unknown, true);
const actionDay = new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10);
storage.dl_actions = [{ s: "TCS", d: date(actionDay), type: "split", factor: 2 }];
assert.equal(context.window.dlTaxEngine.taxEstimate("TCS", 5, 200).unknown, true);
storage.dl_actions = [];

const tradebookContext = vm.createContext({
  tab: "Screener",
  ls() { return null; },
  csvRows(text) {
    return text.trim().split(/\r?\n/).map(row => row.split(","));
  },
  onFile() {},
  render() {},
});
tradebookContext.window = tradebookContext;
const tradebookSource = await readFile(new URL("../public/v26.js", import.meta.url), "utf8");
vm.runInContext(tradebookSource, tradebookContext);
const parsed = tradebookContext.window.dlParseTradeSheet(
  "symbol,trade_date,trade_type,quantity,price\nTCS,31-12-2025,BUY,2,100"
);
assert.equal(parsed.length, 1);
assert.equal(parsed[0].d, date("2025-12-31"));
assert.equal(parsed[0].buy, true);
const builtSplit = tradebookContext.window.dlBuild([
  trade("SPLT", "2025-01-01", true, 10, 100),
  trade("SPLT", "2025-04-01", false, 10, 75),
], null, splitAction);
assert.equal(builtSplit.hold[0].q, 10);
assert.equal(builtSplit.hold[0].a, 50);
assert.equal(builtSplit.booked.SPLT.st, 250);
const builtBonus = tradebookContext.window.dlBuild([
  trade("BONUS", "2025-01-01", true, 10, 100),
  trade("BONUS", "2025-04-01", false, 10, 75),
], null, bonusAction);
assert.equal(builtBonus.hold[0].q, 10);
assert.equal(builtBonus.hold[0].a, 0);
assert.equal(builtBonus.booked.BONUS.st, -250);

const actionContext = vm.createContext({
  tab: "Other",
  render() {},
  document: { head: { insertAdjacentHTML() {} } },
});
actionContext.window = actionContext;
vm.runInContext(
  await readFile(new URL("../public/v29.js", import.meta.url), "utf8"),
  actionContext
);
assert.equal(actionContext.window.dlSplitFactor("2:1"), 2);
assert.equal(actionContext.window.dlSplitFactor("1/5"), 0.2);
assert.equal(actionContext.window.dlSplitFactor({ numerator: 3, denominator: 2 }), 1.5);
const actionDate = date("2025-03-01");
const mergedActions = actionContext.window.dlMergeCorporateActions([
  { s: "ABC", d: actionDate, type: "split", factor: 2, source: "Yahoo Finance" },
  { s: "ABC", d: actionDate, type: "bonus", factor: 1, source: "Manual" },
  { s: "XYZ", d: actionDate, type: "split", factor: 3, source: "Yahoo Finance" },
], [
  { s: "ABC", d: actionDate, type: "review", factor: 2, source: "Yahoo Finance" },
], new Set(["ABC"]));
assert.equal(mergedActions.length, 2);
assert.equal(mergedActions.find(x => x.s === "ABC").type, "bonus");
assert.equal(mergedActions.find(x => x.s === "XYZ").factor, 3);

const savedHoldings = [
  { s: "TRENT", q: 10, a: 1200, d: "2024-01-01" },
  { s: "TRENT", q: 5, a: 1500, d: "2025-04-01" },
  { s: "OTHER", q: 8, a: 50, d: "2024-01-01" },
  { s: "TRENT", q: 2, a: 900 },
];
const trentBonus = {
  s: "TRENT",
  d: date("2025-03-01"),
  type: "bonus",
  factor: 1,
};
const adjusted = actionContext.window.dlAdjustHoldingsForAction(savedHoldings, trentBonus);
assert.equal(adjusted.changed, 1);
assert.equal(adjusted.missing, 1);
assert.equal(adjusted.later, 1);
assert.equal(adjusted.holdings[0].q, 20);
assert.equal(adjusted.holdings[0].a, 600);
assert.equal(adjusted.holdings[1].q, 5);
assert.equal(adjusted.holdings[2].q, 8);
assert.equal(adjusted.holdings[3].q, 2);
const repeatedAdjustment = actionContext.window.dlAdjustHoldingsForAction(adjusted.holdings, trentBonus);
assert.equal(repeatedAdjustment.changed, 0);
assert.equal(repeatedAdjustment.already, 1);
const correctedRatio = actionContext.window.dlAdjustHoldingsForAction(adjusted.holdings, {
  ...trentBonus,
  factor: 2,
});
assert.equal(correctedRatio.holdings[0].q, 30);
assert.equal(correctedRatio.holdings[0].a, 400);
assert.equal(correctedRatio.unitsAdded, 10);
const splitHolding = actionContext.window.dlAdjustHoldingsForAction(
  [{ s: "TRENT", q: 10, a: 1200, d: "2024-01-01" }],
  { s: "TRENT", d: date("2025-03-01"), type: "split", factor: 2 }
);
assert.equal(splitHolding.holdings[0].q, 20);
assert.equal(splitHolding.holdings[0].a, 600);

const actionStorage = { dl_actions: [trentBonus] };
actionContext.H = [{ s: "TRENT", q: 10, a: 1200, d: "2024-01-01" }];
actionContext.ls = (key, ...values) => {
  if (values.length) actionStorage[key] = values[0];
  return actionStorage[key];
};
actionContext.confirm = () => true;
actionContext.toast = () => {};
actionContext.f = value => String(value);
actionContext.window.dlApplyActionToHoldings(0);
assert.equal(actionContext.H[0].q, 20);
assert.equal(actionContext.H[0].a, 600);
assert.equal(actionStorage.dl_holds[0].caApplied["TRENT|2025-03-01"].multiplier, 2);

console.log("Tax ledger checks passed.");
