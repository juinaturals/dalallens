// Does the history check pick better buys? Pure logic, no network.
// Walks each stock through its own past, records the verdict the check would have given on each day,
// and compares the following 3 months with the same buy made regardless of the verdict.
// Every verdict uses only prices up to its own day (proof-core.js), so there is no look-ahead.
// Samples with stale prices (the same close repeated for FLAT_RUN days or more) are left out of every
// statistic and counted separately, so flat or frozen price feeds cannot dilute the result.
import "../public/engine.js";
import "../public/proof-core.js";
const P = globalThis.ProofCore;

export const MIN_BLOCKED = 30;
export const ILLIQUID_SHARE = 0.2;  // a sample is illiquid if over this share of the 60 bars before the check had zero volume
const LIQ_WINDOW = 60;   // fewer blocked buys than this cannot show anything, in total or in a half
export const FLAT_RUN = 10;      // this many identical closes in a row mark the prices as stale
const LOOKBACK = 60;             // bars before the check that are also checked for stale prices
const VERDICTS = ["pass", "caution", "block"];

const pct = (a, b) => (a / b - 1) * 100;
const minOf = (a) => { let m = Infinity; for (const x of a) if (x < m) m = x; return a.length ? m : null; };
const maxOf = (a) => { let m = -Infinity; for (const x of a) if (x > m) m = x; return a.length ? m : null; };
const med = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const iso = (t) => new Date((t + 19800) * 1000).toISOString().slice(0, 10);

// Longest run of identical consecutive closes within c[from..to].
export function longestFlat(c, from, to) {
  let best = 0, run = 0;
  for (let k = Math.max(1, from); k <= to && k < c.length; k++) {
    run = c[k] === c[k - 1] ? run + 1 : 0;
    if (run > best) best = run;
  }
  return best;
}

// Turns a Yahoo chart response into the same series the app uses (worker.js series()):
// adjusted close, which corrects for splits and bonus issues, with the raw close as fallback.
export function seriesFromChart(x) {
  const q = x.indicators.quote[0];
  const adj = x.indicators.adjclose?.[0]?.adjclose || q.close;
  const t = [], c = [], v = [];
  x.timestamp.forEach((ts, i) => {
    const px = adj[i] ?? q.close[i];
    if (!(px > 0)) return;
    t.push(ts); c.push(+px.toFixed(2)); v.push(q.volume[i] || 0);
  });
  return { t, c, v };
}

// Cluster bootstrap: resample whole stocks with replacement, so the many overlapping samples from one stock
// count as one unit. Returns the spread of (blocked median minus all-days median) across resamples.
export function bootstrapGap(rows, { B = 1000, seed = 7 } = {}) {
  const clean = rows.filter((x) => !x.stale);
  const bySym = new Map();
  for (const x of clean) { if (!bySym.has(x.sym)) bySym.set(x.sym, []); bySym.get(x.sym).push(x); }
  const groups = [...bySym.values()];
  if (groups.length < 2) return null;
  let st = seed;
  const rnd = () => ((st = (st * 16807) % 2147483647) / 2147483647);
  const gaps = [];
  for (let b = 0; b < B; b++) {
    const pick = [];
    for (let k = 0; k < groups.length; k++) for (const x of groups[Math.floor(rnd() * groups.length)]) pick.push(x);
    const blk = pick.filter((x) => x.v === "block").map((x) => x.r);
    if (blk.length < MIN_BLOCKED) continue;
    gaps.push(med(blk) - med(pick.map((x) => x.r)));
  }
  if (!gaps.length) return null;
  gaps.sort((a, b) => a - b);
  const q = (f) => gaps[Math.min(gaps.length - 1, Math.floor(f * gaps.length))];
  return {
    resamples: gaps.length,
    stocks: groups.length,
    gapMedianPct: q(0.5),
    low95Pct: q(0.025),
    high95Pct: q(0.975),
    probBlockWorsePct: (gaps.filter((g) => g < 0).length / gaps.length) * 100,
    meaning: "Blocked median minus all-days median, resampling whole stocks. A 95% range that includes 0 means no reliable difference.",
  };
}

// Frozen stretches: the close repeats for FLAT_RUN or more consecutive days (same rule as longestFlat).
// Each run records whether volume was zero during it. Zero volume suggests no trading (real but illiquid).
// Recorded volume with the same close suggests a data feed fault.
export function frozenRuns(S) {
  const runs = [], c = S.c, v = S.v || [];
  let k = 1;
  while (k < c.length) {
    if (c[k] !== c[k - 1]) { k++; continue; }
    let j = k;
    while (j < c.length && c[j] === c[k - 1]) j++;
    const start = k - 1, end = j - 1, pairs = end - start;
    if (pairs >= FLAT_RUN) {
      let zero = 0;
      for (let m = start; m <= end; m++) if (!(v[m] > 0)) zero++;
      runs.push({ from: iso(S.t[start]), to: iso(S.t[end]), days: pairs + 1, close: c[start], zeroVolumeDays: zero });
    }
    k = j;
  }
  return runs;
}

// Verdict on each day from `start`, every `step` bars, with the 3-month outcome after the next day's close.
// Returns { sym, rows, skipped } where skipped is null, "short history" or "analysis error".
export function studySeries(sym, S, bench, { step = 21, horizon = 63, start = 300 } = {}) {
  const rows = [];
  if (!S || !S.c || S.c.length < start + horizon + 2) return { sym, rows, skipped: "short history" };
  const runs = frozenRuns(S);
  const v = S.v || [];
  const zp = [0];                                   // prefix sum of zero-volume bars
  for (let k = 0; k < S.c.length; k++) zp.push(zp[k] + (v[k] > 0 ? 0 : 1));
  const zeroShare = (i) => ((zp[i + 1] - zp[i + 1 - LIQ_WINDOW]) / LIQ_WINDOW);
  const bm = P.benchMap(bench);
  const cutOf = (i) => Object.fromEntries(Object.entries(S).map(([k, v]) => [k, Array.isArray(v) ? v.slice(0, i + 1) : v]));
  for (let i = start; i + 1 + horizon < S.c.length; i += step) {
    let a;
    try { a = P.analyse(cutOf(i), bench, { now: S.t[i] }); }
    catch (e) { return { sym, rows, skipped: "analysis error" }; }
    if (!a.ok) continue;
    const buy = i + 1, sell = i + 1 + horizon, r = pct(S.c[sell], S.c[buy]);
    let ex = null;
    if (bm) { const x = bm(iso(S.t[buy])), y = bm(iso(S.t[sell])); if (x && y) ex = r - pct(y, x); }
    const stale = longestFlat(S.c, i - LOOKBACK, sell) >= FLAT_RUN;
    let low = 0;                                       // worst drawdown inside the holding period: lowest close against the buy price, %
    for (let k = buy; k <= sell; k++) { const dd = pct(S.c[k], S.c[buy]); if (dd < low) low = dd; }
    rows.push({ sym, d: iso(S.t[i]), v: a.verdict.verdict, r, ex, stale, illiquid: zeroShare(i) > ILLIQUID_SHARE, dd: low });
  }
  return { sym, rows, skipped: null, runs, days: S.c.length };
}

const stat = (list) => {
  if (!list.length) return { n: 0 };
  const r = list.map((x) => x.r), ex = list.map((x) => x.ex).filter((x) => x != null);
  return {
    n: r.length,
    win: (r.filter((x) => x > 0).length / r.length) * 100,
    median: med(r),
    avg: r.reduce((t, x) => t + x, 0) / r.length,
    worst: minOf(r),
    worstDD: minOf(list.map((x) => x.dd).filter((x) => x != null)),
    avgDD: list.some((x) => x.dd != null) ? list.reduce((t, x) => t + (x.dd || 0), 0) / list.length : null,
    vsNifty: ex.length ? med(ex) : null,
  };
};

// Statistics for one set of samples. Stale samples are dropped; their share is reported per verdict.
export function summarise(rows, { keepStale = false, dropIlliquid = false } = {}) {
  const clean = rows.filter((x) => (keepStale || !x.stale) && !(dropIlliquid && x.illiquid));
  const by = { pass: [], caution: [], block: [] };
  for (const x of clean) (by[x.v] ||= []).push(x);
  const verdicts = { all: stat(clean) };
  for (const k of VERDICTS) verdicts[k] = stat(by[k] || []);
  const share = (k) => { const tot = rows.filter((x) => k === "all" || x.v === k).length; return tot ? ((tot - (k === "all" ? clean.length : (by[k] || []).length)) / tot) * 100 : null; };
  const stale = { all: share("all"), pass: share("pass"), caution: share("caution"), block: share("block") };
  return { verdicts, stale, passMinusBlockMedian: verdicts.pass.n && verdicts.block.n ? verdicts.pass.median - verdicts.block.median : null };
}

// The verdict. "Did worse" means the blocked buys have a lower median AND a lower win rate than buying on any day,
// with at least MIN_BLOCKED blocked samples. It must hold overall AND in both halves of the period to count.
export function judge(rows, { keepStale = false, dropIlliquid = false } = {}) {
  const o = { keepStale, dropIlliquid };
  const whole = summarise(rows, o);
  const dates = rows.map((x) => x.d).filter(Boolean).sort();
  const mid = dates.length ? dates[dates.length >> 1] : null;
  const early = mid ? summarise(rows.filter((x) => x.d < mid), o) : null;
  const late = mid ? summarise(rows.filter((x) => x.d >= mid), o) : null;
  const enough = (s) => !!s && s.verdicts.block.n >= MIN_BLOCKED;
  const worse = (s) => enough(s) && s.verdicts.block.median < s.verdicts.all.median && s.verdicts.block.win < s.verdicts.all.win;
  const w = worse(whole), e = worse(early), l = worse(late);
  let verdict;
  if (!enough(whole)) verdict = `Too few blocked buys to judge (${whole.verdicts.block.n}, need ${MIN_BLOCKED}).`;
  else if (!enough(early) || !enough(late)) verdict = "Too few blocked buys in one half of the period to judge.";
  else if (w && e && l) verdict = "Blocked buys did worse than buying on any day, in both halves of the period. The check is picking weaker setups on this sample.";
  else if (w) verdict = "Blocked buys did worse overall, but not in both halves. Do not rely on the check yet.";
  else verdict = "Blocked buys did not do worse than buying on any day. The check is not adding value on this sample.";
  return {
    verdict,
    worse: { overall: w, early: e, late: l },
    verdicts: whole.verdicts,
    stale: whole.stale,
    passMinusBlockMedian: whole.passMinusBlockMedian,
    halves: mid ? { split: mid, early: early.verdicts, late: late.verdicts, stale: { early: early.stale, late: late.stale } } : null,
  };
}

// Full run. `series` holds studySeries results; `failed` holds stocks whose prices could not be fetched.
export function runStudy(series, { step = 21, horizon = 63, failed = [] } = {}) {
  const rows = series.flatMap((s) => s.rows);
  const dates = rows.map((x) => x.d).sort();
  const shortHistory = series.filter((s) => s.skipped === "short history").map((s) => s.sym);
  const analysisError = series.filter((s) => s.skipped === "analysis error").map((s) => s.sym);
  const scored = series.filter((s) => !s.skipped);
  const perStock = scored.map((s) => {
    const frozenDays = s.runs.reduce((t, r) => t + r.days, 0);
    const zeroDays = s.runs.reduce((t, r) => t + r.zeroVolumeDays, 0);
    const longest = s.runs.reduce((b, r) => (!b || r.days > b.days ? r : b), null);
    return { sym: s.sym, runs: s.runs.length, frozenDays, share: s.days ? (frozenDays / s.days) * 100 : 0,
      zeroVolumeShare: frozenDays ? (zeroDays / frozenDays) * 100 : null, longest };
  });
  const totalDays = scored.reduce((t, s) => t + s.days, 0);
  const allFrozen = perStock.reduce((t, x) => t + x.frozenDays, 0);
  const allZero = perStock.reduce((t, x) => t + (x.zeroVolumeShare == null ? 0 : (x.zeroVolumeShare / 100) * x.frozenDays), 0);
  const frozen = {
    aggregate: {
      frozenSharePct: totalDays ? (allFrozen / totalDays) * 100 : null,
      zeroVolumeSharePct: allFrozen ? (allZero / allFrozen) * 100 : null,
      stocksWithAnyFrozenRun: perStock.filter((x) => x.runs > 0).length,
    },
    worstStocks: [...perStock].sort((a, b) => b.share - a.share).slice(0, 25),
    note: "zeroVolumeSharePct is the share of frozen days with zero recorded volume. A high share suggests no trading (real but illiquid). A low share, with the same close repeated while volume is recorded, suggests a data feed fault.",
  };

  const main = judge(rows);                        // stale samples left out (the main result)
  const bootstrap = bootstrapGap(rows);
  const alt = judge(rows, { keepStale: true });    // every sample kept, for comparison
  const { verdicts: altVerdicts, ...altRest } = alt;
  const liq = judge(rows, { dropIlliquid: true }); // stale and illiquid samples both left out
  const { verdicts: liqVerdicts, ...liqRest } = liq;
  const illiqBlock = rows.filter((x) => x.v === "block" && x.illiquid).length;
  const blockTotal = rows.filter((x) => x.v === "block").length;
  const illiquid = {
    rule: `more than ${ILLIQUID_SHARE * 100}% of the ${LIQ_WINDOW} bars before the check had zero volume`,
    droppedSamples: rows.filter((x) => x.illiquid).length,
    droppedSharePct: rows.length ? (rows.filter((x) => x.illiquid).length / rows.length) * 100 : null,
    blockedSharePct: blockTotal ? (illiqBlock / blockTotal) * 100 : null,
  };
  return {
    period: dates.length ? { from: dates[0], to: dates[dates.length - 1] } : null,
    step, horizon,
    stocks: series.length - shortHistory.length - analysisError.length,
    skipped: {
      counts: { shortHistory: shortHistory.length, analysisError: analysisError.length, fetchFailed: failed.length },
      shortHistoryExamples: shortHistory.slice(0, 25),
      fetchFailedExamples: failed.slice(0, 25),
    },
    samples: rows.length,
    ...main,
    withStale: { ...altRest, verdicts: altVerdicts },   // same test with stale samples kept, side by side
    liquid: { ...liqRest, verdicts: liqVerdicts, illiquid },   // same test on liquid samples only
    frozen,
    uncertainty: bootstrap,
    limits: [
      "Survivorship bias: the universe is stocks listed today. Delisted or collapsed stocks are missing, and they would most often be blocked by the check, so the blocked group looks better than it was. Needs a point-in-time list of NSE securities to fix.",
      "Samples overlap (every 21 days, each outcome 63 days), so the sample counts overstate the independent evidence. See uncertainty for a resampled range.",
      "Benchmark is the Nifty 50 price index, not a total-return index, so vsNifty is slightly flattering to the index.",
      "No trading costs, taxes or slippage. Returns are simple 3-month price returns.",
    ],
    note: "liquid leaves out illiquid samples as well as stale ones, so it tests the check on stocks that trade. Main result leaves out samples with stale prices (the same close for 10 or more days in a row) and counts them under stale. withStale keeps them, so the two can be compared. Checks are taken every 21 trading days and each outcome runs 63, so neighbouring samples overlap. Treat sample counts as roughly a third of the rows. Costs and delisted stocks are not included.",
  };
}
