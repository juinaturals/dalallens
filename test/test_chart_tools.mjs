// Offline checks for public/chart-tools.js: Fibonacci levels, drawing SVG, storage, and date handling.
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let fails = 0;
const check = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };

const store = new Map();
const sb = { console, Math, Date, JSON, Array, Number, String, Object, Set, module: { exports: {} }, window: {} };
sb.window = sb;
sb.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
vm.createContext(sb);
vm.runInContext(readFileSync(join(root, "public/chart-tools.js"), "utf8"), sb);
const T = sb.window.DLTools;

check(T && T.MODES.length === 6, "six drawing modes are defined");

// Fibonacci: from 100 (start) to 200 (end): retracement levels measured back from the end
const fl = T.fibLevels(100, 200);
const at = (r) => fl.find((x) => x.r === r).p;
check(Math.abs(at(0) - 200) < 1e-9 && Math.abs(at(1) - 200) < 1e-9 || Math.abs(at(0) - 200) < 1e-9, "0% is the end price");
check(Math.abs(at(0.5) - 150) < 1e-9, "50% level is halfway (150)");
check(Math.abs(at(0.618) - 138.2) < 1e-6, "61.8% level is 138.2");
check(fl.length === 7, "seven Fibonacci levels");

// Pixel helpers: a simple linear map so the expected output is known
const xOf = (t) => (t === "2026-01-01" ? 100 : t === "2026-02-01" ? 300 : null);
const yOf = (p) => (p >= 0 && p <= 400 ? 400 - p : null); // price 100 -> y 300
const a = { t: "2026-01-01", p: 100 };
const b = { t: "2026-02-01", p: 200 };

const trend = T.svgFor(T.makeDrawing("trend", a, b), xOf, yOf, 800);
check(trend.includes('x1="100"') && trend.includes('x2="300"') && trend.includes('y1="300"') && trend.includes('y2="200"'), "trend line sits between the two points");
const lvl = T.svgFor(T.makeDrawing("hline", a), xOf, yOf, 800);
check(lvl.includes('y1="300"') && lvl.includes('x2="800"'), "level runs across the full width at its price");
const box = T.svgFor(T.makeDrawing("rect", a, b), xOf, yOf, 800);
check(box.includes('width="200"') && box.includes('height="100"'), "box has the right size");
const fib = T.svgFor(T.makeDrawing("fib", a, b), xOf, yOf, 800);
check((fib.match(/<line/g) || []).length === 7, "Fibonacci draws seven lines");
const note = T.svgFor(T.makeDrawing("note", a, null, "<b>hi</b>"), xOf, yOf, 800);
check(note.includes("&lt;b&gt;hi&lt;/b&gt;") && !note.includes("<b>"), "note text is escaped (no HTML injection)");
check(T.svgFor(T.makeDrawing("trend", { t: "1999-01-01", p: 1 }, b), xOf, yOf, 800) === "", "a point off the chart is skipped, not drawn at a wrong place");

// Storage round trip per symbol
const d1 = T.makeDrawing("trend", a, b);
T.store.save("AAATECH", [d1]);
const back = T.store.load("AAATECH");
check(back.length === 1 && back[0].type === "trend" && back[0].a.p === 100, "drawings are saved and loaded per symbol");
check(T.store.load("OTHER").length === 0, "another symbol has no drawings");
store.set("dl-draw:BROKEN", "not json");
check(T.store.load("BROKEN").length === 0, "corrupt saved data gives an empty list, not an error");

// Dates from the chart library: string or {year, month, day}
check(T.dateFrom("2026-03-04") === "2026-03-04", "string dates are kept");
check(T.dateFrom({ year: 2026, month: 3, day: 4 }) === "2026-03-04", "object dates are formatted with padding");
check(T.dateFrom(null) === null, "no date gives null");

console.log(fails ? `\n${fails} FAILED` : "\nAll drawing checks passed.");
process.exit(fails ? 1 : 0);
