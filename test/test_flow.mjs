import assert from "node:assert";
import "../public/flow.js";
const b = [{ high: 10, low: 0, close: 10, volume: 100 }, { high: 10, low: 0, close: 0, volume: 40 }, { high: 5, low: 5, close: 5, volume: 9 }];
assert.deepEqual(globalThis.DLFlow.delta(b), [100, -40, 0]); assert.deepEqual(globalThis.DLFlow.cvd(b), [100, 60, 60]);
console.log("PASS flow: delta and cumulative delta");
