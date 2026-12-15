// Status helper tests: data freshness and holding reasons. Fixed dates, no network.
import "../public/status.js";
const S = globalThis.DLStatus;
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const u = (s) => new Date(s + "Z");

// 1. Last scheduled run: weekday 02:30 UTC, skipping weekends. (Tue 15 Dec 2026 is a Tuesday.)
ok(S.lastScheduledRun(u("2026-12-15T10:00:00")).toISOString() === "2026-12-15T02:30:00.000Z", "Tuesday 10:00 UTC: last run is Tuesday 02:30");
ok(S.lastScheduledRun(u("2026-12-15T01:00:00")).toISOString() === "2026-12-14T02:30:00.000Z", "Tuesday 01:00 UTC (before the run): last run is Monday 02:30");
ok(S.lastScheduledRun(u("2026-12-12T12:00:00")).toISOString() === "2026-12-11T02:30:00.000Z", "Saturday: last run is Friday 02:30");
ok(S.lastScheduledRun(u("2026-12-13T12:00:00")).toISOString() === "2026-12-11T02:30:00.000Z", "Sunday: last run is Friday 02:30");

// 2. Freshness: built after the last run is fresh; built before it is out of date.
const f1 = S.freshness("2026-12-15T02:21:00+00:00", u("2026-12-15T10:00:00"));
ok(f1.ok === true && /Data last updated/.test(f1.text) && /8 hours ago/.test(f1.text), "built this morning: fresh, shows age");
const f2 = S.freshness("2026-12-14T02:21:00+00:00", u("2026-12-15T10:00:00"));
ok(f2.ok === false && /out of date/.test(f2.text), "built Monday, nightly run missed Tuesday: out of date");
const f3 = S.freshness("2026-12-18T02:21:00+00:00", u("2026-12-19T10:00:00"));
ok(f3.ok === true, "built Friday, viewed Saturday: fresh (no run was due over the weekend)");
const f5 = S.freshness("2026-12-15T02:21:00+00:00", u("2026-12-19T10:00:00"));
ok(f5.ok === false, "built Tuesday, viewed Saturday: out of date, because Wednesday to Friday runs were missed");
const f4 = S.freshness(null, u("2026-12-15T10:00:00"));
ok(f4.ok === false && /unknown/.test(f4.text), "no update time: flagged, not hidden");

// 3. Holding reasons: pending is kept apart from real failures.
ok(S.holdReason(null, null, 0).pending === true, "still loading is pending, not an error");
ok(S.holdReason({ err: "x" }, {}, 100).why === "stock data unavailable", "stock data error is named");
ok(S.holdReason({ price: 0 }, { err: "x" }, 0).why === "analysis unavailable", "analysis error is named");
ok(/no price/.test(S.holdReason({ price: 0 }, {}, 0).why) && S.holdReason({ price: 0 }, {}, 0).pending === false, "no price anywhere is named and not pending");
ok(S.holdReason({ price: 5 }, {}, 5).why === "not included in the analysis", "fallback reason when nothing else applies");

console.log(fails ? `${fails} FAILED` : "All status checks passed.");
process.exit(fails ? 1 : 0);
