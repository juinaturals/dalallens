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
  // Out-of-sample check (public/gate-oos.json, from scripts/gate_oos.mjs): training period vs test period.
  function oosSummary(d) {
    if (!d || !d.train || !d.test) return { ok: false, message: "No out-of-sample check has been saved yet. Run the Gate out-of-sample workflow." };
    const GROUP = [["all", "All checks"], ["pass", "Pass (gate allows)"], ["caution", "Caution"], ["block", "Blocked"]];
    const rowsFor = (part) => GROUP.filter(([k]) => d[part][k]).map(([k, label]) => {
      const v = d[part][k];
      return { key: k, label, n: v.n, win: pct(v.win), median: pct(v.median), avg: pct(v.avg), worst: pct(v.worst), worstDD: pct(v.worstDD) };
    });
    const years = (d.byYear || []).map((y) => ({
      year: y.year,
      allMedian: pct(y.all && y.all.median), blockMedian: pct(y.block && y.block.median),
      blockSamples: y.block ? y.block.n : 0, blockWorse: !!y.blockWorse,
    }));
    const notes = [];
    if (d.materialPoints != null) notes.push("A difference counts only if it is at least " + d.materialPoints + " point of median return over 3 months, with at least " + (d.minSamples || 30) + " samples in each group.");
    if (d.yearsWithBlockSample) notes.push("Blocked buys were worse by that margin in " + (d.yearsBlockWorse || 0) + " of " + d.yearsWithBlockSample + " calendar years with enough blocked samples.");
    if (d.sampleEvery > 1) notes.push("This run used every " + d.sampleEvery + "th stock, not the whole list, so the samples are fewer than a full run gives.");
    const caveats = (d.limits || []).slice();
    return {
      ok: true,
      at: d.at || "unknown",
      source: d.source || "",
      period: d.period ? d.period.from + " to " + d.period.to : "unknown",
      testFrom: d.testFrom || "",
      stocks: d.stocks,
      samples: d.samples || {},
      train: rowsFor("train"),
      test: rowsFor("test"),
      years,
      verdict: d.verdict || "",
      passVerdict: d.passVerdict || "",
      notes,
      caveats,
      status: "Out-of-sample check. It tests whether a pattern seen in the training period still held in the test period. It is not proof the gate helps, and it is not advice to buy or sell.",
    };
  }
  const api = { summarize, oosSummary, pct };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.DLGate = api;
})(typeof window !== "undefined" ? window : globalThis);
