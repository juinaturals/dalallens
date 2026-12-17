import assert from "node:assert";
import "../public/paper-core.js";
const P = globalThis.DLPaper, a = P.fresh(10000);
assert.equal(P.trade(a, "BUY", "A", 10, 100, { sl: 90 }), ""); assert.ok(P.trade(a, "BUY", "A", 1000, 100)); assert.ok(P.trade(a, "SELL", "A", 11, 100));
assert.equal(P.trade(a, "SELL", "A", 5, 110), ""); assert.ok(a.realised > 48 && a.realised < 50);
assert.deepEqual(P.triggers(a, { A: 89 }), ["A"]); assert.deepEqual(a.pos, {});
console.log("PASS paper: buy, sell, P&L, stop-loss");
