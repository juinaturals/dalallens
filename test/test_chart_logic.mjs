// Offline checks for public/chart-logic.js: alerts (crossing), compare lines, and replay steps.
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let fails = 0;
const check = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };

const sb = { console, Math, Date, Map, Array, Number, String, Object, Error, JSON, module: { exports: {} }, window: {} };
sb.window = sb;
vm.createContext(sb);
vm.runInContext(readFileSync(join(root, "public/chart-logic.js"), "utf8"), sb);
const C = sb.ChartLogic;

// Storage round trip
const mem = new Map();
const st = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)) };
C.saveAlerts(st, [C.makeAlert("TCS", "above", 4000, 1)]);
const got = C.loadAlerts(st);
check(got.length === 1 && got[0].sym === "TCS" && got[0].value === 4000, "alerts are saved and loaded");
mem.set("dl-alerts", "{broken");
check(C.loadAlerts(st).length === 0, "corrupt alert data gives an empty list");

// Creating alerts: validation
let bad = 0;
try { C.makeAlert("X", "sideways", 10); } catch (e) { bad++; }
try { C.makeAlert("X", "above", -5); } catch (e) { bad++; }
try { C.makeAlert("X", "above", "abc"); } catch (e) { bad++; }
check(bad === 3, "bad direction, price, or number are rejected");
check(C.makeAlert("tcs", "below", "3500").sym === "TCS", "symbols are stored in capitals");

// Crossing: fires once when price moves through the level
let a = [C.makeAlert("TCS", "above", 100, 1)];
let r = C.evaluateAlerts(a, "TCS", 95, 2); a = r.alerts;
check(r.fired.length === 0, "below the level: nothing fires");
r = C.evaluateAlerts(a, "TCS", 101, 3); a = r.alerts;
check(r.fired.length === 1 && a[0].fired === true, "crossing above fires the alert");
r = C.evaluateAlerts(a, "TCS", 105, 4); a = r.alerts;
check(r.fired.length === 0, "an alert fires only once");

// Starting already above the level must not fire (it did not cross)
let b = [C.makeAlert("TCS", "above", 100, 1)];
r = C.evaluateAlerts(b, "TCS", 120, 2);
check(r.fired.length === 0, "starting above the level does not fire (no crossing)");

// Below alerts
let c = [C.makeAlert("TCS", "below", 100, 1)];
r = C.evaluateAlerts(c, "TCS", 110, 2); c = r.alerts;
r = C.evaluateAlerts(c, "TCS", 99, 3);
check(r.fired.length === 1, "crossing below fires a below alert");

// Other symbols are not affected
let d = [C.makeAlert("INFY", "above", 100, 1)];
r = C.evaluateAlerts(d, "TCS", 150, 2);
check(r.fired.length === 0, "alerts for other symbols are untouched");

// Compare: both series as percent from their first shared bar
const main = [{ time: 1, close: 100 }, { time: 2, close: 110 }, { time: 3, close: 121 }];
const cmp = [{ time: 2, close: 50 }, { time: 3, close: 55 }, { time: 4, close: 60 }];
const cl = C.compareLines(main, cmp);
check(cl.main.length === 2 && cl.main[0].time === 2, "compare keeps only bars present in both series");
check(Math.abs(cl.main[0].value - 0) < 1e-9 && Math.abs(cl.main[1].value - 10) < 1e-9, "main series starts at 0% and moves to +10%");
check(Math.abs(cl.cmp[1].value - 10) < 1e-9, "compare series is percent from its own first shared bar");
check(C.compareLines(main, [{ time: 9, close: 1 }]).main.length === 0, "no shared bars gives empty compare lines");

// Replay steps stay inside the data
check(C.replayStep(0, 10, -1) === 0, "replay cannot go before the first bar");
check(C.replayStep(9, 10, 1) === 9, "replay cannot go past the last bar");
check(C.replayStep(4, 10, 1) === 5 && C.replayStep(4, 10, -1) === 3, "replay steps one bar forward or back");
check(C.replayStart(2500, 300) === 2199, "replay starts about 300 bars from the end");
check(C.replayStart(40, 300) === 39, "short history starts at the last bar");


// Measure
const ms = C.measure({ time: 1600000000, value: 100 }, { time: 1600000000 + 10 * 86400, value: 110 });
check(Math.abs(ms.pct - 10) < 1e-9 && ms.days === 10 && ms.up, "measure gives percent and days between two points");
check(C.measure({ time: 1, value: 0 }, { time: 2, value: 5 }).pct === null, "measure from zero gives no percent (no divide by zero)");
const down = C.measure({ time: 5 * 86400, value: 100 }, { time: 1 * 86400, value: 90 });
check(down.days === -4 && Math.abs(down.pct + 10) < 1e-9 && down.up === false, "measure going down is reported as down");

// Magnet snapping
const bar = { open: 100, high: 110, low: 95, close: 104 };
check(C.snapToBar(bar, 109) === 110, "magnet snaps to the nearest high");
check(C.snapToBar(bar, 96) === 95, "magnet snaps to the nearest low");
check(C.snapToBar(bar, 102.4) === 104 || C.snapToBar(bar, 102.4) === 100, "magnet picks a real open or close, never an in-between price");
check(C.snapToBar(null, 50) === 50, "no bar means the price is unchanged");

// Anchored VWAP
const vb = [
  { time: 1, high: 10, low: 10, close: 10, volume: 100 },
  { time: 2, high: 20, low: 20, close: 20, volume: 100 },
  { time: 3, high: 30, low: 30, close: 30, volume: 300 },
];
const av = C.anchoredVwap(vb, 2);
check(av[0] === null && Math.abs(av[1] - 20) < 1e-9, "anchored VWAP is empty before the anchor and starts at the anchor bar");
check(Math.abs(av[2] - (20 * 100 + 30 * 300) / 400) < 1e-9, "anchored VWAP weights each bar by its volume");
check(C.anchoredVwap(vb, 99).every((v) => v === null), "an anchor after the data gives no values");

// Templates
const tm = new Map();
const tst = { getItem: (k) => (tm.has(k) ? tm.get(k) : null), setItem: (k, v) => tm.set(k, String(v)) };
C.saveTemplate(tst, "  Trend <b>set</b> ", { on: ["SMA50", "RSI"], type: "Line", logMode: true });
const tl = C.loadTemplates(tst);
check(tl.length === 1 && tl[0].name === "Trend set" && tl[0].on.join() === "SMA50,RSI", "a template is saved with a cleaned name and its indicators");
C.saveTemplate(tst, "Trend set", { on: ["EMA21"] });
check(C.loadTemplates(tst).length === 1 && C.loadTemplates(tst)[0].on[0] === "EMA21", "saving the same name replaces the template");
let tbad = 0;
try { C.saveTemplate(tst, "   ", {}); } catch (e) { tbad++; }
for (let i = 0; i < 25; i++) { try { C.saveTemplate(tst, "t" + i, {}); } catch (e) { tbad++; } }
check(tbad > 0 && C.loadTemplates(tst).length <= 20, "empty names are refused and the list stops at 20");
check(C.deleteTemplate(tst, "t1").every((t) => t.name !== "t1"), "a template can be deleted");

// Undo and freshness
const mk = [{ k: "h" }, { k: "t" }];
const after = C.undoDrawing(mk);
check(after.length === 1 && mk.length === 2, "undo removes the last drawing and leaves the original list alone");
check(C.undoDrawing([]).length === 0, "undo on an empty list does nothing");
const today = Date.UTC(2026, 11, 17, 6, 0, 0); // 17 Dec 2026, 11:30 IST
const barToday = Date.UTC(2026, 11, 17) / 1000 - 19800 + 19800;
check(/today/.test(C.freshness(Date.UTC(2026, 11, 17) / 1000, today)), "a bar from today says today");
check(/yesterday/.test(C.freshness(Date.UTC(2026, 11, 16) / 1000, today)), "a bar from yesterday says yesterday");
check(C.freshness(null, today) === "No data", "no data is reported plainly");


// Relative strength vs a benchmark, rebased to 100
const stock = [{ time: 1, close: 100 }, { time: 2, close: 120 }, { time: 3, close: 150 }];
const nifty = [{ time: 1, close: 1000 }, { time: 2, close: 1100 }, { time: 3, close: 1000 }];
const rs = C.relativeStrength(stock, nifty);
check(rs.length === 3 && Math.abs(rs[0].value - 100) < 1e-9, "relative strength starts at 100 on the first shared bar");
check(Math.abs(rs[1].value - (100 * 1.2 / 1.1)) < 1e-9, "a stock up 20% while Nifty is up 10% reads about 109");
check(rs[2].value > rs[1].value, "relative strength rises when the stock beats the index on the last bar");
check(C.relativeStrength(stock, [{ time: 9, close: 5 }]).length === 0, "no shared bars gives no relative strength");

// Merging the packed history with the recent bars
const day = (d) => 1600000000 + d * 86400;
const longB = [1, 2, 3, 4, 5].map((d) => ({ time: day(d), open: 1, high: 1, low: 1, close: 10 * d, volume: 1 }));
const liveB = [4, 5, 6].map((d) => ({ time: day(d), open: 1, high: 1, low: 1, close: 100 * d, volume: 1 }));
const mg = C.mergeBars(longB, liveB);
check(mg.map((b) => b.time).join() === [1, 2, 3, 4, 5, 6].map(day).join(), "merged history has every day once, in order");
check(mg.find((b) => b.time === day(4)).close === 400 && mg.find((b) => b.time === day(3)).close === 30, "recent bars replace the packed bars from the first recent day on");
check(C.mergeBars(null, liveB) === liveB && C.mergeBars(longB, []) === longB, "missing packed or recent data falls back to the other");

// Client id
const cm = new Map();
const cst = { getItem: (k) => (cm.has(k) ? cm.get(k) : null), setItem: (k, v) => cm.set(k, String(v)) };
const id1 = C.getClientId(cst), id2 = C.getClientId(cst);
check(id1 === id2 && /^[A-Za-z0-9_-]{16,64}$/.test(id1), "the browser keeps one valid client id");
cm.set("dl-client", "bad id!");
const id3 = C.getClientId(cst);
check(/^[A-Za-z0-9_-]{16,64}$/.test(id3) && id3 !== "bad id!", "a broken stored id is replaced");

console.log(fails ? `\n${fails} FAILED` : "\nAll chart logic checks passed.");
process.exit(fails ? 1 : 0);
