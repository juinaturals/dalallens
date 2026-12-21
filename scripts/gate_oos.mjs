// Out-of-sample check of the history gate, run offline on the packed price history in this repo (no internet).
// It reuses the same study as scripts/gate_study.mjs (same samples, same 3-month outcome, same stale and illiquid rules),
// then splits the samples by date: a training period (before TEST_FROM) and a test period (TEST_FROM onwards),
// and by calendar year. A rule only counts if the same pattern appears in BOTH periods.
// Usage: node scripts/gate_oos.mjs [sampleEvery]   (sampleEvery = 1 uses all stocks; 3 uses every third stock, for a quick run)
// Writes public/gate-oos.json. Educational, past data only. Not a forecast and not advice.
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join, basename } from "node:path";
import vm from "node:vm";
import "../public/engine.js";
import "../public/proof-core.js";
import { studySeries, runStudy, summarise } from "./gate_study.mjs";
import { loadDays, makeTail, extend, extendIndex, unsafe } from "./lib/tail.mjs";
// Sessions saved since the packed history ends (history/daily, written by fetch_bhav_daily.mjs). Empty folder = packed history only, as before.
const TAIL = makeTail(loadDays(new URL("../history/daily/", import.meta.url)));

const TEST_FROM = "2023-01-01";
const MIN_N = 30;          // fewer samples than this in a group means no conclusion
const MATERIAL = 1.0;      // a median gap smaller than this (percentage points over 3 months) is not treated as a real difference
const every = Math.max(1, Number(process.argv[2] || 1));

// The history codec is a browser script; load it into a sandbox to get its decoder.
const codecSrc = await readFile(new URL("../public/history-codec.js", import.meta.url), "utf8");
const sandbox = { module: { exports: {} }, Blob, Response, DecompressionStream, Uint8Array, console };
sandbox.globalThis = sandbox;
vm.runInNewContext(codecSrc, sandbox);
const { decodeHistory } = sandbox.module.exports;

const PACKED = new URL("../packed/prices/", import.meta.url).pathname;
const toSeries = (bars) => ({ t: bars.map((b) => b.d), c: bars.map((b) => +b.c), v: bars.map((b) => b.v || 0) });

const files = [];
for (const dir of (await readdir(PACKED)).sort()) for (const f of await readdir(join(PACKED, dir))) if (f.endsWith(".bin")) files.push(join(PACKED, dir, f));
const bench = toSeries(extendIndex(await decodeHistory(await readFile(join(PACKED, "I", "IDX_NSEI.bin"))), TAIL));

// Survivorship: add the stocks that were later delisted (history/bhav_index.json marks them, and their daily bars are in packed/bhav).
// Their raw closes are not adjusted for splits or bonus issues, so a stock is left out if the index flags a possible corporate action
// or if any single day moves by more than 30%. Set SURVIVORSHIP=0 to run without them.
const SURV = process.env.SURVIVORSHIP !== "0";
const survivorship = { listed: 0, withData: 0, included: 0, excludedCorporateAction: 0, excludedBigMove: 0, noData: 0 };
const delistedSeries = [];
if (SURV) {
  const idx = JSON.parse(await readFile(new URL("../history/bhav_index.json", import.meta.url), "utf8")).index || {};
  for (const [sym, info] of Object.entries(idx)) {
    if (!info || info.delisted !== true) continue;
    survivorship.listed++;
    const file = new URL("../packed/bhav/" + sym.charAt(0).toUpperCase() + "/" + sym + ".bin", import.meta.url).pathname;
    let S;
    try { S = toSeries(await decodeHistory(await readFile(file))); survivorship.withData++; } catch { survivorship.noData++; continue; }
    if ((info.possibleCorporateAction || []).length) { survivorship.excludedCorporateAction++; continue; }
    let bigMove = false;
    for (let k = 1; k < S.c.length && !bigMove; k++) if (Math.abs(S.c[k] / S.c[k - 1] - 1) > 0.3) bigMove = true;
    if (bigMove) { survivorship.excludedBigMove++; continue; }
    delistedSeries.push({ sym, S });
  }
}
survivorship.included = delistedSeries.length;

const series = [], failed = [];
const picked = files.filter((_, i) => i % every === 0 && basename(_, ".bin") !== "IDX_NSEI");
for (const f of picked) {
  const sym = basename(f, ".bin");
  try { series.push(studySeries(sym, toSeries(extend(unsafe(sym), await decodeHistory(await readFile(f)), TAIL)), bench)); }
  catch (e) { failed.push({ sym, why: String(e.message || e).slice(0, 80) }); }
}
for (const { sym, S } of delistedSeries) {
  try { series.push(studySeries(sym, S, bench)); }
  catch (e) { failed.push({ sym, why: String(e.message || e).slice(0, 80) }); }
}
const study = runStudy(series, { failed });
const rows = series.flatMap((s) => s.rows);
const yearOf = (d) => d.slice(0, 4);

const train = rows.filter((x) => x.d < TEST_FROM), test = rows.filter((x) => x.d >= TEST_FROM);
const sT = summarise(train), sE = summarise(test);

// A gap counts only if it is at least MATERIAL points of median return, with enough samples in both groups.
const gap = (s) => {
  const a = s.verdicts.all, b = s.verdicts.block, p = s.verdicts.pass, c = s.verdicts.caution;
  const blockGap = a.n && b.n >= MIN_N ? a.median - b.median : null;          // positive = blocked buys did worse
  const passGap = p.n >= MIN_N && c.n >= MIN_N ? p.median - c.median : null;  // positive = Pass beat Caution
  return {
    blockGap: blockGap == null ? null : +blockGap.toFixed(2),
    blockWorse: blockGap != null && blockGap >= MATERIAL && b.win < a.win,
    blockSamples: b.n,
    passGap: passGap == null ? null : +passGap.toFixed(2),
    passBeatsCaution: passGap != null && passGap >= MATERIAL,
    passSamples: p.n,
    enoughPass: p.n >= MIN_N,
  };
};
const checks = { train: gap(sT), test: gap(sE) };
const years = [...new Set(rows.map((x) => yearOf(x.d)))].sort();
const byYear = years.map((y) => {
  const s = summarise(rows.filter((x) => yearOf(x.d) === y));
  const pick = (k) => ({ n: s.verdicts[k].n, win: +(s.verdicts[k].win ?? NaN).toFixed(1), median: +(s.verdicts[k].median ?? NaN).toFixed(1), worstDD: +(s.verdicts[k].worstDD ?? NaN).toFixed(1) });
  const g = gap(s);
  return { year: y, all: pick("all"), block: pick("block"), pass: pick("pass"), caution: pick("caution"), blockGap: g.blockGap, blockWorse: g.blockWorse };
});
const yearsWithBlock = byYear.filter((y) => y.block.n >= MIN_N).length;
const yearsBlockWorse = byYear.filter((y) => y.blockWorse).length;

const tr = checks.train.blockWorse, te = checks.test.blockWorse;
const verdict = tr && te
  ? "Blocked buys did worse than buying on any day by at least " + MATERIAL + " point in both periods. The history check may be picking weaker setups."
  : te && !tr
    ? "Blocked buys were worse by at least " + MATERIAL + " point only in the test period. Not confirmed in the training period, so this is not a reliable pattern yet."
    : tr && !te
      ? "Blocked buys were worse in the training period (by " + checks.train.blockGap + " points), but in the test period the gap was " + (checks.test.blockGap == null ? "not measurable" : checks.test.blockGap + " points") + ", below the " + MATERIAL + "-point threshold."
      : "No material gap: blocked buys were not worse than buying on any day by at least " + MATERIAL + " point in either period. The history check did not show a reliable out-of-sample edge.";
const passVerdict = !checks.train.enoughPass || !checks.test.enoughPass
  ? "The Pass group has too few samples in at least one period (under " + MIN_N + "), so the Pass tier cannot be judged yet."
  : checks.train.passBeatsCaution && checks.test.passBeatsCaution
    ? "The Pass group beat the Caution group by at least " + MATERIAL + " point in both periods."
    : "The Pass group did not beat the Caution group by at least " + MATERIAL + " point in both periods, so the tiers do not rank as designed.";

const out = {
  at: new Date().toISOString().slice(0, 10),
  source: "packed price history in this repository (offline run, no internet)",
  stocks: series.filter((s) => !s.skipped).length,
  survivorship: SURV ? survivorship : null,
  sampleEvery: every,
  period: { from: rows.length ? rows.map((x) => x.d).sort()[0] : null, to: rows.length ? rows.map((x) => x.d).sort().at(-1) : null },
  testFrom: TEST_FROM,
  horizon: "63 trading days (about 3 months)",
  samples: { total: rows.length, train: train.length, test: test.length },
  train: sT.verdicts,
  test: sE.verdicts,
  byYear,
  yearsWithBlockSample: yearsWithBlock,
  yearsBlockWorse: yearsBlockWorse,
  materialPoints: MATERIAL,
  minSamples: MIN_N,
  checks,
  verdict,
  passVerdict,
  definitions: {
    win: "share of samples whose 3-month price return was above zero",
    median: "median 3-month price return",
    avg: "average 3-month price return",
    worst: "worst single 3-month price return",
    worstDD: "worst drawdown inside the 3-month holding period: the lowest close against the buy price",
    vsNifty: "median 3-month return minus the Nifty 50 price index over the same dates",
  },
  limits: [
    "Survivorship bias: only stocks listed today are in the packed history. Delisted or collapsed stocks are missing.",
    "Samples overlap, so sample counts overstate the independent evidence.",
    "No trading costs, taxes or slippage. Returns are price returns only.",
    "Benchmark is the Nifty 50 price index.",
    "A split into periods is a check, not proof. A rule that holds in one period can still fail in the next.",
  ],
  skippedStocks: study.skipped ?? null,
};
await writeFile(new URL("../public/gate-oos.json", import.meta.url), JSON.stringify(out, null, 1) + "\n");
console.log("stocks:", out.stocks, "samples:", out.samples);
console.log("train blockWorse:", checks.train.blockWorse, "test blockWorse:", checks.test.blockWorse);
console.log("block gap train/test:", checks.train.blockGap, checks.test.blockGap, "pass gap train/test:", checks.train.passGap, checks.test.passGap);
console.log("years with block sample:", yearsWithBlock, "block worse in:", yearsBlockWorse);
console.log(verdict);
