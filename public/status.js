// Plain-words status used by the app: when the data was last built, and why a holding is left out of the totals.
// Loaded before the other app scripts. No dependencies. Works in the browser and in node tests.
(function (G) {
  // The daily data update (.github/workflows/update-data.yml) is scheduled for 11:30 UTC (17:00 IST) on weekdays.
  // The most recent scheduled start at or before `now` is the run the data should reflect.
  const RUN_UTC_H = 11, RUN_UTC_M = 30, BUILD_ALLOWANCE_H = 3;   // the build takes a few hours after its start
  function lastScheduledRun(now) {
    let r = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), RUN_UTC_H, RUN_UTC_M));
    if (r > now) r = new Date(r.getTime() - 864e5);
    while (r.getUTCDay() === 0 || r.getUTCDay() === 6) r = new Date(r.getTime() - 864e5);
    return r;
  }
  const at = (d) => d.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });

  // Freshness of the built data. Data is out of date only when the last scheduled run has had time to finish
  // (its start plus the build allowance has passed) and the data was built before that run started.
  function freshness(updated, now = new Date()) {
    const built = updated ? new Date(updated) : null;
    if (!built || isNaN(built)) return { ok: false, text: "The data update time is unknown. Figures may be out of date." };
    const exp = lastScheduledRun(now);
    const running = now.getTime() < exp.getTime() + BUILD_ALLOWANCE_H * 36e5;
    const ok = built.getTime() >= exp.getTime() || running;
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

  // Plain date and age for any timestamp (ms number or ISO string), e.g. "15 Dec, 2:05 pm IST, 2 hours old".
  function ageText(ts, now = new Date()) {
    const t = typeof ts === "number" ? ts : Date.parse(ts);
    if (!t || isNaN(t)) return "date unknown";
    const d = new Date(t), ageH = Math.max(0, (now - d) / 36e5);
    const age = ageH < 1 ? "under an hour old" : ageH < 48 ? `${Math.round(ageH)} hours old` : `${Math.round(ageH / 24)} days old`;
    return `${at(d)} IST, ${age}`;
  }

  G.DLStatus = { lastScheduledRun, freshness, holdReason, ageText };
})(typeof window !== "undefined" ? window : globalThis);
