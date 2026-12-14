// Gate study and results-season tests. Synthetic prices only; no network.
import "../public/engine.js";
import "../public/proof-core.js";
import { studySeries, summarise, judge, runStudy, longestFlat, frozenRuns, MIN_BLOCKED, seriesFromChart, bootstrapGap } from "../scripts/gate_study.mjs";
const P = globalThis.ProofCore;
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };

function make(seed, drift, n = 1600) {
  let s = seed; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const out = { t: [], o: [], h: [], l: [], c: [], v: [] }; let p = 100, t = Date.UTC(2019, 0, 4, 4) / 1000;
  while (out.c.length < n) {
    const d = new Date(t * 1000).getUTCDay();
    if (d !== 0 && d !== 6) {
      const prev = p; p *= Math.exp(drift + 0.018 * Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd()));
      out.t.push(t); out.o.push(prev); out.h.push(Math.max(prev, p) * 1.005); out.l.push(Math.min(prev, p) * 0.995); out.c.push(p); out.v.push(1e5 + rnd() * 1e5);
    }
    t += 86400;
  }
  return out;
}
const iso = (t) => new Date((t + 19800) * 1000).toISOString().slice(0, 10);
const row = (v, r, d, stale = false) => ({ v, r, d, stale, ex: null });
function addD(d, k) { return new Date(Date.parse(d + "T00:00:00Z") + k * 864e5).toISOString().slice(0, 10); }

// 1. Study output is well-formed.
const S = make(7, 0.0003), st = studySeries("TEST", S, make(9, 0.0002));
ok(st.skipped === null && st.rows.length > 20, `study produces samples (${st.rows.length})`);
ok(st.rows.every((x) => ["pass", "caution", "block"].includes(x.v) && Number.isFinite(x.r) && typeof x.stale === "boolean"), "every sample has a verdict, a return and a stale flag");

// 2. Return matches a hand calculation: buy the close after the check day, sell 63 bars later.
const x0 = st.rows[0], i0 = S.t.findIndex((t) => iso(t) === x0.d);
ok(Math.abs((S.c[i0 + 64] / S.c[i0 + 1] - 1) * 100 - x0.r) < 1e-9, "outcome is buy next close, sell 63 bars later");

// 3. No look-ahead: verdicts do not change when later prices are removed.
const cut = 1000, full = studySeries("A", S, null).rows, part = studySeries("A", Object.fromEntries(Object.entries(S).map(([k, v]) => [k, Array.isArray(v) ? v.slice(0, cut) : v])), null).rows;
const pDates = new Set(part.map((x) => x.d)), fromFull = full.filter((x) => pDates.has(x.d));
ok(part.length > 5 && fromFull.length === part.length && fromFull.every((x, i) => x.v === part[i].v && x.d === part[i].d), "verdicts do not change when later prices are removed");

// 4. Skip reasons are reported.
ok(studySeries("SHORT", make(4, 0, 200), null).skipped === "short history", "short history is reported as skipped");

// 5. Stale-price detection.
ok(longestFlat([1, 2, 2, 2, 3], 0, 4) === 2, "longestFlat counts repeated closes");
ok(longestFlat([1, 1, 1, 1, 1, 1, 2], 0, 6) === 5, "longestFlat finds a long flat run");
const frozen = make(5, 0.0002); for (let k = 900; k < 960; k++) frozen.c[k] = frozen.c[899];
const fr = studySeries("FROZEN", frozen, null).rows;
ok(fr.some((x) => x.stale) && fr.some((x) => !x.stale), "samples touching a frozen price run are marked stale, others are not");

// 6. Summary: stale rows are left out of statistics and counted separately.
const rows = [row("block", -10, "2020-01-01"), row("block", 50, "2020-02-01", true), row("pass", 8, "2020-03-01"), row("block", -6, "2020-04-01")];
const sm = summarise(rows);
ok(sm.verdicts.block.n === 2 && Math.abs(sm.verdicts.block.median + 8) < 1e-9, "stale block sample is excluded from the block median");
ok(Math.abs(sm.stale.block - (1 / 3) * 100) < 1e-9 && sm.stale.all === 25, "stale share is reported per verdict and overall");

// 7. Verdict needs blocked buys to do worse overall AND in both halves.
const mk = (v, r, d) => ({ v, r, d, stale: false, ex: null });
const worseBoth = [];
for (let i = 0; i < 40; i++) worseBoth.push(mk("block", -4 + (i % 3), "2019-06-01"), mk("pass", 6 + (i % 4), "2019-06-01"));
for (let i = 0; i < 40; i++) worseBoth.push(mk("block", -4 + (i % 3), "2024-06-01"), mk("pass", 6 + (i % 4), "2024-06-01"));
const j1 = judge(worseBoth);
ok(/in both halves of the period/.test(j1.verdict) && j1.worse.overall && j1.worse.early && j1.worse.late, "worse in both halves is reported as such");

const reversed = [];
for (let i = 0; i < 40; i++) reversed.push(mk("block", -4 + (i % 3), "2019-06-01"), mk("pass", 6 + (i % 4), "2019-06-01"));
for (let i = 0; i < 40; i++) reversed.push(mk("block", 10 + (i % 3), "2024-06-01"), mk("pass", 0 + (i % 4), "2024-06-01"));
const j2 = judge(reversed);
ok(!/in both halves of the period/.test(j2.verdict) && /overall, but not in both halves/.test(j2.verdict) && !j2.worse.late, "a reversal in the later half is reported as not proven");

ok(/Too few/.test(judge([mk("block", -5, "2020-01-01"), mk("pass", 5, "2020-01-01")]).verdict), "small blocked sample is not judged");

const res = runStudy([st], { failed: [{ sym: "XYZ", why: "HTTP 404" }] });
ok(res.skipped.counts.fetchFailed === 1 && res.skipped.fetchFailedExamples[0].sym === "XYZ", "fetch failures are reported with their reason");
ok(res.period && res.halves && res.stale && res.note.includes("stale"), "run output has period, halves, stale shares and caveat");
ok(res.withStale && res.withStale.worse && res.withStale.verdicts && typeof res.withStale.verdict === "string", "run output includes the with-stale comparison");
const stalePile = [];
for (let i = 0; i < 40; i++) stalePile.push(mk("block", -4 + (i % 3), "2019-06-01"), mk("pass", 6 + (i % 4), "2019-06-01"));
for (let i = 0; i < 40; i++) stalePile.push(mk("block", -4 + (i % 3), "2024-06-01"), mk("pass", 6 + (i % 4), "2024-06-01"));
for (let i = 0; i < 30; i++) stalePile.push({ v: "block", r: 0, d: "2024-07-01", stale: true, ex: null });
const jm = judge(stalePile), jk = judge(stalePile, { keepStale: true });
ok(jm.verdicts.block.n === 80 && jk.verdicts.block.n === 110, "main result drops stale samples and the with-stale result keeps them");

// 8. Results seasons: windows of 10 to 60 days after each quarter end, only finished ones, measured by hand.
const T = make(3, 0.0002, 1700), qs = ["2023-03-31", "2023-06-30", "2024-03-31", "2026-12-01"];
const R = P.resultsSeason(T, qs);
ok(R.n === 3, `finished windows only (${R.n} of 4 quarters)`);
const a = T.t.findIndex((t) => iso(t) > addD("2023-03-31", 10)) - 1, b = T.t.findIndex((t) => iso(t) > addD("2023-03-31", 60)) - 1;
ok(R.rows[0].q === "2023-03-31" && Math.abs(R.rows[0].r - (T.c[b] / T.c[a] - 1) * 100) < 1e-9, "one season matches a hand calculation");
ok(R.up >= 0 && R.up <= 100 && R.worst <= R.median && R.median <= R.best, "summary ordering holds");
ok(P.resultsSeason(T, []).n === 0 && P.resultsSeason(T, ["bad"]).n === 0, "no quarters or bad dates gives nothing");

// 9. Frozen runs: zero-volume and recorded-volume stretches are told apart.
{
  const F = make(11, 0.0002, 400);
  for (let k = 100; k < 120; k++) { F.c[k] = F.c[99]; F.v[k] = 0; }      // 20 frozen closes, no volume
  F.v[99] = 0;                                                          // the anchor day of the run also had no trades
  for (let k = 200; k < 215; k++) { F.c[k] = F.c[199]; F.v[k] = 5e4; }   // 15 frozen closes, volume recorded
  const runs = frozenRuns(F);
  const noVol = runs.find((r) => r.from === iso(F.t[99]));
  const feed = runs.find((r) => r.from === iso(F.t[199]));
  ok(runs.length >= 2 && noVol && feed, "both frozen stretches are found");
  ok(noVol && noVol.zeroVolumeDays === noVol.days, "a frozen stretch with no volume is marked as no trading");
  ok(feed && feed.zeroVolumeDays === 0, "a frozen stretch with recorded volume is marked as a likely feed fault");
  const withRuns = studySeries("FROZEN2", F, null);
  ok(withRuns.runs.length >= 2 && typeof withRuns.days === "number", "study output carries the frozen runs per stock");
  const full = runStudy([withRuns]);
  ok(full.frozen && full.frozen.aggregate.frozenSharePct > 0 && full.frozen.worstStocks[0].sym === "FROZEN2", "run output reports frozen shares and worst stocks");
}

// 10. Liquidity filter: illiquid samples are flagged and can be dropped.
{
  const L = make(21, 0.0002, 600);
  for (let k = 380; k < 560; k++) L.v[k] = 0;      // a long zero-volume stretch
  const lr = studySeries("LIQ", L, null).rows;
  ok(lr.some((x) => x.illiquid) && lr.some((x) => !x.illiquid), "samples after a zero-volume stretch are flagged illiquid, others are not");
  const mixed = [];
  for (let i = 0; i < 40; i++) mixed.push({ v: "block", r: -4, d: "2019-06-01", stale: false, illiquid: true, ex: null });
  for (let i = 0; i < 40; i++) mixed.push({ v: "block", r: 9, d: "2019-06-01", stale: false, illiquid: false, ex: null });
  for (let i = 0; i < 40; i++) mixed.push({ v: "pass", r: 5, d: "2019-06-01", stale: false, illiquid: false, ex: null });
  const kept = judge(mixed, { dropIlliquid: true }), all = judge(mixed);
  ok(kept.verdicts.block.n === 40 && all.verdicts.block.n === 80, "dropping illiquid samples removes only the illiquid ones");
  const res2 = runStudy([studySeries("LIQ", L, null)]);
  ok(res2.liquid && res2.liquid.illiquid && typeof res2.liquid.verdict === "string" && res2.liquid.illiquid.rule.includes("zero volume"), "run output includes the liquid-only result and the rule used");
}

// 11. Prices match the app: adjusted close is used, so a split does not look like a crash.
{
  const n = 10, ts = Array.from({ length: n }, (_, i) => 1600000000 + i * 86400);
  const raw = [100, 100, 100, 100, 100, 10, 10, 10, 10, 10];          // 1-for-10 split on day 5, raw close
  const adjC = [10, 10, 10, 10, 10, 10, 10, 10, 10, 10];              // adjusted close is continuous
  const S = seriesFromChart({ timestamp: ts, indicators: { quote: [{ close: raw, volume: Array(n).fill(1000) }], adjclose: [{ adjclose: adjC }] } });
  ok(S.c.every((c) => c === 10) && S.c.length === n, "a split does not appear as a crash: adjusted close is used");
  const F = seriesFromChart({ timestamp: ts, indicators: { quote: [{ close: raw, volume: Array(n).fill(0) }] } });
  ok(F.c[0] === 100 && F.c[9] === 10, "falls back to raw close when adjusted close is missing");
  ok(seriesFromChart({ timestamp: [1, 2], indicators: { quote: [{ close: [null, 5], volume: [0, 0] }], adjclose: [{ adjclose: [null, 5] }] } }).c.length === 1, "bad prices are dropped");
}

// 12. Uncertainty: a real gap gives a range that excludes 0; no gap gives a range that includes 0; same seed, same answer.
{
  const real = [];
  for (let i = 0; i < 60; i++) real.push({ sym: "S" + (i % 12), v: "block", r: -5 + (i % 4), stale: false, d: "2020-01-01" });
  for (let i = 0; i < 60; i++) real.push({ sym: "S" + (i % 12), v: "pass", r: 6 + (i % 4), stale: false, d: "2020-01-01" });
  const b1 = bootstrapGap(real, { B: 300 }), b2 = bootstrapGap(real, { B: 300 });
  ok(b1 && b1.high95Pct < 0 && b1.probBlockWorsePct > 95, "a clear gap gives a range below zero");
  ok(b1.gapMedianPct === b2.gapMedianPct && b1.low95Pct === b2.low95Pct, "same seed gives the same range");
  const none = [];
  for (let i = 0; i < 240; i++) none.push({ sym: "N" + (i % 24), v: i % 3 === 0 ? "block" : "pass", r: (i * 7) % 11 - 5, stale: false, d: "2020-01-01" });
  const bn = bootstrapGap(none, { B: 300 });
  ok(bn && bn.low95Pct <= 0 && bn.high95Pct >= 0, "no real gap gives a range that includes zero");
  ok(bootstrapGap([{ sym: "A", v: "block", r: 1, stale: false }], { B: 10 }) === null, "one stock is too few to resample");
}

// 13. The known limits are always reported with the result.
{
  const res3 = runStudy([studySeries("LIM", make(31, 0.0002, 800), null)]);
  ok(Array.isArray(res3.limits) && res3.limits.some((x) => /Survivorship/.test(x)), "survivorship bias is reported with every result");
  ok(res3.uncertainty === null || typeof res3.uncertainty.high95Pct === "number", "uncertainty range is reported with every result");
}

console.log(fails ? `${fails} FAILED` : "All gate study checks passed.");
process.exit(fails ? 1 : 0);
