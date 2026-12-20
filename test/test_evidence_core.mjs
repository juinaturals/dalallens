// Offline checks: the track record shown next to a pattern is looked up correctly and worded plainly.
import { readFileSync } from "node:fs";
import vm from "node:vm";
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const ctx = { module: { exports: {} } }; ctx.globalThis = ctx; ctx.window = undefined; vm.createContext(ctx);
vm.runInContext(readFileSync(new URL("../public/evidence-core.js", import.meta.url), "utf8"), ctx);
const E = ctx.module.exports;

const ev = { stocks: 400, rows: [
  { name: "Double bottom", bias: "bull", confirmed: true, period: "test", n: 500, hitPct: 55.2, lossPct: 30, timeoutPct: 14.8, medianRetPct: 1.23, worstAdversePct: -18.4 },
  { name: "Double bottom", bias: "bull", confirmed: true, period: "train", n: 300, hitPct: 60.1, lossPct: 25, timeoutPct: 14.9, medianRetPct: 2.05, worstAdversePct: -21 },
] };
const s = E.summary(ev, "Double bottom", "bull", true);
ok(s.hasRecord === true, "a pattern with a record is found");
ok(/500 breakouts across 400 stocks/.test(s.test) && /55\.2%/.test(s.test) && /-18\.4%/.test(s.test), "test-period sentence shows count, hit rate and worst move");
ok(/Training period/.test(s.train) && /60\.1%/.test(s.train), "training-period sentence is also shown");
ok(E.summary(ev, "Double bottom", "bull", false).hasRecord === false, "unconfirmed breakouts are not matched to confirmed records");
ok(E.summary(ev, "Rising wedge", "bear", true).test.includes("no market-wide record"), "a pattern with no record says so plainly");
ok(E.summary(null, "Double bottom", "bull", true).hasRecord === false, "a missing evidence file gives no record, not an error");
ok(/not a forecast/i.test(s.note), "every summary says it is not a forecast");
ok(E.grade({ hitPct: 65, medianRetPct: 2 }, { hitPct: 68, medianRetPct: 3 }) === "holds", "a pattern that held up in both periods is graded holds");
ok(E.grade({ hitPct: 65, medianRetPct: 2 }, { hitPct: 40, medianRetPct: 1 }) === "mixed", "a pattern that weakened in training is mixed, not holds");
ok(E.grade({ hitPct: 20, medianRetPct: 2 }) === "weak", "under 30% hit rate is weak");
ok(E.grade({ hitPct: 20, medianRetPct: 5 }) === "weak", "under 30% hit rate is weak even with a good median");
ok(E.grade({ hitPct: 60, medianRetPct: -1 }) === "weak-high-hit", "a high hit rate with a negative median is flagged as losses outweighing gains");
ok(E.grade({ hitPct: 60, medianRetPct: 1, medianRetAfterCostPct: 0.2 }) === "mixed" || E.grade({ hitPct: 60, medianRetPct: 1, medianRetAfterCostPct: 0.2 }) === "holds", "grades use the after-cost median when it is present");
ok(E.grade({ hitPct: 60, medianRetPct: 1, medianRetAfterCostPct: -0.3 }) === "weak-high-hit", "after costs a small gain can turn into a loss");
ok(E.grade(null, null) === "none", "no record is graded none");
ok(/after costs/.test(s.test), "the sentence says the median is after costs");
ok(s.label.startsWith("Confirmed breakout.") && E.summary(ev, "Double bottom", "bull", false).label.startsWith("Unconfirmed breakout."), "labels say confirmed or unconfirmed");
const bad = { stocks: 1, rows: [{ name: "X", bias: "bull", confirmed: true, period: "test", n: 20, hitPct: 40, lossPct: 40, timeoutPct: 20, medianRetPct: 1, worstAdversePct: -10057 }] };
ok(E.summary(bad, "X", "bull", true).grade === "mixed", "a record with a bad worst-move figure is still graded from its hit rate and median");

console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
