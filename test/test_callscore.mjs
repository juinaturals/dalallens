import assert from "node:assert/strict";
import "../public/callscore-core.js";
const C = globalThis.CallScore;
let n = 0; const t = (name, f) => { f(); n++; console.log("PASS " + name); };
const call = (s, act, price = 100) => ({ s, act, price, stop: 0, why: "w" });
const series = (pts) => ({ t: pts.map(([d]) => Date.parse(d + "T04:00:00Z") / 1000), c: pts.map(([, c]) => c) });
const nifty = series([["2026-01-05", 100], ["2026-02-05", 102], ["2026-04-06", 105]]);

t("month ends are clamped", () => assert.equal(C.addMonths("2026-01-31", 1), "2026-02-28"));
t("an unchanged call is not recorded twice", () => {
  const a = C.record([], [call("A", "HOLD")], "2026-01-05");
  assert.equal(C.record(a, [call("A", "HOLD")], "2026-01-06"), a);
});
t("same day: the latest call wins, and a flip back leaves no row", () => {
  let r = C.record([], [call("A", "HOLD")], "2026-01-05");
  r = C.record(r, [call("A", "EXIT")], "2026-01-06");
  r = C.record(r, [call("A", "TRIM")], "2026-01-06");
  assert.deepEqual(r.map((x) => x.a), ["HOLD", "TRIM"]);
  assert.deepEqual(C.record(r, [call("A", "HOLD")], "2026-01-06").map((x) => x.a), ["HOLD"]);
});
t("a top up that beat Nifty is right, an exit of the same stock is wrong", () => {
  const s = series([["2026-01-05", 100], ["2026-02-05", 110]]);
  assert.equal(C.check({ d: "2026-01-05", s: "A", a: "TOP UP" }, 1, s, nifty, "2026-02-10").ok, true);
  assert.equal(C.check({ d: "2026-01-05", s: "A", a: "EXIT" }, 1, s, nifty, "2026-02-10").ok, false);
});
t("nothing is checked early, and stale history is not used", () => {
  const s = series([["2026-01-05", 100], ["2026-02-05", 110]]), row = { d: "2026-01-05", s: "A", a: "TOP UP" };
  assert.equal(C.check(row, 3, s, nifty, "2026-03-01").state, "due");
  assert.equal(C.check(row, 3, s, nifty, "2026-05-01").state, "nodata");
});
t("gold and hold are not graded", () => {
  const s = series([["2026-01-05", 100], ["2026-02-05", 110]]);
  const S = C.score([{ d: "2026-01-05", s: "GOLDBEES", a: "TOP UP" }, { d: "2026-01-05", s: "A", a: "HOLD" }], () => s, nifty, "2026-02-10", [1]);
  assert.equal(S[1].by["TOP UP"].graded, 0); assert.equal(S[1].by.HOLD.graded, 0);
});
console.log(n + " call scorecard tests passed");

import { readFileSync } from "node:fs";
import vm from "node:vm";
t("results carry a range and a verdict only when the range allows one", () => {
  assert.equal(C.verdict(2, 3), "2 of 3 right");
  assert.match(C.verdict(4, 6), /cannot tell/);
  assert.match(C.verdict(18, 20), /better than/);
  assert.match(C.verdict(1, 20), /worse than/);
});
t("earlier journal calls are imported once, only from before the record began", () => {
  const rows = C.record([], [call("A", "HOLD")], "2026-03-01");
  const j = [{ d: "2026-01-05", s: "A", act: "REDUCE", price: 90 }, { d: "2026-04-01", s: "A", act: "EXIT", price: 80 }];
  const out = C.importJournal(rows, j, "2026-05-01");
  assert.deepEqual(out.map((r) => r.a), ["TRIM", "HOLD"]);
  assert.equal(C.importJournal(out, j, "2026-05-01"), out);
});
t("a running call is measured to the latest close", () => {
  const s = series([["2026-01-05", 100], ["2026-02-05", 110]]);
  const [r] = C.soFar([{ d: "2026-01-05", s: "A", a: "HOLD" }], () => s, nifty, "2026-02-10");
  assert.equal(Math.round(r.excess), 8);
});
t("the replay never sees bars after the sample day", () => {
  const day = 86400, bars = { t: [], o: [], h: [], l: [], c: [], v: [] };
  for (let i = 0; i < 500; i++) { bars.t.push(1.6e9 + i * day); for (const k of ["o", "h", "l", "c"]) bars[k].push(100 + i); bars.v.push(1); }
  const seen = [], out = C.replay(bars, { t: bars.t, c: bars.c.map(() => 100) }, (b) => { seen.push(b.t.at(-1)); return { ctx: { dirs: { W: 1 } } }; });
  assert.ok(out.length && seen.every((x) => x <= bars.t[500 - 64]));
});
t("sync joins two copies of the record and keeps the newer call for a day", () => {
  const ls = {}, ctx = { window: {}, localStorage: ls, Storage: function () {}, document: {} };
  ctx.Storage.prototype.setItem = () => {}; ls.getItem = () => null;
  vm.runInNewContext(readFileSync(new URL("../public/sync.js", import.meta.url), "utf8"), ctx);
  const row = (d, s, a) => ({ d, s, a });
  const out = JSON.parse(ctx.window.DLSync.mergeRec(JSON.stringify([row("2026-01-01", "A", "HOLD"), row("2026-01-02", "A", "EXIT")]),
    JSON.stringify([row("2026-01-02", "A", "TRIM"), row("2026-01-03", "B", "HOLD")])));
  assert.deepEqual(out.map((r) => r.s + r.a), ["AHOLD", "ATRIM", "BHOLD"]);
});
console.log(n + " call scorecard tests passed (with sync and replay)");
