// Offline checks for the News Impact helpers, the Alert centre and chart layouts.
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const read = (f) => readFileSync(join(here, "../public", f), "utf8");
let fails = 0;
const check = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };

function store() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), key: (i) => [...m.keys()][i], get length() { return m.size; } };
}
function sandbox(extra = {}) {
  const s = { console, Math, Date, JSON, Array, Number, String, Object, Set, Map, RegExp, isFinite, Promise, setTimeout() {}, setInterval() {}, localStorage: store(), TABS: [], ICON: {}, tab: "Screener", render() {}, nav() {}, $: () => ({}), getComputedStyle: () => ({ color: "#888" }), ...extra };
  s.window = s; vm.createContext(s); return s;
}

// ---- News Impact helpers ----
const nsb = sandbox();
vm.runInContext(read("newsdesk.js"), nsb);
const ND = nsb.DLNews;
check(ND && typeof ND.dedupe === "function" && typeof ND.confidence === "function", "DLNews helpers exposed");
const dd = ND.dedupe([{ title: "Crude prices rise!" }, { title: "crude prices rise" }, { title: "Rupee falls" }, { title: "" }]);
check(dd.length === 2 && dd[0].title.startsWith("Crude"), "duplicate headlines (case and punctuation) count once; blanks dropped");
check(ND.confidence([], 0).level === "Low", "no net lean gives Low confidence");
const up3 = [{ dir: 1 }, { dir: 1 }, { dir: 1 }];
check(ND.confidence(up3, 2.5).level === "High", "three agreeing headlines and a lean of 2.5 give High");
check(ND.confidence(up3, 1.2).level === "Medium", "three agreeing headlines but a weak lean give Medium");
check(ND.confidence([{ dir: 1 }, { dir: -1 }, { dir: -1 }], 1.5).level === "Low", "one agreeing headline among mixed ones gives Low");
check(/only 1 headline/.test(ND.confidence([{ dir: -1 }], -2).reason), "reason names a single headline");

// ---- Alert centre ----
const ls = store();
const asb = sandbox({ localStorage: ls });
vm.runInContext(read("alertcentre.js"), asb);
const I = asb.DLInbox;
check(asb.TABS.includes("Alerts") && asb.ICON.Alerts, "Alerts tab registered with an icon");
check(I.add({ id: "news:HDFCBANK:up", symbol: "HDFCBANK", text: "positive" }) === true, "add stores an alert");
I.add({ id: "news:HDFCBANK:up", symbol: "HDFCBANK", text: "positive" });
check(I.load().length === 1, "same id is not duplicated");
check(I.unread() === 1, "new alert counts as unread");
I.markRead("news:HDFCBANK:up");
check(I.unread() === 0, "markRead clears the unread count");
I.add({ id: "news:HDFCBANK:up", symbol: "HDFCBANK", text: "negative now" });
check(I.unread() === 1 && I.load()[0].text === "negative now", "changed message makes the alert new again");
I.add({ id: "news:TCS:down", symbol: "TCS", text: "negative" });
I.remove("news:TCS:down");
check(I.load().length === 1, "remove deletes one alert");
for (let i = 0; i < 120; i++) I.add({ id: "x" + i, text: "t" + i });
check(I.load().length === 100 && I.load()[0].id === "x119", "inbox keeps the newest 100");
I.markAllRead();
check(I.unread() === 0, "markAllRead works");
I.clear();
check(I.load().length === 0, "clear empties the inbox");
check(I.add({ text: "no id" }) === false, "alerts without an id are refused");

// ---- chart layouts ----
const cls = store();
const csb = sandbox({ localStorage: cls });
vm.runInContext(read("chart-pro.js"), csb);
const L = csb.DLChart.layouts;
check(L.load("sheet:TCS") === null, "no saved layout returns null");
L.save("sheet:TCS", { tf: "W", overlays: { rsi: true, bb: false, bogus: "yes" } });
const got = L.clean(L.load("sheet:TCS"));
check(got.tf === "W" && got.overlays.rsi === true && got.overlays.bb === false, "saved timeframe and toggles round-trip");
check(!("bogus" in got.overlays), "unknown toggles are dropped");
check(L.clean({ tf: "X" }).tf === "D", "unknown timeframe falls back to Daily");
L.save("sheet:TCS", { tf: "D", overlays: {} });
check(cls.getItem("dl_layout:sheet:TCS") && L.clean(L.load("sheet:TCS")).tf === "D", "layout can be overwritten");
L.reset("sheet:TCS");
check(L.load("sheet:TCS") === null, "reset removes the saved layout");
L.save("broken", null);
check(L.load("broken") !== undefined, "saving bad input does not throw");
check(L.load("other") === null, "layouts are kept per key");

console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
process.exit(fails ? 1 : 0);
