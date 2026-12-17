// Offline checks for the chart pattern scan (now inside public/patterns.js, the single pattern engine).
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let fails = 0;
const check = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };

const sb = { console, Math, Date, Set, Map, Array, Number, String, Object, Promise, module: { exports: {} }, window: {} };
sb.window = sb;
vm.createContext(sb);
vm.runInContext(readFileSync(join(root, "public/patterns.js"), "utf8"), sb);
const D = sb.DLDetect;
check(sb.DLPatterns && typeof sb.DLPatterns.scan === "function", "the scan is part of DLPatterns (one engine)");
check(D && typeof D.analyse === "function", "DLDetect.analyse is exposed");

// Bars in the shape the chart page uses: { time, open, high, low, close, volume }
function bars(points, stepsPerLeg = 6) {
  const closes = [];
  for (let k = 0; k < points.length - 1; k++)
    for (let s = 0; s < stepsPerLeg; s++) closes.push(points[k] + ((points[k + 1] - points[k]) * s) / stepsPerLeg);
  closes.push(points.at(-1));
  return closes.map((c, i) => ({ time: 1600000000 + i * 86400, open: c, close: c, high: c * 1.005, low: c * 0.995, volume: 1000 }));
}

// Empty input and too little data
check(D.analyse([]) === null, "no candles gives null (not an error)");
check(D.analyse(bars([100, 101], 2)) === null || typeof D.analyse(bars([100, 101], 2)) === "object", "very short input does not throw");

// A double bottom that has just broken out
const db = bars([130, 100, 120, 100.5, 125, 118], 9);
const r = D.analyse(db);
check(r && Array.isArray(r.list), "analysis returns a list of patterns");
check(r && r.list.some((p) => /Double bottom/.test(p.name)), `double bottom is listed (${r ? r.list.map((p) => p.name).join(", ") : "none"})`);
check(r && r.list.every((p) => typeof p.target === "number" && typeof p.stop === "number"), "every pattern has a target and a stop");
const flat = D.analyse(bars([100], 1).concat(Array(120).fill(null).map((_, i) => ({ time: 1600000000 + (i + 2) * 86400, open: 100, close: 100, high: 100.5, low: 99.5, volume: 1000 }))));
check(flat && flat.list.length === 0, "flat prices give no chart pattern");

console.log(fails ? `\n${fails} FAILED` : "\nAll detector checks passed.");
process.exit(fails ? 1 : 0);
