// Offline checks: the demotion rule (public/demote-core.js) and the saved public/demotions.json.
import { readFileSync } from "node:fs";
import vm from "node:vm";
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const mod = { exports: {} };
vm.runInNewContext(readFileSync(new URL("../public/demote-core.js", import.meta.url), "utf8"), { module: mod, console });
const D = mod.exports;
const J = (p) => JSON.parse(readFileSync(new URL("../public/" + p, import.meta.url), "utf8"));

// classification boundaries
ok(D.classify(-0.01, 500) === "demoted", "a negative test median after costs is demoted");
ok(D.classify(0, 500) === "marginal" && D.classify(0.49, 500) === "marginal", "zero to just under the margin is marginal, not demoted");
ok(D.classify(0.5, 500) === "supported", "at the margin is supported");
ok(D.classify(-5, 99) === "thin", "too few samples is thin, never demoted on a small sample");
ok(D.classify(null, 500) === "nodata", "no number is nodata");

// reversal rows
const rev = { at: "t", rows: [
  { side: "bear", grade: "A", period: "test", n: 1259, medianRetAfterCostPct: -1.77 }, { side: "bear", grade: "A", period: "train", n: 1337, medianRetAfterCostPct: -4.79 },
  { side: "bull", grade: "A", period: "test", n: 400, medianRetAfterCostPct: 2.2 }, { side: "bull", grade: "A", period: "train", n: 400, medianRetAfterCostPct: 1 },
  { side: "bull", grade: "B", period: "test", n: 20, medianRetAfterCostPct: -3 },
] };
let r = D.evaluate(rev, null, null);
ok(r.byId["rev:bear:A"].status === "demoted" && r.byId["rev:bear:A"].severity === "both-periods", "A-grade bearish reversal is demoted, in both periods");
ok(r.byId["rev:bull:A"].status === "supported", "a positive grade stays supported");
ok(r.byId["rev:bull:B"].status === "thin", "a thin grade is not demoted on 20 samples");
ok(D.isDemoted(r, "rev:bear:A") && !D.isDemoted(r, "rev:bull:A") && !D.isDemoted(r, "rev:none:Z"), "isDemoted answers by id, unknown ids are not demoted");
ok(r.rules[0].status === "demoted", "demoted rules are listed first");

// re-promotion when a later run is positive, and the change log
const rev2 = JSON.parse(JSON.stringify(rev)); rev2.rows[0].medianRetAfterCostPct = 1.4;
const r2 = D.evaluate(rev2, null, null);
ok(r2.byId["rev:bear:A"].status === "supported", "a signal is promoted again when its test result turns positive");
const ch = D.diff(r, r2);
ok(ch.length === 1 && ch[0].change === "promoted" && ch[0].id === "rev:bear:A", "diff reports the promotion");
ok(D.diff(r2, r)[0].change === "demoted", "diff reports a new demotion");
ok(D.diff(null, r).length === 0, "no change log on the very first run");

// patterns
const pat = { rows: [
  { name: "Bear flag", bias: "bear", confirmed: false, period: "test", n: 1634, medianRetAfterCostPct: -3.9 },
  { name: "Bear flag", bias: "bear", confirmed: true, period: "test", n: 528, medianRetAfterCostPct: 1.1 },
  { name: "Old", bias: "bull", confirmed: true, period: "test", n: 300, medianRetPct: -0.2 },
] };
const rp = D.evaluate(null, pat, null);
ok(rp.byId["pat:Bear flag:bear:0"].status === "demoted" && rp.byId["pat:Bear flag:bear:1"].status === "supported", "confirmed and unconfirmed patterns are judged separately");
ok(rp.byId["pat:Old:bull:1"].status === "demoted", "older files without an after-cost column fall back to the plain median");

// history gate Pass tier
const oos = { test: { all: { n: 100000, median: 0.68 }, pass: { n: 8245, median: 0.106 } }, train: { pass: { n: 505, median: -1.1 } } };
const rg = D.evaluate(null, null, oos);
ok(rg.byId["gate:pass"].status === "demoted", "Pass tier is demoted: median 0.1% gross is negative after costs");
const oos2 = { test: { all: { n: 100000, median: 1.0 }, pass: { n: 5000, median: 1.2 } } };
ok(D.evaluate(null, null, oos2).byId["gate:pass"].status === "demoted", "Pass tier is demoted when it does not beat the all-days median by the margin");
const oos3 = { test: { all: { n: 100000, median: 0.5 }, pass: { n: 5000, median: 3.0 } } };
ok(D.evaluate(null, null, oos3).byId["gate:pass"].status === "supported", "Pass tier is supported when it clearly beats the baseline after costs");
ok(D.evaluate(null, null, null).rules.length === 0 && D.evaluate({}, {}, {}).rules.length === 0, "missing evidence files give no rules and no crash");

// the saved file matches the saved evidence
const d = J("demotions.json"), rv = J("reversal-evidence.json");
ok(Array.isArray(d.rules) && d.rules.length > 0 && d.counts, "demotions.json has rules and counts");
for (const x of rv.rows.filter((y) => y.period === "test")) {
  const rule = d.rules.find((q) => q.id === "rev:" + x.side + ":" + x.grade);
  ok(rule && (rule.status === "demoted") === (x.medianRetAfterCostPct < 0), "demotions.json agrees with reversal-evidence for " + x.side + " " + x.grade);
}
ok(d.rules.find((q) => q.id === "rev:bear:A").status === "demoted", "A-grade bearish reversals are demoted in the saved file");
ok(d.rules.find((q) => q.id === "gate:pass").status === "demoted", "the history gate Pass tier is demoted in the saved file");
ok(!/works|profitable|recommend/i.test(JSON.stringify(d.rules.map((q) => q.reason))), "reasons do not claim a signal works");
console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
