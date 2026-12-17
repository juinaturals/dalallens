// Offline checks for public/patterns.js: detection on known shapes, causal pivots, and the backtest.
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let fails = 0;
const check = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };

const sb = { console, Math, Date, Set, Map, Array, Number, String, Object, module: { exports: {} }, window: {} };
sb.window = sb;
vm.createContext(sb);
vm.runInContext(readFileSync(join(root, "public/patterns.js"), "utf8"), sb);
const P = sb.window.DLPatterns;

// Build a series from a list of closes. Each bar's high/low sit 0.5 percent around the close.
function series(closes) {
  const t = closes.map((_, i) => 1600000000 + i * 86400);
  return {
    t, o: closes.slice(), c: closes.slice(),
    h: closes.map((c) => c * 1.005), l: closes.map((c) => c * 0.995),
    v: closes.map(() => 1000),
  };
}
// Straight-line legs between turning points.
function path(points, stepsPerLeg = 6) {
  const out = [];
  for (let k = 0; k < points.length - 1; k++) {
    const [a, b] = [points[k], points[k + 1]];
    for (let s = 0; s < stepsPerLeg; s++) out.push(a + ((b - a) * s) / stepsPerLeg);
  }
  out.push(points[points.length - 1]);
  return out;
}

// 1. Double bottom: 100 -> 120 -> 100.5 -> 125 (breaks above the 120 neckline)
const db = series(path([130, 100, 120, 100.5, 125, 118]));
const adb = P.analyse(db, "D", { window: 400 });
check(adb && adb.latest && adb.latest.type === "double_bottom", `double bottom detected (${adb && adb.latest ? adb.latest.type : "none"})`);
check(adb && adb.latest && Math.abs(adb.latest.neck - 120 * 1.0) < 1.5, `neckline is the middle peak (${adb.latest && adb.latest.neck.toFixed(1)})`);
check(adb && adb.latest && adb.latest.target > adb.latest.neck, "bullish target is above the neckline");

// 2. Double top: 100 -> 80 -> 99.5 -> 75 (breaks below the 80 neckline)
const dt = series(path([70, 100, 80, 99.5, 75, 82]));
const adt = P.analyse(dt, "D", { window: 400 });
check(adt && adt.latest && adt.latest.type === "double_top", `double top detected (${adt && adt.latest ? adt.latest.type : "none"})`);

// 3. Head and shoulders: shoulders 110, head 130, shoulders 110, necklines around 100
const hs = series(path([90, 100, 110, 100, 130, 100, 110, 96]));
const ahs = P.analyse(hs, "D", { window: 400 });
check(ahs && ahs.latest && ahs.latest.type === "head_shoulders", `head and shoulders detected (${ahs && ahs.latest ? ahs.latest.type : "none"})`);
check(ahs && ahs.latest && ahs.latest.target < ahs.latest.neck, "head and shoulders target is below the neckline");

// 4. Causal: pivots are only used after they are confirmed. A series cut before the breakout must not show the breakout.
const cut = series(path([130, 100, 120, 100.5, 118]));
const acut = P.analyse(cut, "D", { window: 400 });
check(!acut || !acut.latest || !acut.latest.breakout, "before the breakout bar, the pattern is not shown as broken out");

// 5. Backtest: repeating the double bottom gives signals and a rate between 0 and 1
const rep = [];
for (let k = 0; k < 6; k++) rep.push(...path([100, 120, 100.5, 125, 119], 6));
const arep = P.analyse(series(rep), "D", { window: 400 });
check(arep && arep.stats.all.n >= 2, `backtest finds repeated breakouts (${arep && arep.stats.all.n})`);
const hr = arep && arep.stats.all.hitRate;
check(hr != null && hr >= 0 && hr <= 1, `hit rate is a fraction (${hr})`);
check(arep && arep.recent.every((s) => ["target", "stop", "timeout"].includes(s.result)), "every signal has a result");

// 6. Too short, and flat prices
check(P.analyse(series([1, 2, 3]), "D") === null, "too little data gives no analysis");
const flat = P.analyse(series(Array(200).fill(100)), "D");
check(flat && !flat.latest && flat.stats.all.n === 0, "flat prices: no pattern and no signals");

// 7. HTML is produced and carries the disclaimer
const h = P.html(adb);
check(h.includes("not a forecast"), "panel text says it is a record, not a forecast");

console.log(fails ? `\n${fails} FAILED` : "\nAll pattern checks passed.");
process.exit(fails ? 1 : 0);
