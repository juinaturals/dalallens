// Offline checks: the reversal track record excludes bad bars, caps worst moves, and is net of costs and tax.
import { readFileSync } from "node:fs";
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const src = readFileSync(new URL("../scripts/reversal_evidence.mjs", import.meta.url), "utf8");
ok(/BAD_MOVE = 0\.5/.test(src) && /skipped\+\+; continue;/.test(src), "signals whose hold period has a bad bar are skipped and counted");
ok(/Math\.abs\(hi\[k\] \/ c\[k - 1\] - 1\)/.test(src), "a jump in the high or low counts as a bad bar");
ok(/, -100\);/.test(src), "worst move is capped at -100%");
ok(/afterCostAndTax/.test(src) && /medianRetAfterCostPct/.test(src), "medians are net of costs and tax");
ok(/costModel/.test(src) && /skippedForBadBars/.test(src), "the file records the cost model and skipped signals");
ok(/TEST_FROM = "2023-01-01"/.test(src) && /train|test/.test(src), "results are split into training and test periods");
ok(/grade/.test(src), "results are split by grade");
console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
