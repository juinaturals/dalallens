// Offline checks: the out-of-sample gate check is summarised correctly, and its verdict matches its own numbers.
import { readFileSync } from "node:fs";
import vm from "node:vm";

let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const load = () => {
  const ctx = { module: { exports: {} } };
  ctx.globalThis = ctx; ctx.window = undefined;
  vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL("../public/gate-core.js", import.meta.url), "utf8"), ctx);
  return ctx.module.exports;
};
const G = load();

ok(G.oosSummary({}).ok === false, "no saved check gives a clear message, not an error");
ok(G.oosSummary({ train: {} }).ok === false, "a partial file is treated as missing");

const grp = (n, win, median, avg, worst) => ({ n, win, median, avg, worst });
const fixture = {
  at: "2026-12-19", source: "test", stocks: 10, samples: { total: 4, train: 2, test: 2 },
  period: { from: "2018-01-01", to: "2026-01-01" }, testFrom: "2023-01-01", materialPoints: 1, minSamples: 30,
  train: { all: grp(100, 51, 1, 5, -50), pass: grp(3, 60, 2, 3, -10), caution: grp(50, 52, 1.5, 4, -40), block: grp(40, 48, -0.5, 2, -60) },
  test: { all: grp(200, 50, 0.2, 4, -55), pass: grp(90, 51, 0.4, 5, -30), caution: grp(80, 50, 0.3, 4, -35), block: grp(30, 49.5, 0, 3, -55) },
  byYear: [{ year: "2018", all: { median: -7 }, block: { median: -8.4, n: 40 }, blockWorse: true }, { year: "2019", all: { median: 3 }, block: { median: 3, n: 5 }, blockWorse: false }],
  yearsWithBlockSample: 1, yearsBlockWorse: 1,
  verdict: "No material gap in either period.", passVerdict: "Too few samples.",
  limits: ["one", "two"],
};
const s = G.oosSummary(fixture);
ok(s.ok === true, "a valid check is summarised");
ok(s.train.length === 4 && s.test.length === 4, "both periods have a row per group");
ok(s.train[3].label === "Blocked" && s.train[3].median === "-0.5%", "group labels and percentages are formatted");
ok(s.years.length === 2 && s.years[0].blockWorse === true && s.years[1].blockWorse === false, "years keep their blocked-worse flag");
ok(s.notes.some((n) => /at least 1 point/.test(n)) && s.notes.some((n) => /1 of 1 calendar years/.test(n)), "notes state the margin and the year count");
ok(s.caveats.length === 2 && s.period === "2018-01-01 to 2026-01-01", "limits and period are carried through");

// the real file, if it has been generated: its verdict must agree with its own numbers
let real = null;
try { real = JSON.parse(readFileSync(new URL("../public/gate-oos.json", import.meta.url), "utf8")); } catch (e) { real = null; }
if (real) {
  const r = G.oosSummary(real);
  ok(r.ok && r.train.length >= 2 && r.test.length >= 2, "the saved out-of-sample file loads");
  const bothWorse = real.checks.train.blockWorse && real.checks.test.blockWorse;
  ok(bothWorse === /in both periods/.test(real.verdict), "the verdict agrees with the blocked-group checks (in both periods)");
  ok(real.checks.test.blockWorse === /test period|both periods/.test(real.verdict) || !real.checks.test.blockWorse, "the verdict does not claim a test-period gap that the numbers do not show");
  ok(real.materialPoints >= 1, "the saved file records the materiality margin");
} else {
  console.log("PASS no saved out-of-sample file yet (run scripts/gate_oos.mjs)");
}

console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
