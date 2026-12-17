import assert from "node:assert";
import "../public/risk-core.js";
const n = new Map(), a = new Map();
for (let d = 0, v = 100, w = 100; d < 100; d++) { const r = d % 2 ? 0.01 : -0.008; v *= 1 + r; w *= 1 + 2 * r; n.set(d, v); a.set(d, w); }
const r = globalThis.DLRisk.analyse([{ s: "A", q: 1, px: a }], n);
assert.ok(Math.abs(r.beta - 2) < 1e-6); assert.ok(r.dd < 0); assert.ok(Math.abs(r.rows[0].risk - 1) < 1e-6);
console.log("PASS risk: beta, drawdown, contribution");
