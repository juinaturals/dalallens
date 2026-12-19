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

console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
