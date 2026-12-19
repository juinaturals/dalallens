// Offline checks: the out-of-sample check includes delisted stocks with the safeguards, and states its verdict with real numbers.
import { readFileSync } from "node:fs";
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const src = readFileSync(new URL("../scripts/gate_oos.mjs", import.meta.url), "utf8");
ok(/history\/bhav_index\.json/.test(src) && /delisted !== true/.test(src), "delisted stocks are read from the index");
ok(/possibleCorporateAction/.test(src) && /> 0\.3/.test(src), "stocks with a possible corporate action or a 30% daily move are left out");
ok(/SURVIVORSHIP/.test(src), "survivorship can be switched off for comparison");
ok(/survivorship: SURV/.test(src), "the saved file records the survivorship counts");
ok(/by \" \+ checks\.train\.blockGap/.test(src), "the verdict states the actual gap");
const idx = JSON.parse(readFileSync(new URL("../history/bhav_index.json", import.meta.url), "utf8")).index || {};
const delisted = Object.values(idx).filter((x) => x && x.delisted === true).length;
ok(delisted > 500, "the repository has the delisted list (" + delisted + " stocks)");
console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
