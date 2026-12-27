import assert from "node:assert";
import { step, day } from "../scripts/autopilot.mjs";
const c = Array.from({ length: 700 }, (_, i) => 100 + i * 0.2 + 15 * Math.sin(i / 7));
const full = { t: c.map((_, i) => 1.6e9 + i * 86400), o: c, h: c.map((x) => x + 1), l: c.map((x) => x - 1), c, v: c.map(() => 1e7) };
const cut = (n) => new Map([["A", Object.fromEntries(Object.entries(full).map(([k, a]) => [k, a.slice(0, n)]))]]);
const meta = new Map([["A", { mcap: 1e12 }]]);
let s = null;
for (let n = 520; n <= 700; n++) {
  s = step(s, cut(n), meta, day(full.t[n - 1]), true);
  assert(s.cash >= 0 && s.pos.length <= 1);
}
assert(s.closed.every((t) => t.entryDate > s.since && t.exitDate >= t.entryDate));
assert(Math.abs(s.cash + s.pos.reduce((a, p) => a + p.qty * p.last, 0) - s.equity) < 1);
console.log("autopilot ok, closed trades:", s.closed.length);
let t = null;
for (let n = 520; n <= 700; n++) t = step(t, cut(n), meta, day(full.t[n - 1]), true, { targetR: 2, trailAtr: 2, requireLaterProfit: false, minTrades: 1 });
assert(t.cash >= 0 && t.events.length <= 100 && t.config.targetR === 2);
console.log("autopilot options ok, closed trades:", t.closed.length, "alerts:", t.events.length);
assert(t.closed.every((x) => x.research?.why && x.research.date < x.exitDate));
console.log("autopilot research ok");
assert(t.closed.every((x) => x.research.marks.every((m) => m[4] <= x.research.date && x.research.chart[m[1]] != null)));
console.log("autopilot history marks ok");
assert(Object.keys(t.evidence).length === 7 && t.closed.every((x) => x.review && x.review.days <= 10));
console.log("autopilot evidence ok");
for (const p of [...t.pos, ...t.orders, ...t.top]) delete p.research;
t = step(t, cut(700), meta, t.date, true);
assert(t.top.length && t.top.every((x) => x.research?.why && x.research.ctx));
console.log("autopilot top 20 research ok");
let q = null;
for (let n = 520; n <= 700; n++) q = step(q, cut(n), meta, day(full.t[n - 1]), true, { rules: ["quick_dip"], requireLaterProfit: false, minTrades: 1 });
assert([...q.pos, ...q.orders, ...q.closed].every((p) => !p.rule || p.rule === "quick_dip"));
console.log("autopilot quick dip ok, closed:", q.closed.length);
for (const [nf, want] of [[1, true], [-1, false]]) {
  let m = null;
  for (let n = 520; n <= 700; n++) {
    const nifty = full.t.slice(0, n).map((t, i) => [t, 1000 + nf * i]);
    m = step(m, cut(n), meta, day(full.t[n - 1]), true, { rules: ["quick_dip"] }, { nifty });
    if (!want) assert(!m.orders.length && !m.pos.length);
  }
  assert(m.niftyUp === want);
}
console.log("autopilot quick dip mode and Nifty filter ok");
let lim = null;
for (let n = 520; n <= 700; n++) lim = step(lim, cut(n), meta, day(full.t[n - 1]), true, { requireLaterProfit: false, minTrades: 1, maxPerSector: 1, maxOpenRiskPct: 2, pauseDrawdownPct: 50 });
assert(lim.pos.length + lim.orders.length <= 2 && lim.paused === false);
console.log("autopilot portfolio limits ok");
{ // server watch: sends once, then stays quiet
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../worker.js", import.meta.url), "utf8");
  const code = src.slice(src.indexOf("async function runAutopilotWatch"), src.indexOf("async function runSharpMoves"));
  const store = new Map(), sent = [];
  const watch = new Function("kvOf", "isOpen", "assetJson", "livePrices", "istDate", "tgSend", code + "return runAutopilotWatch;")(
    () => ({ get: async (k) => store.get(k), put: async (k, v) => store.set(k, v) }), () => true,
    async () => ({ pos: [{ sym: "AAA", stop: 100 }] }), async () => new Map([["AAA", 99]]), () => "d", async (e, t) => { sent.push(t); return { ok: true }; });
  await watch({}); await watch({});
  assert(sent.length === 1 && sent[0].includes("stop crossed"));
  console.log("autopilot server watch ok");
}
