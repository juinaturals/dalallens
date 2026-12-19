// Offline checks: unfilled paper orders expire at the session end; GTC orders stay open.
import { readFileSync } from "fs";
import vm from "vm";
const src = readFileSync(new URL("../public/paper2.js", import.meta.url), "utf8");
const ctx = { console, Date, Math, JSON, Number, String, Object, Array, Set, Map, Error, localStorage: { getItem: () => null, setItem() {} } };
vm.createContext(ctx);
vm.runInContext(src, ctx);
const P = ctx.DLP2;
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const at = s => Date.parse(s); // IST timestamps
const FRI_10 = at("2026-12-18T10:00:00+05:30"), FRI_11 = at("2026-12-18T11:00:00+05:30");
const FRI_1525 = at("2026-12-18T15:25:00+05:30"), FRI_1600 = at("2026-12-18T16:00:00+05:30");
const FRI_1630 = at("2026-12-18T16:30:00+05:30"), MON_0930 = at("2026-12-21T09:30:00+05:30");
const MON_1000 = at("2026-12-21T10:00:00+05:30");
const prices = { ABC: 100 };
function openLimit(a, now, gtc) {
  const r = P.place(a, { s: "ABC", q: 1, prod: "CNC", side: "BUY", type: "LIMIT", price: 50, gtc }, 100);
  return r;
}
function fresh() { return P.fresh(100000); }
function placeAt(a, when, gtc) {
  // place uses Date.now() for the order time, so stamp it after placing
  const realNow = Date.now; Date.now = () => when;
  try { return openLimit(a, when, gtc); } finally { Date.now = realNow; }
}
function tickAt(a, when) { return P.tick(a, prices, when); }
// 1. day order stays open during the session
{ const a = fresh(); placeAt(a, FRI_10);
  tickAt(a, FRI_11); ok(a.orders[0].status === "OPEN", "day order stays open during the session"); }
// 2. day order placed before the cutoff expires at the 3:20 pm cutoff
{ const a = fresh(); placeAt(a, FRI_10);
  tickAt(a, FRI_1525); ok(a.orders[0].status === "EXPIRED", "day order expires after 3:20 pm"); }
// 3. GTC order is not expired
{ const a = fresh(); placeAt(a, FRI_10, true);
  tickAt(a, FRI_1525); ok(a.orders[0].status === "OPEN", "GTC order stays open after 3:20 pm"); }
// 4. order from an earlier session expires on the next session
{ const a = fresh(); placeAt(a, FRI_10);
  tickAt(a, MON_0930); ok(a.orders[0].status === "EXPIRED", "unfilled order from Friday expires by Monday"); }
// 5. order placed after the cutoff stays open until the next session
{ const a = fresh(); placeAt(a, FRI_1600);
  tickAt(a, FRI_1630); ok(a.orders[0].status === "OPEN", "order placed after 3:20 pm stays open until next session"); }
// 6. ... and expires at the next session
{ const a = fresh(); placeAt(a, FRI_1600);
  tickAt(a, MON_1000); ok(a.orders[0].status === "EXPIRED", "after-cutoff order expires on the next session"); }
// 7. fills still work
{ const a = fresh(); const r = P.place(a, { s: "ABC", q: 1, prod: "CNC", side: "BUY", type: "MARKET" }, 100);
  ok(r.o && r.o.status !== "EXPIRED", "market orders still fill normally"); }
console.log(fails ? `${fails} FAILED` : "ALL PASS");
process.exit(fails ? 1 : 0);
