// Gate study summary (batch 4). Pure: turns public/gate-study.json into plain rows and caveats.
// Display only. It does not change any buy rule. Past data, not a forecast.
(function (root) {
  const pct = v => (v == null || isNaN(v) ? "n/a" : (Math.round(v * 10) / 10).toFixed(1) + "%");
  const GROUPS = [["all", "All checks"], ["pass", "Pass (gate allows)"], ["caution", "Caution"], ["block", "Blocked"]];
  function summarize(d) {
    if (!d || !d.verdicts) return { ok: false, message: "No gate study has been saved yet. Run the Gate study workflow." };
    const rows = GROUPS.filter(([k]) => d.verdicts[k]).map(([k, label]) => {
      const v = d.verdicts[k];
      return { key: k, label, n: v.n, win: pct(v.win), median: pct(v.median), avg: pct(v.avg), worst: pct(v.worst), vsNifty: pct(v.vsNifty) };
    });
    const u = d.uncertainty || {};
    const ciIncludesZero = u.low95Pct != null && u.high95Pct != null && u.low95Pct <= 0 && u.high95Pct >= 0;
    const notes = [];
    if (d.verdicts.pass && d.verdicts.caution && d.verdicts.pass.median < d.verdicts.caution.median)
      notes.push("The Pass group had a lower median return than the Caution group. The tiers do not rank as designed on this sample.");
    if (d.verdicts.pass && d.verdicts.pass.n < 1000)
      notes.push("The Pass group is small (" + d.verdicts.pass.n + " samples), so its numbers are less reliable.");
    if (u.probBlockWorsePct != null)
      notes.push("Resampling whole stocks: the blocked group's median was below the all-days median in " + u.probBlockWorsePct + "% of resamples. The 95% range is " + pct(u.low95Pct) + " to " + pct(u.high95Pct) + (ciIncludesZero ? " and includes zero." : "."));
    const caveats = (d.limits || []).slice();
    if (d.note) caveats.push(d.note);
    return {
      ok: true,
      period: d.period ? d.period.from + " to " + d.period.to : "unknown",
      at: d.at || "unknown",
      stocks: d.stocks,
      samples: d.samples,
      horizon: d.horizon ? d.horizon + " trading days" : "",
      rows,
      notes,
      caveats,
      status: "Unvalidated. The Pass tier did not beat the Caution tier in this study, so the tiers are not confirmed to rank as designed.",
      reading: "This is a check on past data. It shows whether the gate's groups had different outcomes before. It is not proof the gate will help, and it is not advice to buy or sell.",
    };
  }
  const api = { summarize, pct };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.DLGate = api;
})(typeof window !== "undefined" ? window : globalThis);
