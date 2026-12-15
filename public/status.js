// Plain-words status used by the app: when the data was last built, and why a holding is left out of the totals.
// Loaded before the other app scripts. No dependencies. Works in the browser and in node tests.
(function (G) {
  // The nightly data update is scheduled for 02:30 UTC on weekdays. The most recent scheduled run at or before `now`
  // is the one the data should reflect.
  function lastScheduledRun(now) {
    let r = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 2, 30));
    if (r > now) r = new Date(r.getTime() - 864e5);
    while (r.getUTCDay() === 0 || r.getUTCDay() === 6) r = new Date(r.getTime() - 864e5);
    return r;
  }
  const at = (d) => d.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });

  // Freshness of the built data. Out of date means it was built before the last scheduled run (2-hour allowance).
  function freshness(updated, now = new Date()) {
    const built = updated ? new Date(updated) : null;
    if (!built || isNaN(built)) return { ok: false, text: "The data update time is unknown. Figures may be out of date." };
    const exp = lastScheduledRun(now);
    const ok = built.getTime() >= exp.getTime() - 2 * 36e5;
    const ageH = Math.max(0, (now - built) / 36e5);
    const ago = ageH < 1 ? "under an hour ago" : ageH < 48 ? `${Math.round(ageH)} hours ago` : `${Math.round(ageH / 24)} days ago`;
    return ok
      ? { ok, text: `Data last updated ${at(built)} IST (${ago}).` }
      : { ok, text: `Data is out of date. Last updated ${at(built)} IST, but the daily update was due ${at(exp)} IST. Figures may be stale.` };
  }

  // Why a holding is left out of the totals. `s` is the stock data and `a` the analysis; null means still loading.
  function holdReason(s, a, price) {
    if (s == null || a == null) return { pending: true, why: "still loading its data" };
    if (s.err) return { pending: false, why: "stock data unavailable" };
    if (a.err) return { pending: false, why: "analysis unavailable" };
    if (!(price > 0)) return { pending: false, why: "no price from the live quote, saved data or analysis" };
    return { pending: false, why: "not included in the analysis" };
  }

  G.DLStatus = { lastScheduledRun, freshness, holdReason };
})(typeof window !== "undefined" ? window : globalThis);
