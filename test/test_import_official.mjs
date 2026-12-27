import assert from "node:assert";
import { parse, ratioOf } from "../scripts/import_official.mjs";
assert.equal(ratioOf("Bonus 1:1"), 2);
assert.equal(ratioOf("Face Value Split (Sub-Division) - From Rs 10/- Per Share To Re 1/- Per Share"), 10);
assert.equal(ratioOf("Dividend - Rs 5 Per Share"), 1);
assert.deepEqual(parse.actions('"SYMBOL","PURPOSE","EX-DATE"\n"AAA","Bonus 3:2","05-Mar-2024"'), [{ sym: "AAA", date: "2024-03-05", ratio: 2.5 }]);
assert.deepEqual(parse.tri('"Index Name","Date","Total Returns Index"\n"NIFTY 50","01 Jan 2024","32,000.5"'), [["2024-01-01", 32000.5]]);
assert.deepEqual(parse.results("SYMBOL,PERIOD ENDED,BROADCAST DATE/TIME\nAAA,31-Mar-2024,10-May-2024 18:00:00"), [{ sym: "AAA", period: "2024-03-31", published: "2024-05-10" }]);
console.log("official import ok");
