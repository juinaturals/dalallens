// Proof check engine tests. Synthetic prices only; no network.
import "../public/engine.js";
import "../public/proof-core.js";
const P = globalThis.ProofCore, E = globalThis.Engine;
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };

function make(seed, drift, n = 2500) {
  let s = seed; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const out = { t: [], o: [], h: [], l: [], c: [], v: [] }; let p = 100, t = Date.UTC(2016, 0, 4, 4) / 1000;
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
const cut = (S, k) => Object.fromEntries(Object.entries(S).map(([a, b]) => [a, b.slice(0, k)]));

// 1. Today's trend readings match the ones the portal's engine produces.
let same = 0, total = 0;
for (let seed = 1; seed <= 40; seed++) {
  const S = make(seed * 977, (seed % 5 - 2) * 0.0004), F = P.features(S).F.at(-1), a = E.analyse(S, { now: S.t.at(-1) + 90000 });
  total += 2; same += (F.W === a.ctx.dirs.W) + (F.M === a.ctx.dirs.M);
}
ok(same === total, `weekly and monthly trend match engine.js (${same}/${total})`);

// 2. No look-ahead: a past day's readings do not change when later prices are added.
const S = make(12345, 0.0004), full = P.features(S).F;
let diff = 0;
for (const k of [400, 900, 1500, 2100]) { const a = P.features(cut(S, k)).F.at(-1); if (JSON.stringify(a) !== JSON.stringify(full[k - 1])) diff++; }
ok(diff === 0, "past readings use only past prices");

const r = P.analyse(S, { t: S.t, c: make(5, 0.0003).c });
ok(r.ok && r.checks.length === 10, "ten chart checks");
ok(r.analogs.rows.every((x) => x.like.n <= x.any.n), "similar days are a subset in size");
ok(r.replay.trades.every((t) => t.from < t.to || t.open), "every replayed sale follows its buy");
ok(r.season.months.every((m) => m.n <= 10), "at most one sample a year for each month");
ok(!P.analyse(cut(S, 200)).ok, "short history is refused, not guessed");

// 3. The verdict rules.
const an = (win, median) => ({ rows: [{ h: 63, like: { n: 20, win, median }, any: { n: 500, win: 56, median: 3 } }] });
const ch = (p) => Array.from({ length: 10 }, (_, i) => ({ pass: i < p }));
ok(P.judge(an(65, 5), ch(8)).verdict === "pass", "good history and chart: passes");
ok(P.judge(an(40, 4), ch(9)).verdict === "block", "weak history blocks even with a good chart");
ok(P.judge(an(70, 6), ch(3)).verdict === "block", "weak chart blocks even with good history");
ok(P.judge({ rows: [{ h: 63, like: { n: 4, win: 100, median: 20 }, any: {} }] }, ch(8)).verdict === "caution", "too few cases is never a pass");

// 4. Steady rise and steady fall read as expected.
ok(P.analyse(make(3, 0.004)).verdict.verdict !== "block", "strong riser is not blocked");
ok(P.analyse(make(3, -0.004)).verdict.verdict === "block", "steady faller is blocked");

// 5. Price levels that flip a trend really do flip it.
const q = P.analyse(make(3, -0.004));
const { wDone } = P.features(make(3, -0.004));
ok(q.flips.weekUp == null || P.dirAt(wDone, q.flips.weekUp, "W") > 0, "weekly flip level turns the trend");

console.log(fails ? `${fails} FAILED` : "All proof checks passed.");
process.exit(fails ? 1 : 0);
