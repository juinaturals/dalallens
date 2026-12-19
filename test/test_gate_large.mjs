// Offline check: the gate study summary works on a full-universe sized sample.
// Regression: spreading hundreds of thousands of values into Math.min/Math.max failed the full out-of-sample run.
import { summarise } from "../scripts/gate_study.mjs";
import { readFileSync } from "node:fs";

let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };

const N = 400000;
const verdicts = ["pass", "caution", "block"];
const rows = Array.from({ length: N }, (_, i) => ({
  sym: "S" + (i % 2600), d: "2020-01-01", v: verdicts[i % 3], r: Math.sin(i) * 40, ex: Math.cos(i) * 5, stale: false, illiquid: false,
}));
let s = null, threw = null;
try { s = summarise(rows); } catch (e) { threw = e; }
ok(!threw, "summary of 400,000 samples does not throw" + (threw ? " (" + threw.message + ")" : ""));
ok(s && s.verdicts.all.n === N, "all samples are counted");
ok(s && Number.isFinite(s.verdicts.all.worst) && s.verdicts.all.worst <= 0 + 40, "worst return is a finite number");

const gateSrc = readFileSync(new URL("../scripts/gate_study.mjs", import.meta.url), "utf8");
const proofSrc = readFileSync(new URL("../public/proof-core.js", import.meta.url), "utf8");
ok(!/Math\.(min|max)\(\.\.\./.test(gateSrc), "gate study uses no spread into Math.min/Math.max");
ok(!/Math\.(min|max)\(\.\.\.(r|rs)\)/.test(proofSrc), "proof helper uses no spread on its sample lists");

console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
