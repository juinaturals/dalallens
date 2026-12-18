// Offline checks for the Tools tab logic: what-if, search, backup and restore.
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
let fails = 0;
const check = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const near = (a, b) => Math.abs(a - b) < 1e-6;
const s = { console, Math, Date, JSON, Array, Number, String, Object, Set, isFinite, Promise, document: { addEventListener() {} }, localStorage: {}, fetch() {}, TABS: [], ICON: {}, tab: "Screener", render() {}, nav() {}, $: () => ({}), setTimeout() {} };
s.window = s; vm.createContext(s);
vm.runInContext(readFileSync(join(here, "../public/tools.js"), "utf8"), s);
const K = s.DLKit;

check(s.TABS.includes("Tools"), "Tools tab registered");
const holds = [{ s: "TCS", q: 10, a: 3000 }, { s: "INFY", q: 20, a: 1000 }];
const sectors = { TCS: "IT", INFY: "IT" };
const prices = { TCS: 3500, INFY: 1200 };

let r = K.whatIf(holds, sectors, prices, { s: "tcs", side: "buy", q: 5, price: 3600 });
check(r.ok && near(r.holdingsBefore, 35000 + 24000), "holdings value uses today's prices");
check(near(r.cashChange, -18000), "buy shows cash outflow");
check(near(r.holdingsAfter, 15 * 3500 + 24000), "buy adds 5 shares and values all holdings at today's price (76,500)");
check(r.sectors.length === 1 && r.sectors[0].sector === "IT" && near(r.sectors[0].after, 100), "single-sector mix after the trade is 100%");

r = K.whatIf(holds, sectors, prices, { s: "INFY", side: "sell", q: 20 });
check(r.ok && near(r.cashChange, 24000) && near(r.holdingsAfter, 35000), "selling a whole position removes it and returns cash");
check(K.whatIf(holds, sectors, prices, { s: "INFY", side: "sell", q: 25 }).ok === false, "cannot sell more than held");
check(K.whatIf(holds, sectors, prices, { s: "WIPRO", side: "sell", q: 1 }).ok === false, "cannot sell a stock not held");
check(K.whatIf(holds, sectors, prices, { s: "TCS", side: "buy", q: 0 }).ok === false, "quantity must be above zero");
check(K.whatIf([], sectors, {}, { s: "NEW", side: "buy", q: 1 }).ok === false, "price needed when no price or holding exists");
r = K.whatIf(holds, { TCS: "IT", INFY: "IT", HDFCBANK: "Bank" }, prices, { s: "HDFCBANK", side: "buy", q: 10, price: 1500 });
check(r.ok && r.sectors.some(x => x.sector === "Bank" && near(x.after, 15000 / r.holdingsAfter * 100)), "a new sector appears in the mix");

const uni = [{ symbol: "TCS", name: "Tata Consultancy Services", sector: "IT" }, { symbol: "TATAMOTORS", name: "Tata Motors", sector: "Auto" }, { symbol: "TATASTEEL", name: "Tata Steel", sector: "Metals" }, { symbol: "HDFCBANK", name: "HDFC Bank", sector: "Bank" }];
const hits = K.searchUniverse(uni, "tcs");
check(hits[0].symbol === "TCS", "exact symbol ranks first");
check(K.searchUniverse(uni, "tata").map(x => x.symbol).slice(0, 3).join() === "TATAMOTORS,TATASTEEL,TCS", "name prefix matches, sorted by symbol");
check(K.searchUniverse(uni, "bank")[0].symbol === "HDFCBANK", "sector or name fragment finds stocks");
check(K.searchUniverse(uni, "   ").length === 0, "empty query returns nothing");
check(K.searchUniverse(uni, "zzz").length === 0, "no match returns nothing");

const store = { dl_holds: JSON.stringify(holds), dl_watch: JSON.stringify(["TCS"]), dl_bud: "50000", dl_secret: "x" };
const text = K.makeBackup(k => (k in store ? store[k] : null), Date.UTC(2026, 11, 18));
const back = JSON.parse(text);
check(back.app === "dalallens-backup" && back.version === 1 && back.data.dl_holds.length === 2, "backup holds the saved keys");
check(!("dl_secret" in back.data), "backup leaves out keys it does not own");
const rr = K.parseBackup(text);
check(rr.ok && rr.restored.includes("dl_holds") && rr.restored.includes("dl_bud"), "backup round-trips through restore");
check(K.parseBackup("not json").ok === false, "rejects text that is not JSON");
check(K.parseBackup('{"app":"other","version":1,"data":{}}').ok === false, "rejects files from other apps");
check(K.parseBackup('{"app":"dalallens-backup","version":1,"data":{"dl_holds":[{"s":"TCS","q":0,"a":5}]}}').ok === false, "rejects invalid holdings");
check(K.parseBackup('{"app":"dalallens-backup","version":1,"data":{"dl_watch":"TCS"}}').ok === false, "rejects a list key with the wrong type");
check(K.parseBackup('{"app":"dalallens-backup","version":1,"data":{"dl_bud":"5000"}}').ok === false, "rejects a number key with the wrong type");
check(K.parseBackup('{"app":"dalallens-backup","version":1,"data":{"evil":1,"dl_watch":["A"]}}').restored.join() === "dl_watch", "unknown keys are ignored on restore");

// Live prices come from the portfolio's price function, not a stale global.
{
  const live = { TCS: 3500, INFY: 0 };
  const ls2 = { dl_holds: JSON.stringify([{ s: "TCS", q: 1, a: 3000 }, { s: "INFY", q: 1, a: 1000 }]), dl_practice: JSON.stringify({ capital: 1, cash: 1, lots: { HDFC: { q: 1, avg: 5 } }, trades: [] }) };
  const s3 = { console, Math, Date, JSON, Array, Number, String, Object, Set, isFinite, Promise, Error, document: { addEventListener() {} }, localStorage: { getItem: (k) => (k in ls2 ? ls2[k] : null), setItem() {}, removeItem() {} }, fetch() {}, TABS: [], ICON: {}, tab: "Screener", render() {}, nav() {}, $: () => ({}), setTimeout() {}, dlPx: (sym) => live[sym] };
  s3.window = s3; vm.createContext(s3);
  vm.runInContext(readFileSync(join(here, "../public/tools.js"), "utf8"), s3);
  const pr = s3.DLKit.pricesNow();
  check(pr.TCS === 3500 && !("INFY" in pr), "pricesNow uses live prices and skips a stock priced at zero");
  check(pr.HDFC === undefined, "practice-only stock without a live price is left out");
}
console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
process.exit(fails ? 1 : 0);
