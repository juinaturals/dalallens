// Offline checks: data labels, and the News Impact error state (failed requests and retry).
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const read = (f) => readFileSync(join(here, "../public", f), "utf8");
let fails = 0;
const check = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const MIN = 6e4, NOW = Date.UTC(2026, 11, 18, 12, 0);

// ---- labels ----
const sl = { window: {} }; sl.window = sl; vm.createContext(sl); vm.runInContext(read("labels.js"), sl);
const L = sl.DLLabel;
check(L.label({ source: "nse", at: NOW - 2 * MIN, now: NOW }) === "NSE live, 2 min ago", "fresh NSE price is labelled live with its age");
check(L.label({ source: "yahoo_delayed", at: NOW - 5 * MIN, now: NOW }) === "Yahoo, 15 minutes late, 5 min ago", "delayed source keeps its delay note");
check(L.label({ source: "nse", at: NOW - 45 * MIN, now: NOW }).endsWith("(may be out of date)"), "old live price is flagged as possibly out of date");
check(L.label({ source: "nse_close", at: NOW - 20 * 60 * MIN, now: NOW }) === "NSE last close, 20 min ago".replace("20 min ago", L.ago(NOW - 20 * 60 * MIN, NOW)), "last close shows its age");
check(!L.label({ source: "nse_close", at: NOW - 5 * 60 * MIN, now: NOW }).includes("out of date"), "last close is not flagged within a day");
check(L.label({ source: "news" }) === "Google News and business feeds, time unknown", "missing time is said plainly");
check(L.label({ source: "mystery", at: NOW, now: NOW }) === "mystery, just now", "unknown source name is shown as given");
check(L.ago(NOW - 90 * MIN, NOW) === "2 h ago" && L.ago(NOW - 3 * 24 * 60 * MIN, NOW) === "3 days ago", "age wording for hours and days");

// ---- News Impact error state ----
function newsSandbox(fetchImpl) {
  const s = { console, Math, Date, JSON, Array, Number, String, Object, Set, Map, RegExp, isFinite, Promise, Error,
    setTimeout() {}, setInterval() {}, TABS: [], ICON: {}, tab: "News Impact", render() {}, nav() {}, $: () => ({}),
    toast() {}, dlSbBadge() {}, confirm: () => true, navigator: { onLine: true }, fetch: fetchImpl, DLLabel: L };
  s.window = s; vm.createContext(s); vm.runInContext(read("newsdesk.js"), s); return s;
}
const ok = async (u) => ({ ok: true, json: async () => ({ items: [{ title: "Crude prices rise", date: new Date(NOW - 3 * MIN).toISOString(), score: 1, link: "" }] }) });
const bad = async () => { throw new Error("network down"); };

const allFail = newsSandbox(async (u) => (u.startsWith("/api/news") ? bad() : { json: async () => [] }));
await allFail.DLNews.refresh();
let html = allFail.DLNews.page();
check(/News sources are not responding/.test(html) && /Retry/.test(html), "all requests failing shows an error with Retry");
check(!/Headlines: /.test(html) && /Headlines were last loaded|Not scanned yet/.test(html), "failed scan does not claim fresh headlines");

let calls = 0; // news requests alternate: success, failure, success
const someFail = newsSandbox(async (u) => { if (!u.startsWith("/api/news")) return { json: async () => [] }; calls++; return calls % 2 === 0 ? bad() : ok(u); });
await someFail.DLNews.refresh();
html = someFail.DLNews.page();
check(/of 3 news requests did not load/.test(html) && /Retry/.test(html), "partial failure reports how many requests failed");

const allOk = newsSandbox(async (u) => (u.startsWith("/api/news") ? ok(u) : { json: async () => [] }));
await allOk.DLNews.refresh();
html = allOk.DLNews.page();
check(!/did not load|not responding|offline/.test(html), "a clean scan shows no error block");
check(/Headlines: Google News and business feeds, just now/.test(html), "a clean scan shows the data label with its age");

const offline = newsSandbox(async (u) => (u.startsWith("/api/news") ? bad() : { json: async () => [] }));
offline.navigator.onLine = false;
await offline.DLNews.refresh();
check(/appear to be offline/.test(offline.DLNews.page()), "offline browser gets an offline message");

console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
process.exit(fails ? 1 : 0);
