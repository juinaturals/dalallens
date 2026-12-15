// Status helper tests: data freshness against the real schedule (update-data.yml: 11:30 UTC on weekdays),
// holding reasons, and dated labels. Fixed dates, no network.
import "../public/status.js";
const S = globalThis.DLStatus;
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const u = (s) => new Date(s + "Z");

// 1. Last scheduled run: weekday 11:30 UTC, skipping weekends. (Tue 15 Dec 2026 is a Tuesday.)
ok(S.lastScheduledRun(u("2026-12-15T10:00:00")).toISOString() === "2026-12-14T11:30:00.000Z", "Tuesday 10:00 UTC: last run is Monday 11:30 (today's has not started)");
ok(S.lastScheduledRun(u("2026-12-15T12:00:00")).toISOString() === "2026-12-15T11:30:00.000Z", "Tuesday 12:00 UTC: last run is today 11:30");
ok(S.lastScheduledRun(u("2026-12-12T12:00:00")).toISOString() === "2026-12-11T11:30:00.000Z", "Saturday: last run is Friday 11:30");
ok(S.lastScheduledRun(u("2026-12-13T12:00:00")).toISOString() === "2026-12-11T11:30:00.000Z", "Sunday: last run is Friday 11:30");

// 2. Freshness: built after the last run is fresh; a run that has had time to finish but did not is out of date.
const f1 = S.freshness("2026-12-15T13:10:00+00:00", u("2026-12-15T15:00:00"));
ok(f1.ok === true && /Data last updated/.test(f1.text), "built after today's run: fresh");
const f2 = S.freshness("2026-12-14T14:00:00+00:00", u("2026-12-15T09:00:00"));
ok(f2.ok === true, "built after Monday's run, viewed Tuesday morning: fresh");
const f3 = S.freshness("2026-12-14T14:00:00+00:00", u("2026-12-15T12:00:00"));
ok(f3.ok === true, "today's run is still running (within 3 hours of its start): not flagged");
const f4 = S.freshness("2026-12-14T14:00:00+00:00", u("2026-12-15T15:00:00"));
ok(f4.ok === false && /out of date/.test(f4.text) && /5:00 pm IST/.test(f4.text), "today's run had time to finish and did not: out of date, due 5:00 pm IST");
const f5 = S.freshness("2026-12-18T14:00:00+00:00", u("2026-12-19T10:00:00"));
ok(f5.ok === true, "built Friday, viewed Saturday: fresh (no run due over the weekend)");
const f6 = S.freshness("2026-12-15T13:10:00+00:00", u("2026-12-19T10:00:00"));
ok(f6.ok === false, "built Tuesday, viewed Saturday: out of date, because Friday's run was missed");
const f7 = S.freshness(null, u("2026-12-15T10:00:00"));
ok(f7.ok === false && /unknown/.test(f7.text), "no update time: flagged, not hidden");

// 3. Holding reasons: pending is kept apart from real failures.
ok(S.holdReason(null, null, 0).pending === true, "still loading is pending, not an error");
ok(S.holdReason({ err: "x" }, {}, 100).why === "stock data unavailable", "stock data error is named");
ok(S.holdReason({ price: 0 }, { err: "x" }, 0).why === "analysis unavailable", "analysis error is named");
ok(/no price/.test(S.holdReason({ price: 0 }, {}, 0).why) && S.holdReason({ price: 0 }, {}, 0).pending === false, "no price anywhere is named and not pending");
ok(S.holdReason({ price: 5 }, {}, 5).why === "not included in the analysis", "fallback reason when nothing else applies");

// 4. Dated labels for prices: a date and an age, never a bare source name.
const t1 = S.ageText(u("2026-12-15T08:05:00").getTime(), u("2026-12-15T10:05:00"));
ok(/15 Dec/.test(t1) && /2 hours old/.test(t1) && /IST/.test(t1), "a price label shows the date and the age");
ok(/date unknown/.test(S.ageText(undefined)), "an unknown date is said to be unknown");
ok(/days old/.test(S.ageText("2026-12-01T02:00:00Z", u("2026-12-15T10:00:00"))), "older data shows its age in days");

console.log(fails ? `${fails} FAILED` : "All status checks passed.");
process.exit(fails ? 1 : 0);
