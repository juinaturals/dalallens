// Track record next to a signal (pure). Reads public/pattern-evidence.json (scripts/pattern_evidence.mjs).
// Shows how the same pattern did across all stocks, in the test period (2023 onward) and the training period.
// Display only. It does not change any signal. Past results, not a forecast.
(function (root) {
  const pct = (v) => (v == null || isNaN(v) ? "n/a" : (Math.round(v * 10) / 10).toFixed(1) + "%");
  function find(ev, name, bias, confirmed, period) {
    if (!ev || !Array.isArray(ev.rows)) return null;
    return ev.rows.find((r) => r.name === name && r.bias === bias && r.confirmed === !!confirmed && r.period === period) || null;
  }
  // After-cost median when the file has it (newer runs); otherwise the plain median.
  const netMed = (r) => (r.medianRetAfterCostPct != null ? r.medianRetAfterCostPct : r.medianRetPct);
  function sentence(ev, r, label) {
    if (!r) return label + ": no market-wide record for this pattern yet.";
    return label + ": " + r.n + " breakouts across " + ev.stocks + " stocks. " + pct(r.hitPct) + " reached the target before the stop. Median result after costs " +
      pct(netMed(r)) + ". Worst move against it " + pct(r.worstAdversePct) + ".";
  }
  // Plain grade from the test period (and the training period when it exists):
  //   "holds"  - reached the target at least half the time and a positive median result, in every period shown
  //   "weak"   - under 30% reached the target, or a negative median result after costs in the test period
  //   "weak-high-hit" - at least half reached the target, but the median result after costs is negative
  //   "mixed"  - anything in between
  //   "none"   - no record
  function grade(t, tr) {
    if (!t) return "none";
    const m = netMed(t);
    if (t.hitPct < 30 || m < 0) return t.hitPct >= 50 ? "weak-high-hit" : "weak";
    const trOk = !tr || (tr.hitPct >= 50 && netMed(tr) > 0);
    return t.hitPct >= 50 && m > 0 && trOk ? "holds" : "mixed";
  }
  const GRADE_TEXT = {
    holds: "Record: held up in both periods.",
    mixed: "Record: mixed. Not reliable on its own.",
    weak: "Record: weak. Treat with caution.",
    "weak-high-hit": "Record: many targets were hit, but losses outweigh the gains after costs. Treat with caution.",
    none: "Record: no market-wide data yet.",
  };
  // summary(ev, "Double bottom", "bull", true) -> { test, train, hasRecord, grade, label }
  function summary(ev, name, bias, confirmed) {
    const t = find(ev, name, bias, confirmed, "test"), tr = find(ev, name, bias, confirmed, "train");
    const g = grade(t, tr);
    return {
      test: sentence(ev, t, "Test period (2023 on)"),
      train: sentence(ev, tr, "Training period (before 2023)"),
      hasRecord: !!(t || tr),
      grade: g,
      label: (confirmed ? "Confirmed breakout. " : "Unconfirmed breakout. ") + GRADE_TEXT[g],
      note: "Across all stocks, not just this one. Past results before costs. Not a forecast.",
    };
  }
  const api = { find, grade, summary };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.DLEvidence = api;
})(typeof window !== "undefined" ? window : globalThis);
