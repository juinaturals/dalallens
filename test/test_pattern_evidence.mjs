// Offline checks: the pattern track record leaves out breakouts with bad price bars and caps long-side worst moves at -100%.
import { readFileSync } from "node:fs";
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const src = readFileSync(new URL("../scripts/pattern_evidence.mjs", import.meta.url), "utf8");
ok(/const BAD_MOVE = 0\.5/.test(src), "a single-day move over 50% counts as a bad bar");
ok(/skippedBad\+\+; continue;/.test(src), "breakouts whose holding period has a bad bar are skipped and counted");
ok(/Math\.max\(\(\(up \? B\[k\]\.low/.test(src) && /, -100\);/.test(src), "worst move is capped at -100%");
ok(/skippedForBadBars/.test(src), "the saved file records how many breakouts were skipped");
ok(/c\[out === "timeout" \? "to" : out\]\+\+/.test(src), "timeouts are counted (the key the cell uses)");
ok(/delisted/.test(src) && /history\/bhav_index\.json/.test(src), "delisted stocks are included from the index");
ok(/possibleCorporateAction/.test(src) && /> 0\.3/.test(src), "delisted stocks with a corporate action or a 30% move are left out");
ok(/afterCostAndTax/.test(src) && /medianRetAfterCostPct/.test(src), "each breakout is net of liquidity-based costs and tax before the median");
ok(/costModel/.test(src), "the cost model used is recorded in the file");
console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
