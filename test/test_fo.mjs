// Offline checks for src/fo.mjs: reading NSE's option chain JSON, PCR, max pain, ATM, windows and merging.
import { normalizeChain, combine, finishSnap, summarize, chainView, expTime } from "../src/fo.mjs";
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };

const row = (k, exp, ceOI, peOI, ceLtp, peLtp) => ({
  strikePrice: k, expiryDate: exp,
  CE: { strikePrice: k, expiryDate: exp, openInterest: ceOI, changeinOpenInterest: ceOI / 10, totalTradedVolume: 1000, impliedVolatility: 12.5, lastPrice: ceLtp, change: 1, underlyingValue: 24010 },
  PE: { strikePrice: k, expiryDate: exp, openInterest: peOI, changeinOpenInterest: -peOI / 10, totalTradedVolume: 2000, impliedVolatility: 13.5, lastPrice: peLtp, change: -1, underlyingValue: 24010 },
});
const E1 = "30-Dec-2026", E2 = "06-Jan-2027";
const raw = { records: { timestamp: "23-Dec-2026 15:29:58", underlyingValue: 24010.5, expiryDates: [E1, E2], data: [
  row(24100, E1, 500, 100, 60, 150), row(23900, E1, 100, 600, 160, 55), row(24000, E1, 300, 300, 95, 90), row(24000, E2, 50, 50, 120, 118),
] } };

const c = normalizeChain(raw);
ok(!c.err && c.spot === 24010.5 && c.nseTime.startsWith("23-Dec-2026"), "spot and NSE time are read");
ok(c.expiries.join() === E1 + "," + E2, "expiries are sorted by date");
ok(c.byExpiry[E1].map((r) => r.k).join() === "23900,24000,24100", "strikes are sorted ascending within an expiry");
ok(c.byExpiry[E1][1].ce.oi === 300 && c.byExpiry[E1][1].pe.coi === -30, "call and put numbers are kept");

// Newer-shaped answer: expiry given as expiryDates on the row, spot only inside CE
const v3 = normalizeChain({ records: { data: [{ strikePrice: 100, expiryDates: E1, CE: { openInterest: 5, underlyingValue: 99 } }] } });
ok(!v3.err && v3.spot === 99 && v3.byExpiry[E1][0].pe === null, "alternate field names are accepted; a missing put side is null");

ok(normalizeChain(null).err && normalizeChain({}).err && normalizeChain({ records: { data: [] } }).err, "empty or wrong answers are refused");
ok(normalizeChain({ records: { data: [{ strikePrice: 100, expiryDate: "garbage", CE: {} }], underlyingValue: 5 } }).err, "a row with an unreadable expiry is skipped (and then nothing is left)");
ok(normalizeChain({ records: { data: [row(100, E1, 1, 1, 1, 1)] } }).spot === 24010, "spot falls back to the leg's underlyingValue");

// Summary on the near expiry
const rows = c.byExpiry[E1], s = summarize(rows, c.spot);
ok(s.ceOI === 900 && s.peOI === 1000 && s.pcr === 1.11, "totals and PCR (1000/900)");
ok(s.atm === 24000, "ATM is the strike closest to spot");
ok(s.maxPain === 24000, "max pain is the strike where option writers pay least");
ok(s.straddle === 185, "ATM straddle = call LTP + put LTP");
ok(s.resistance[0].k === 24100 && s.support[0].k === 23900, "resistance = most call OI, support = most put OI");
ok(summarize([], 100).pcr === null && summarize([], 100).maxPain === null, "an empty chain does not crash");

// Max pain on a simple, hand-checked chain: calls at 100 (OI 10), puts at 100 (OI 10), call at 110 (OI 10), put at 90 (OI 10)
const mp = summarize([
  { k: 90, ce: null, pe: { oi: 10, coi: 0, vol: 0, iv: null, ltp: null, chg: 0 } },
  { k: 100, ce: { oi: 10, coi: 0, vol: 0, iv: null, ltp: null, chg: 0 }, pe: { oi: 10, coi: 0, vol: 0, iv: null, ltp: null, chg: 0 } },
  { k: 110, ce: { oi: 10, coi: 0, vol: 0, iv: null, ltp: null, chg: 0 }, pe: null },
], 100);
ok(mp.maxPain === 100, "max pain on a symmetric chain is the middle strike");

// Merge and store
const a = normalizeChain({ records: { timestamp: "t1", underlyingValue: 1, data: [row(100, E1, 1, 1, 1, 1)] } });
const b = normalizeChain({ records: { timestamp: "t2", underlyingValue: 2, data: [row(100, E2, 2, 2, 2, 2)] } });
const m = combine(a, b);
ok(m.expiries.length === 2 && m.spot === 2 && m.nseTime === "t2", "two answers for one symbol are merged");
const now = Date.UTC(2026, 11, 31, 5, 0, 0);   // 31 Dec 2026, 10:30 IST: E1 (30 Dec) has expired, E2 has not
const f = finishSnap("NIFTY", m, now);
ok(f.expiries.join() === E2 && f.pushedAt === now && f.symbol === "NIFTY", "expired expiries are dropped when saving");
const many = { spot: 1, nseTime: "", expiries: ["01-Jan-2027", "08-Jan-2027", "15-Jan-2027", "22-Jan-2027", "29-Jan-2027"], byExpiry: Object.fromEntries(["01-Jan-2027", "08-Jan-2027", "15-Jan-2027", "22-Jan-2027", "29-Jan-2027"].map((e) => [e, []])) };
ok(finishSnap("X", many, now).expiries.length === 3, "at most 3 expiries are kept");
ok(expTime("30-Dec-2026") === Date.UTC(2026, 11, 30) && Number.isNaN(expTime("nope")), "expiry dates parse");

// What the portal receives
const big = [];
for (let k = 23000; k <= 25000; k += 50) big.push({ k, ce: { oi: 1, coi: 0, vol: 0, iv: 10, ltp: 1, chg: 0 }, pe: { oi: 1, coi: 0, vol: 0, iv: 10, ltp: 1, chg: 0 } });
const snap = { symbol: "NIFTY", spot: 24010, nseTime: "x", pushedAt: now - 120000, expiries: [E2], byExpiry: { [E2]: big } };
const v = chainView(snap, "bad-expiry", 5, now, true);
ok(v.expiry === E2 && v.rows.length === 11 && v.rows.some((r) => r.k === 24000) && v.strikes === big.length, "an unknown expiry falls back to the nearest; strikes are windowed around the ATM");
ok(v.ageSec === 120 && v.stale === false, "a 2-minute-old push is fresh in market hours");
ok(chainView({ ...snap, pushedAt: now - 600000 }, E2, 5, now, true).stale === true, "a 10-minute-old push is stale while the market is open");
ok(chainView({ ...snap, pushedAt: now - 600000 }, E2, 5, now, false).stale === false, "an old push is not called stale when the market is closed");

console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
