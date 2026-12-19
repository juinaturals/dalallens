// Track record next to a signal (pure). Reads public/pattern-evidence.json (scripts/pattern_evidence.mjs).
// Shows how the same pattern did across all stocks, in the test period (2023 onward) and the training period.
// Display only. It does not change any signal. Past results, not a forecast.
(function (root) {
  const pct = (v) => (v == null || isNaN(v) ? "n/a" : (Math.round(v * 10) / 10).toFixed(1) + "%");
  function find(ev, name, bias, confirmed, period) {
    if (!ev || !Array.isArray(ev.rows)) return null;
    return ev.rows.find((r) => r.name === name && r.bias === bias && r.confirmed === !!confirmed && r.period === period) || null;
  }
  function sentence(ev, r, label) {
    if (!r) return label + ": no market-wide record for this pattern yet.";
    return label + ": " + r.n + " breakouts across " + ev.stocks + " stocks. " + pct(r.hitPct) + " reached the target before the stop. Median result " +
      pct(r.medianRetPct) + ". Worst move against it " + pct(r.worstAdversePct) + ".";
  }
  // summary(ev, "Double bottom", "bull", true) -> { test, train, hasRecord }
  function summary(ev, name, bias, confirmed) {
    const t = find(ev, name, bias, confirmed, "test"), tr = find(ev, name, bias, confirmed, "train");
    return {
      test: sentence(ev, t, "Test period (2023 on)"),
      train: sentence(ev, tr, "Training period (before 2023)"),
      hasRecord: !!(t || tr),
      note: "Across all stocks, not just this one. Past results before costs. Not a forecast.",
    };
  }
  const api = { find, summary };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.DLEvidence = api;
})(typeof window !== "undefined" ? window : globalThis);
