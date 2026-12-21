// Offline checks: the factor lab (scripts/factor_core.mjs) on synthetic markets where the right answer is known.
import { runLab, FACTORS, snapshotLab, MIN_INTERVALS } from "../scripts/factor_core.mjs";
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
let seed = 12345; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const gauss = () => { let s = 0; for (let i = 0; i < 6; i++) s += rnd(); return (s - 3) / 0.7071; };

// business days from 2016-01-04
function calendar(years) { const t = []; const d = new Date(Date.UTC(2016, 0, 4, 3, 45)); const end = Date.UTC(2016 + years, 0, 1); while (d.getTime() < end) { const w = d.getUTCDay(); if (w && w < 6) t.push(Math.floor(d.getTime() / 1000)); d.setUTCDate(d.getUTCDate() + 1); } return t; }
// each stock has its own steady drift (so last year's winners keep winning = momentum) plus noise
function market(years, nStocks, driftSpread, vol) {
  const t = calendar(years), N = t.length;
  const bench = { t, c: new Array(N) }; let b = 10000; for (let i = 0; i < N; i++) { b *= 1 + 0.0003 + 0.008 * gauss(); bench.c[i] = b; }
  const series = [];
  for (let s = 0; s < nStocks; s++) {
    const drift = (rnd() - 0.5) * 2 * driftSpread; let p = 100; const c = [], v = [];
    for (let i = 0; i < N; i++) { p *= 1 + drift + vol * gauss(); p = Math.max(p, 1); c.push(p); v.push(2e6); }
    series.push({ sym: "S" + s, t, c, v });
  }
  return { series, bench };
}
const get = (r, id) => r.factors.find((f) => f.id === id);

let { series, bench } = market(9, 160, 0.0012, 0.015);
let r = runLab(series, bench, {});
ok(r.universe.stocksWithHistory === 160 && r.universe.avgEligible > 100 && r.universe.months > 80, "universe: stocks with history, eligible count and months are reported");
const mom = get(r, "mom12_1"), rev = get(r, "rev1m"), hi = get(r, "hi52");
ok(mom.topCagrPct > mom.universeCagrPct + 3, "planted momentum: the top group beats the universe by a wide margin after costs (" + mom.topCagrPct + "% vs " + mom.universeCagrPct + "%)");
ok(mom.quintileAvgMonthlyPct[4] > mom.quintileAvgMonthlyPct[0] && mom.monotonic, "planted momentum: group averages rise from group 1 to group 5");
ok(mom.status === "supported" && mom.tStat >= 2 && mom.yearsBeatUniverse >= 6, "planted momentum is rated supported (t-stat, most years)");
ok(rev.status !== "supported", "the 1-month reversal factor is not rated supported when there is no reversal effect");
ok(hi.topCagrPct > hi.universeCagrPct, "a factor correlated with the planted drift also shows an edge");
ok(mom.avgTurnoverPct > 0 && mom.avgTurnoverPct < 100, "turnover is measured between the first and 100%");

// today's ranking
const td = r.today.mom12_1, mv = td.top.map((x) => x.value);
ok(td.eligible > 100 && td.topFifth === Math.round(td.eligible / 5) && td.top.length <= 40, "today: eligible count, a fifth of them, and at most 40 listed");
ok(mv.every((v, i) => i === 0 || v <= mv[i - 1]) && td.top.every((x) => x.px > 0 && x.tovCr > 0), "today: the list is sorted best first and carries price and traded value");
ok(Object.keys(r.today).length === 6 && r.todayDate === "2024-12-31", "today: every factor has a ranking, dated to the last day of data");

// costs really come off: same data, a heavy cost lowers the top-group return
const heavy = runLab(series, bench, { roundTripCostPct: 5 });
ok(get(heavy, "mom12_1").topCagrPct < mom.topCagrPct - 1, "a higher round-trip cost lowers the top group's result");

// walk-forward
const wf = r.walkForward;
ok(wf && wf.picks.length >= 4 && wf.picks.every((p) => p.chosenFrom >= 36), "walk-forward: every pick is made from at least 36 earlier months");
ok(wf.picks.filter((p) => p.factor && /mom|hi52|trend/.test(p.factor)).length >= wf.picks.length - 1, "walk-forward picks a drift-capturing factor, not a noise one");
ok(wf.cagrPct > wf.universeCagrPct && wf.beatsUniverse === true, "walk-forward beats the universe when a real edge exists");

// no look-ahead: scramble the final year of prices; earlier years' picks and results must not move
const lastYear = bench.t.findIndex((x) => new Date(x * 1000).getUTCFullYear() === 2024);
const s2 = series.map((s) => ({ ...s, c: s.c.map((x, i) => (i >= lastYear ? 100 + 50 * Math.sin(i * 7 + s.sym.length) : x)) }));
const r2 = runLab(s2, bench, {});
const early = (x) => x.walkForward.picks.filter((p) => p.year < 2024).map((p) => p.year + p.factor).join();
ok(early(r) === early(r2), "no look-ahead: changing the last year does not change earlier years' picks");
ok(JSON.stringify(r.walkForward.years.filter((y) => y.year < 2024)) === JSON.stringify(r2.walkForward.years.filter((y) => y.year < 2024)), "no look-ahead: earlier years' walk-forward results are identical");

// no edge anywhere: walk-forward should hold the market, and no factor is called supported
seed = 999; ({ series, bench } = market(9, 160, 0, 0.015));
r = runLab(series, bench, {});
ok(r.factors.every((f) => f.status !== "supported" || f.tStat < 3), "a market with no edge does not produce confident winners");
ok(r.walkForward && Math.abs(r.walkForward.cagrPct - r.walkForward.universeCagrPct) < 6, "with no edge the walk-forward result stays near the universe");

// guards
ok(runLab([], { t: calendar(2), c: calendar(2).map(() => 100) }, {}).factors.every((f) => f.status === "nodata"), "no stocks gives no-data, not a crash");
seed = 5; ({ series, bench } = market(3, 160, 0.001, 0.015));
r = runLab(series, bench, {});
ok(r.walkForward === null || r.walkForward.picks.length === 0, "three years is too short to walk forward, and says nothing rather than guessing");
ok(FACTORS.length === 6 && new Set(FACTORS.map((f) => f.id)).size === 6, "six distinct factors are tested");

// point-in-time scores
{
  seed = 777;
  const syms = Array.from({ length: 220 }, (_, i) => "Z" + i), dates = Array.from({ length: 15 }, (_, i) => new Date(Date.UTC(2025, i, 28)).toISOString().slice(0, 10));
  const skill = Object.fromEntries(syms.map((s) => [s, rnd() - 0.5]));
  const px = {}; syms.forEach((s) => { px[s] = [100]; for (let i = 1; i < dates.length; i++) px[s].push(px[s][i - 1] * (1 + 0.05 * skill[s] + 0.06 * gauss())); });
  const snaps = dates.map((d) => ({ date: d, rows: Object.fromEntries(syms.map((s) => [s, { sc: 50 + 40 * skill[s] + 5 * gauss(), pe: 10 + 30 * rnd(), pb: s === "Z0" ? -2 : 1 + 3 * rnd() }])) }));
  const at = (s, d) => px[s][dates.indexOf(d)] || null;
  const L = snapshotLab(snaps, at);
  const sc = L.cols.find((c) => c.id === "sc"), pe = L.cols.find((c) => c.id === "pe");
  ok(L.snapshots === 15 && L.intervals === 14 && L.ready === true, "scores: 15 monthly snapshots give 14 judged months and are ready");
  ok(sc.status === "supported" && sc.avgMonthlyExcessPct > 0.5 && sc.tStat >= 2, "scores: a score that really predicts returns is rated supported (" + sc.avgMonthlyExcessPct + "% a month, t " + sc.tStat + ")");
  ok(pe.status !== "supported", "scores: a column with no relation to returns is not rated supported");
  ok(L.cols.find((c) => c.id === "roe").status === "collecting" && L.cols.find((c) => c.id === "roe").months === 0, "scores: a column the snapshots do not hold stays collecting with zero months");
  const early = snapshotLab(snaps.slice(0, 5), at);
  ok(early.ready === false && early.cols.find((c) => c.id === "sc").status === "collecting" && early.needed === MIN_INTERVALS, "scores: five snapshots are 'collecting', never a verdict");
  ok(snapshotLab(snaps.slice(0, 1), at).intervals === 0 && snapshotLab([], at).snapshots === 0, "scores: one snapshot or none judges nothing and does not crash");
  // no look-ahead: change prices after the 8th snapshot and the first 7 judged months must not move
  const px2 = JSON.parse(JSON.stringify(px)); syms.forEach((s) => { for (let i = 9; i < dates.length; i++) px2[s][i] = 100 + 40 * Math.sin(i * 3 + s.length); });
  const a1 = snapshotLab(snaps.slice(0, 9), at), a2 = snapshotLab(snaps.slice(0, 9), (s, d) => px2[s][dates.indexOf(d)] || null);
  ok(JSON.stringify(a1) === JSON.stringify(a2), "scores: later prices do not change an earlier month's judgement");
}
console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
