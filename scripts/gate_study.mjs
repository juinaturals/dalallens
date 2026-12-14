// Does the history check pick better buys? Pure logic, no network.
// Walks each stock through its own past, records the verdict the check would have given on each day,
// and compares the following 3 months with the same buy made regardless of the verdict.
// Every verdict uses only prices up to its own day (proof-core.js), so there is no look-ahead.
import "../public/engine.js";
import "../public/proof-core.js";
const P = globalThis.ProofCore;

const pct = (a, b) => (a / b - 1) * 100;
const med = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const iso = (t) => new Date((t + 19800) * 1000).toISOString().slice(0, 10);
const MIN_BLOCKED = 30;   // fewer blocked buys than this cannot show anything

// Verdict on each day from `start`, every `step` bars, with the 3-month outcome after the next day's close.
export function studySeries(sym, S, bench, { step = 21, horizon = 63, start = 300 } = {}) {
  const rows = [];
  if (!S || !S.c || S.c.length < start + horizon + 2) return { sym, rows, skipped: true };
  const bm = P.benchMap(bench);
  const cutOf = (i) => Object.fromEntries(Object.entries(S).map(([k, v]) => [k, Array.isArray(v) ? v.slice(0, i + 1) : v]));
  for (let i = start; i + 1 + horizon < S.c.length; i += step) {
    const a = P.analyse(cutOf(i), bench, { now: S.t[i] });
    if (!a.ok) continue;
    const buy = i + 1, sell = i + 1 + horizon, r = pct(S.c[sell], S.c[buy]);
    let ex = null;
    if (bm) { const x = bm(iso(S.t[buy])), y = bm(iso(S.t[sell])); if (x && y) ex = r - pct(y, x); }
    rows.push({ sym, d: iso(S.t[i]), v: a.verdict.verdict, r, ex });
  }
  return { sym, rows, skipped: false };
}

const stat = (list) => {
  if (!list.length) return { n: 0 };
  const r = list.map((x) => x.r), ex = list.map((x) => x.ex).filter((x) => x != null);
  return {
    n: r.length,
    win: (r.filter((x) => x > 0).length / r.length) * 100,
    median: med(r),
    avg: r.reduce((t, x) => t + x, 0) / r.length,
    worst: Math.min(...r),
    vsNifty: ex.length ? med(ex) : null,
  };
};

export function summarise(rows) {
  const by = { pass: [], caution: [], block: [] };
  for (const x of rows) (by[x.v] ||= []).push(x);
  const out = { all: stat(rows) };
  for (const k of Object.keys(by)) out[k] = stat(by[k]);
  const b = out.block, a = out.all;
  let verdict;
  if (!b.n || b.n < MIN_BLOCKED) verdict = `Too few blocked buys to judge (${b.n || 0}, need ${MIN_BLOCKED}).`;
  else if (b.median < a.median && b.win < a.win) verdict = "Blocked buys did worse than buying on any day. The check is picking weaker setups on this sample.";
  else verdict = "Blocked buys did not do worse than buying on any day. The check is not adding value on this sample.";
  return { verdicts: out, passMinusBlockMedian: out.pass.n && b.n ? out.pass.median - b.median : null, verdict };
}

// Same test on the early and late halves of the period, to see whether the result holds in both.
export function halves(rows) {
  if (rows.length < 2) return null;
  const dates = rows.map((x) => x.d).sort(), mid = dates[dates.length >> 1];
  return { split: mid, early: summarise(rows.filter((x) => x.d < mid)).verdicts, late: summarise(rows.filter((x) => x.d >= mid)).verdicts };
}

export function runStudy(series, opts = {}) {
  const rows = series.flatMap((s) => s.rows);
  const dates = rows.map((x) => x.d).sort();
  const skipped = series.filter((s) => s.skipped).map((s) => s.sym);
  return {
    period: dates.length ? { from: dates[0], to: dates[dates.length - 1] } : null,
    step: opts.step ?? 21, horizon: opts.horizon ?? 63,
    stocks: series.length - skipped.length, skipped: skipped.length,
    samples: rows.length,
    ...summarise(rows),
    halves: halves(rows),
    note: "Checks are taken every 21 trading days and each outcome runs 63, so neighbouring samples overlap. Treat sample counts as roughly a third of the rows. Costs and delisted stocks are not included.",
  };
}
