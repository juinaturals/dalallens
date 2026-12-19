// Offline check: window.DLNews keeps every method other modules use (Daily Brief calls DLNews.get()).
import { readFileSync } from "node:fs";
import vm from "node:vm";

let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const src = readFileSync(new URL("../public/newsdesk.js", import.meta.url), "utf8");

const s = {
  TABS: [], ICON: {}, tab: "Daily", console, Date, JSON, Math, Set, Promise, setTimeout: () => 0, setInterval: () => 0, clearTimeout() {}, clearInterval() {}, localStorage: { getItem: () => null, setItem() {} },
  document: undefined, $: () => ({}), render() {}, nav() {}, H: [], age: () => "",
  fetch: () => Promise.reject(new Error("offline")),
};
s.window = s;
vm.createContext(s);
let loaded = true;
try { vm.runInContext(src, s, { filename: "newsdesk.js" }); } catch (e) { loaded = false; console.log(e.message); }
ok(loaded, "newsdesk.js loads without error");

const api = s.DLNews || {};
ok(typeof api.get === "function", "DLNews.get is a function (Daily Brief uses it)");
const st = typeof api.get === "function" ? api.get() : null;
ok(st && typeof st === "object" && "f" in st && "busy" in st, "DLNews.get() returns the news state object");
for (const m of ["norm", "dedupe", "confidence", "refresh", "page"]) {
  ok(typeof api[m] === "function", "DLNews." + m + " is a function");
}

console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
