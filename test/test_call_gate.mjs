// Run: node test/test_call_gate.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
const day = (n) => new Date(Date.now() - n * 864e5).toISOString();
async function run(act, priceAge, histAge, quadrant) {
  const x = { h: { s: "X", q: 10 }, s: { price: 100 }, act, q: 5, why: "w", stop: 90 };
  const c = { console, Date, setInterval() {}, setTimeout() {}, localStorage: { getItem: () => null }, document: { addEventListener() {}, getElementById: () => null }, H: [x.h], D: { updated: day(priceAge) }, tab: "", render() {}, advise() {}, ltPlan() {}, verdict() {},
    mxInternals: { build: () => ({ L: [x] }) },
    fetch: async () => ({ ok: true, json: async () => ({ asOf: day(histAge), stocks: { X: { sector: "S" } }, sectors: {} }) }),
    AnalyticsCore: { relativeSectors: () => ({}), rrgPoints: () => [{ sector: "S", quadrant }] } };
  c.window = c;
  vm.runInNewContext(readFileSync(new URL("../public/calls.js", import.meta.url), "utf8"), c);
  c.dlCall("X"); await new Promise((r) => setTimeout(r, 5));
  return c.dlCall("X").act;
}
assert.equal(await run("TOP UP", 0, 1, "Leading"), "TOP UP");
assert.equal(await run("TOP UP", 0, 1, "Lagging"), "HOLD");
assert.equal(await run("TOP UP", 9, 1, "Leading"), "HOLD");
assert.equal(await run("TOP UP", 0, 12, "Lagging"), "TOP UP");
assert.equal(await run("REDUCE", 9, 1, "Lagging"), "TRIM");
console.log("ALL PASS");
