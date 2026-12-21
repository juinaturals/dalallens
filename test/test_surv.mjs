// Offline checks: "can I get out?" logic (public/surv-core.js).
import { readFileSync } from "node:fs";
import vm from "node:vm";
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const mod = { exports: {} };
vm.runInNewContext(readFileSync(new URL("../public/surv-core.js", import.meta.url), "utf8"), { module: mod, console });
const S = mod.exports;
const series = (moves, start = 100) => { const c = [start]; for (const m of moves) c.push(+(c[c.length - 1] * (1 + m / 100)).toFixed(2)); return c; };
const calm = Array.from({ length: 40 }, (_, i) => (i % 2 ? 0.6 : -0.5));

// circuit detection from closes
let cs = S.circuitStats(series([...calm, -5, -5, -5]));
ok(cs.ok && cs.band === 5 && cs.lowerStreak === 3 && cs.upperStreak === 0, "three 5% lower-circuit closes in a row: band 5, lower streak 3");
cs = S.circuitStats(series([...calm, 10, 10, -0.3]));
ok(cs.band === 10 && cs.lowerStreak === 0 && cs.upperStreak === 0, "a 10% band is inferred; the streak ends when the stock trades freely");
ok(S.circuitStats(series(calm)).band === null, "a calm stock has no inferred band");
ok(S.circuitStats([100, 101]).ok === false, "too few closes: not judged");
ok(S.circuitStats(series([...calm, -5])).band === null, "a single 5% fall is not enough to infer a band");

// time to exit
ok(Math.abs(S.daysToExit(1e6, 1) - 1) < 1e-9, "Rs 10 lakh at Rs 1 crore a day, 10% participation = 1 day");
ok(S.daysToExit(1e6, 0) === null && S.daysToExit(0, 5) === null, "no turnover or no position: no figure, not a made-up one");

// assessments
let a = S.assess({ sym: "X", value: 2e6, tov: 50, surv: {}, band: 20 });
ok(a.level === "low" && a.daysToExit < 1, "liquid stock in a 20% band is low risk");
a = S.assess({ sym: "X", value: 5e5, tov: 2, surv: { gsm: { X: { stage: 3 } } } });
ok(a.level === "high" && a.flags.some((f) => f.kind === "gsm"), "GSM listing is high risk");
a = S.assess({ sym: "X", value: 1e5, tov: 50, surv: { asm: { X: { list: "short", stage: "II" } } } });
ok(a.level === "medium" && a.flags[0].kind === "asm", "ASM stage II is medium");
a = S.assess({ sym: "X", value: 1e5, tov: 50, surv: { asm: { X: { list: "long", stage: "IV" } } } });
ok(a.level === "high", "ASM stage IV is high");
a = S.assess({ sym: "X", value: 1e5, tov: 50, surv: { series: { X: "BZ" } } });
ok(a.level === "high", "BZ series is high");
a = S.assess({ sym: "X", value: 1e5, tov: 50, surv: { series: { X: "BE" } } });
ok(a.level === "medium", "BE series is medium");
a = S.assess({ sym: "X", value: 1e5, tov: 50, circuit: { lowerStreak: 2, upperStreak: 0 } });
ok(a.level === "high" && a.flags.some((f) => f.kind === "lock"), "stuck at the lower circuit is high risk");
a = S.assess({ sym: "X", value: 1e5, tov: 50, circuit: { lowerStreak: 0, upperStreak: 1 } });
ok(a.level === "medium" && a.flags.some((f) => f.kind === "lock-up"), "stuck at the upper circuit hurts buying, medium");
a = S.assess({ sym: "X", value: 1e7, tov: 0.5, surv: {} });
ok(a.level === "high" && a.daysToExit > 10, "a position of 20 days' volume is high risk");
a = S.assess({ sym: "X", value: 1e5, tov: null, surv: {} });
ok(a.level === "unknown", "no turnover data: unknown, not low");
a = S.assess({ sym: "X", value: 1e5, tov: 50, band: 2 });
ok(a.level === "high", "a 2% band is high risk");
ok(S.assess({ sym: "X", value: 1e6, tov: 5, surv: { gsm: { X: {} }, asm: { X: { stage: 1 } } } }).flags[0].level === "high", "flags are sorted worst first");

// buy warning and price band
ok(S.buyWarning(S.assess({ sym: "X", value: 1e5, tov: 50, surv: { gsm: { X: {} } } })).length > 0, "a high-risk stock gets a buy warning");
ok(S.buyWarning(S.assess({ sym: "X", value: 1e5, tov: 50 })) === "", "a low-risk stock gets none");
ok(S.priceBandCheck(106, 100, 5).ok === false && S.priceBandCheck(105, 100, 5).ok === true && S.priceBandCheck(99, 100, null).ok === true, "order price against the circuit band");
console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
