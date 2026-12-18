// Offline checks: equity curve geometry and the journal CSV export.
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
let fails = 0;
const check = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const s = { console, Math, Date, JSON, Array, Number, String, Object, Set, isFinite, Promise, Error, document: { addEventListener() {} }, localStorage: {}, fetch() {}, TABS: [], ICON: {}, tab: "Screener", render() {}, nav() {}, $: () => ({}), setTimeout() {} };
s.window = s; vm.createContext(s);
vm.runInContext(readFileSync(join(here, "../public/tools.js"), "utf8"), s);
const P = s.DLKit.practice;

const g = P.curvePath([{ equity: 100 }, { equity: 120 }, { equity: 90 }], 600, 160, 8);
check(g.ok && g.d.startsWith("M8.0 ") && (g.d.match(/L/g) || []).length === 2, "curve path has a start point and one line per later point");
check(g.min === 90 && g.max === 120, "curve reports its low and high");
const x = g.d.split(" ");
check(x[0] === "M8.0" && x[x.length - 2].startsWith("L592"), "curve spans the full width with padding");
check(P.curvePath([{ equity: 100 }]).ok === false, "one point is not drawn");
const flat = P.curvePath([{ equity: 100 }, { equity: 100 }]);
check(flat.ok && !/NaN/.test(flat.d), "a flat curve draws without dividing by zero");
const ys = P.curvePath([{ equity: 100 }, { equity: 200 }]).d.split(" ");
check(ys[1].endsWith("152.0") && ys[3].endsWith("8.0"), "highest value sits at the top pad, lowest at the bottom");

let st = P.newPractice(100000);
st = P.practiceTrade(st, { s: "TCS", side: "buy", q: 10, price: 1000, at: Date.UTC(2026, 11, 1) }).state;
const sell = P.practiceTrade(st, { s: "TCS", side: "sell", q: 10, price: 1100, tags: "breakout, stop hit", note: 'said "exit", then sold', at: Date.UTC(2026, 11, 5) });
const csv = P.journalCsv(sell.state).split("\n");
check(csv[0] === "date,symbol,side,quantity,price,realised,tags,note", "journal has a header row");
check(csv.length === 3, "one row per trade");
check(csv[1].startsWith('"2026-12-01","TCS","buy","10","1000","",""'), "buy row has no realised value");
check(csv[2].includes('"1000.00"') && csv[2].includes('"breakout; stop hit"'), "sell row has realised P&L and tags");
check(csv[2].includes('"said ""exit"", then sold"'), "quotes inside notes are escaped");
check(P.journalCsv(P.newPractice(1000)) === "date,symbol,side,quantity,price,realised,tags,note", "empty journal is just the header");

console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
process.exit(fails ? 1 : 0);
