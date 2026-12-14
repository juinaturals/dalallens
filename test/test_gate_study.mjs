// Gate study and results-season tests. Synthetic prices only; no network.
import "../public/engine.js";
import "../public/proof-core.js";
import { studySeries, summarise, runStudy } from "../scripts/gate_study.mjs";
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

// 1. Each verdict is one of the three labels, and every sample has a 3-month outcome.
const S = make(7, 0.0003), st = studySeries("TEST", S, make(9, 0.0002));
ok(!st.skipped && st.rows.length > 20, `study produces samples (${st.rows.length})`);
ok(st.rows.every((x) => ["pass", "caution", "block"].includes(x.v) && Number.isFinite(x.r)), "every sample has a verdict and a return");

// 2. Return matches a hand calculation: buy the close after the check day, sell 63 bars later.
const x0 = st.rows[0], i0 = S.t.findIndex((t) => iso(t) === x0.d);
const manual = (S.c[i0 + 64] / S.c[i0 + 1] - 1) * 100;
ok(Math.abs(manual - x0.r) < 1e-9, `outcome is buy next close, sell 63 bars later (${x0.r.toFixed(3)}%)`);

// 3. No look-ahead: the verdict on a day is the same whatever prices come after it.
const cut = 1000, full = studySeries("A", S, null).rows, part = studySeries("A", Object.fromEntries(Object.entries(S).map(([k, v]) => [k, Array.isArray(v) ? v.slice(0, cut) : v])), null).rows;
const pDates = new Set(part.map((x) => x.d));
const fromFull = full.filter((x) => pDates.has(x.d));
ok(part.length > 5 && fromFull.length === part.length && fromFull.every((x, i) => x.v === part[i].v && x.d === part[i].d), "verdicts do not change when later prices are removed");

// 4. Summary arithmetic on known rows.
const rows = [
  { v: "block", r: -10, ex: -5 }, { v: "block", r: -6, ex: -2 }, { v: "block", r: 2, ex: 0 },
  { v: "pass", r: 8, ex: 4 }, { v: "pass", r: 4, ex: 1 }, { v: "caution", r: 1, ex: 0 },
];
const sm = summarise(rows).verdicts;
ok(sm.block.n === 3 && Math.abs(sm.block.median + 6) < 1e-9 && Math.abs(sm.block.win - 100 / 3) < 1e-9, "block median and win rate");
ok(sm.all.n === 6 && sm.pass.n === 2, "counts by verdict");
ok(/Too few/.test(summarise(rows).verdict), "small blocked sample is not judged");

// 5. A large blocked sample that did worse is called out.
const big = [];
for (let i = 0; i < 40; i++) big.push({ v: "block", r: -4 + (i % 3) });
for (let i = 0; i < 40; i++) big.push({ v: "pass", r: 6 + (i % 4) });
ok(/did worse/.test(summarise(big).verdict), "blocked buys that did worse are reported as such");

// 6. Full run returns a period, halves and a note.
const res = runStudy([st]);
ok(res.period && res.period.from <= res.period.to && res.halves && res.note.length > 0, "run output has period, halves and caveat");

// 7. Results seasons: windows of 10 to 60 days after each quarter end, only finished ones, measured by hand.
const T = make(3, 0.0002, 1700), qs = ["2023-03-31", "2023-06-30", "2024-03-31", "2026-12-01"];
const R = P.resultsSeason(T, qs);
ok(R.n === 3, `finished windows only (${R.n} of 4 quarters)`);
const q = R.rows[0];
const idx = (d) => T.t.findIndex((t) => iso(t) >= d);
const a = T.t.findIndex((t) => iso(t) > addD("2023-03-31", 10)) - 1, b = T.t.findIndex((t) => iso(t) > addD("2023-03-31", 60)) - 1;
ok(q.q === "2023-03-31" && Math.abs(q.r - (T.c[b] / T.c[a] - 1) * 100) < 1e-9, "one season matches a hand calculation");
ok(R.up >= 0 && R.up <= 100 && R.worst <= R.median && R.median <= R.best, "summary ordering holds");
ok(P.resultsSeason(T, []).n === 0 && P.resultsSeason(T, ["bad"]).n === 0, "no quarters or bad dates gives nothing");
function addD(d, k) { return new Date(Date.parse(d + "T00:00:00Z") + k * 864e5).toISOString().slice(0, 10); }

console.log(fails ? `${fails} FAILED` : "All gate study checks passed.");
process.exit(fails ? 1 : 0);
