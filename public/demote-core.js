// Evidence-driven demotion of signal types (pure rules + a small browser loader).
//
// The portal already measures how each signal type did across the whole market, after costs, in a training period and a
// test period (reversal-evidence.json, pattern-evidence.json, gate-oos.json). This file turns that evidence into a rule:
//
//   A signal type whose TEST-period median result after costs is below zero is DEMOTED.
//   A demoted signal is still shown, but it is labelled, ranked last, and never used as a reason to buy or to act.
//   It is promoted again by itself as soon as a later run of the evidence workflow shows a positive result.
//
//   status "demoted"    test median after costs < 0
//   status "marginal"   0 to +MARGIN: not negative, but too close to zero to lean on (no change in behaviour)
//   status "supported"  at least +MARGIN after costs
//   status "thin"       fewer than MIN_N test samples: not enough evidence either way (no change in behaviour)
//   status "nodata"     no row for it in the evidence file
//
// The history gate's "Pass" tier is gross of costs in gate-oos.json, so a flat round-trip cost (GATE_COST points, a mid-liquidity
// stock) is taken off. It is also demoted when it did not beat the all-days baseline by MARGIN.
// Educational only. Past results, not a forecast.
(function (root) {
  "use strict";
  const MIN_N = 100, MARGIN = 0.5, GATE_COST = 0.4;
  const num = (v) => (typeof v === "number" && isFinite(v) ? v : null);
  const r2 = (v) => (v == null ? null : Math.round(v * 100) / 100);
  const GRADE = { A: "A: confirmed", B: "B: developing", C: "C: early" };

  function classify(med, n) {
    if (med == null) return "nodata";
    if (n == null || n < MIN_N) return "thin";
    if (med < 0) return "demoted";
    return med < MARGIN ? "marginal" : "supported";
  }
  const netMed = (r) => (r == null ? null : num(r.medianRetAfterCostPct) != null ? r.medianRetAfterCostPct : num(r.medianRetPct));

  function rule(base, test, train) {
    const testMed = netMed(test), trainMed = netMed(train), n = test ? test.n : 0;
    const status = test ? classify(testMed, n) : "nodata";
    const both = status === "demoted" && trainMed != null && trainMed < 0;
    let reason;
    if (status === "demoted") reason = "Median result after costs was " + r2(testMed) + "% in the test period (" + n + " signals)" + (both ? " and " + r2(trainMed) + "% in the training period" : "") + ". It loses money on average, so it is not used for decisions.";
    else if (status === "marginal") reason = "Median after costs " + r2(testMed) + "% in the test period: positive, but under " + MARGIN + " points. Information only.";
    else if (status === "supported") reason = "Median after costs " + r2(testMed) + "% in the test period (" + n + " signals).";
    else if (status === "thin") reason = "Only " + n + " test-period signals (needs " + MIN_N + "). Not enough evidence either way.";
    else reason = "No test-period record yet.";
    return Object.assign({ n, testMedian: r2(testMed), trainMedian: r2(trainMed), status, severity: both ? "both-periods" : status === "demoted" ? "test-only" : "", reason }, base);
  }

  function evaluate(rev, pat, oos, opts) {
    opts = opts || {};
    const rules = [];
    if (rev && Array.isArray(rev.rows)) {
      const keys = new Set(rev.rows.map((r) => r.side + "|" + r.grade));
      for (const k of keys) {
        const [side, grade] = k.split("|");
        const pick = (p) => rev.rows.find((r) => r.side === side && r.grade === grade && r.period === p) || null;
        rules.push(rule({ id: "rev:" + side + ":" + grade, kind: "reversal", label: (side === "bull" ? "Turning up" : "Turning down") + ", grade " + (GRADE[grade] || grade), side, grade }, pick("test"), pick("train")));
      }
    }
    if (pat && Array.isArray(pat.rows)) {
      const keys = new Set(pat.rows.map((r) => r.name + "|" + r.bias + "|" + (r.confirmed ? 1 : 0)));
      for (const k of keys) {
        const [name, bias, c] = k.split("|"), conf = c === "1";
        const pick = (p) => pat.rows.find((r) => r.name === name && r.bias === bias && !!r.confirmed === conf && r.period === p) || null;
        rules.push(rule({ id: "pat:" + name + ":" + bias + ":" + c, kind: "pattern", label: name + " (" + (bias === "bull" ? "bullish" : "bearish") + ", " + (conf ? "confirmed" : "unconfirmed") + ")", name, bias, confirmed: conf }, pick("test"), pick("train")));
      }
    }
    if (opts.factor && Array.isArray(opts.factor.factors)) {
      // Factor lab: does ranking the whole market on a simple rule and holding the top fifth beat the market, after costs?
      for (const f of opts.factor.factors) {
        const st = f.status === "demoted" || f.status === "marginal" || f.status === "supported" ? f.status : "nodata";
        const head = "Top fifth made " + f.topCagrPct + "% a year after costs, against " + f.universeCagrPct + "% for all eligible stocks (" + (f.excessCagrPts > 0 ? "+" : "") + f.excessCagrPts + " points), over " + f.months + " months";
        const reason = st === "demoted" ? head + ". No edge, so it is not used for decisions." : st === "supported" ? head + ". t-statistic " + f.tStat + ", ahead of the universe in " + f.yearsBeatUniverse + " of " + f.years.length + " years." : st === "marginal" ? head + ". t-statistic " + f.tStat + ": ahead, but not firmly enough to lean on." : "Not enough months to judge.";
        rules.push({ id: "fac:" + f.id, kind: "factor", label: "Factor: " + f.label, n: f.months, testMedian: f.excessCagrPts == null ? null : f.excessCagrPts, trainMedian: null, status: st, severity: st === "demoted" ? "all-periods" : "", reason });
      }
      const sc = opts.factor.scores;
      if (sc && Array.isArray(sc.cols)) for (const c of sc.cols) {
        const st = c.status === "collecting" ? "thin" : c.status;
        rules.push({ id: "score:" + c.id, kind: "score", label: "Portal score: " + c.label, n: c.months, testMedian: c.avgMonthlyExcessPct, trainMedian: null, status: st, severity: st === "demoted" ? "all-periods" : "",
          reason: st === "thin" ? "Collecting: " + c.months + " of " + sc.needed + " monthly snapshots judged. Not validated yet, so not used for decisions beyond what it already does." : "Top fifth on this column beat all stocks by " + c.avgMonthlyExcessPct + "% a month after costs over " + c.months + " months (t-statistic " + c.tStat + ", ahead in " + c.hitRatePct + "% of months)." });
      }
      const w = opts.factor.walkForward;
      if (w) {
        const gap = Math.round((w.cagrPct - w.universeCagrPct) * 100) / 100;
        const st = w.cagrPct <= w.universeCagrPct ? "demoted" : gap >= 2 ? "supported" : "marginal";
        rules.push({ id: "fac:walkforward", kind: "factor", label: "Choosing a factor each year from earlier years only", n: w.months, testMedian: gap, trainMedian: null, status: st, severity: "", reason: "Walk-forward " + w.from.slice(0, 4) + " to " + w.to.slice(0, 4) + ": " + w.cagrPct + "% a year against " + w.universeCagrPct + "% for all eligible stocks and " + w.niftyCagrPct + "% for Nifty. Each year's factor was picked using earlier months only." });
      }
    }
    if (oos && oos.test && oos.test.pass) {
      const p = oos.test.pass, all = oos.test.all, tr = oos.train && oos.train.pass;
      const cost = opts.gateCost != null ? opts.gateCost : GATE_COST;
      const net = num(p.median) == null ? null : p.median - cost, trNet = tr && num(tr.median) != null ? tr.median - cost : null;
      let r = rule({ id: "gate:pass", kind: "gate", label: "History check: Pass tier" }, { n: p.n, medianRetAfterCostPct: net }, tr ? { n: tr.n, medianRetAfterCostPct: trNet } : null);
      const edge = all && num(all.median) != null && num(p.median) != null ? p.median - all.median : null;
      if (r.status !== "demoted" && edge != null && r.n >= MIN_N && edge < MARGIN) {
        r = Object.assign(r, { status: "demoted", severity: "no-edge", reason: "Pass-tier median (" + r2(p.median) + "%) did not beat the all-days median (" + r2(all.median) + "%) by " + MARGIN + " points in the test period (" + p.n + " samples). It shows no edge, so a Pass is not treated as a reason to buy." });
      } else if (r.status === "demoted" && r.severity !== "both-periods") {
        r.reason = "Test-period median " + r2(p.median) + "% before costs, " + r2(net) + "% after about " + cost + " points of costs (" + p.n + " samples)" + (edge != null ? "; the all-days median was " + r2(all.median) + "%" : "") + ". A Pass shows no proven edge, so it is not treated as a reason to buy.";
      }
      rules.push(r);
    }
    const order = { demoted: 0, marginal: 1, thin: 2, nodata: 3, supported: 4 };
    rules.sort((a, b) => order[a.status] - order[b.status] || a.kind.localeCompare(b.kind) || a.label.localeCompare(b.label));
    const counts = {};
    rules.forEach((r) => { counts[r.status] = (counts[r.status] || 0) + 1; });
    const byId = {};
    rules.forEach((r) => { byId[r.id] = r; });
    return {
      at: opts.at || null, signalsThrough: (oos && oos.period && oos.period.to) || null, minN: MIN_N, margin: MARGIN, gateCost: opts.gateCost != null ? opts.gateCost : GATE_COST,
      sources: { reversal: (rev && rev.at) || null, pattern: (pat && pat.at) || null, gate: (oos && oos.at) || null },
      factorThrough: (opts.factor && opts.factor.dataThrough) || null,
      costModel: (rev && rev.costModel) || (pat && pat.costModel) || "", counts, rules, byId,
    };
  }

  // Changes against the previous result: newly demoted and promoted again.
  function diff(prev, next) {
    const out = [];
    const was = {};
    ((prev && prev.rules) || []).forEach((r) => { was[r.id] = r.status; });
    for (const r of next.rules) {
      const a = was[r.id], b = r.status;
      if (a === b || a == null) continue;
      if (b === "demoted") out.push({ id: r.id, label: r.label, change: "demoted", from: a, to: b });
      else if (a === "demoted") out.push({ id: r.id, label: r.label, change: "promoted", from: a, to: b });
    }
    return out;
  }

  const isDemoted = (res, id) => !!(res && res.byId && res.byId[id] && res.byId[id].status === "demoted");
  const ruleFor = (res, id) => (res && res.byId && res.byId[id]) || null;

  const api = { MIN_N, MARGIN, GATE_COST, classify, evaluate, diff, isDemoted, ruleFor, ids: { reversal: (side, grade) => "rev:" + side + ":" + grade, pattern: (name, bias, conf) => "pat:" + name + ":" + bias + ":" + (conf ? 1 : 0), gate: (tier) => "gate:" + tier } };

  // ---- browser side: load once, then answer questions without waiting ----
  if (typeof window !== "undefined" && typeof fetch === "function") {
    let state = null;
    const get = (u) => fetch(u, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    api.ready = (async () => {
      // demotions.json is rebuilt by the evidence workflows; if it is missing, work it out from the three evidence files.
      let d = await get("demotions.json");
      if (!d || !Array.isArray(d.rules)) {
        const [a, b, c] = await Promise.all([get("reversal-evidence.json"), get("pattern-evidence.json"), get("gate-oos.json")]);
        d = evaluate(a, b, c, { at: null });
      } else {
        d.byId = {};
        d.rules.forEach((r) => { d.byId[r.id] = r; });
      }
      state = d;
      try { if (typeof softRender === "function") softRender(); } catch (e) { /* the page redraws on its next tick */ }
      return d;
    })();
    api.state = () => state;
    api.demoted = (id) => isDemoted(state, id);
    api.rule = (id) => ruleFor(state, id);
    api.reversalDemoted = (side, grade) => isDemoted(state, "rev:" + side + ":" + grade);
    api.patternDemoted = (name, bias, conf) => isDemoted(state, api.ids.pattern(name, bias, conf));
    api.gatePassDemoted = () => isDemoted(state, "gate:pass");
  }
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.DLDemote = Object.assign(root.DLDemote || {}, api);
})(typeof window !== "undefined" ? window : globalThis);
