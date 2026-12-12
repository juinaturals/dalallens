import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { readFileSync } from "node:fs";
// Reads a page script. The merged public/index.html keeps each one as <script data-file="NAME">; a source tree keeps it as a file.
const portalScript = (name) => {
  const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  const m = html.match(new RegExp('<script data-file="' + name.replace(/\./g, "\\.") + '">\n?([\\s\\S]*?)\n?</script>'));
  return m ? m[1] : readFileSync(new URL("../public/" + name, import.meta.url), "utf8");
};


const source = portalScript("v28.js");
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

const tradebookContext = vm.createContext({
  tab: "Screener",
  csvRows(text) {
    return text.trim().split(/\r?\n/).map(row => row.split(","));
  },
  onFile() {},
  render() {},
});
tradebookContext.window = tradebookContext;
const tradebookSource = portalScript("v26.js");
vm.runInContext(tradebookSource, tradebookContext);
const parsed = tradebookContext.window.dlParseTradeSheet(
  "symbol,trade_date,trade_type,quantity,price\nTCS,31-12-2025,BUY,2,100"
);
assert.equal(parsed.length, 1);
assert.equal(parsed[0].d, date("2025-12-31"));
assert.equal(parsed[0].buy, true);

console.log("Tax ledger checks passed.");
