import assert from "node:assert";
import { STRATEGIES, runStrategy, indicators } from "../scripts/strategy_core.mjs";
import { simulate, day } from "../public/lab-core.mjs";
const c = Array.from({ length: 700 }, (_, i) => 100 + i * 0.1 + 12 * Math.sin(i / 9));
const b = { t: c.map((_, i) => 1.6e9 + i * 86400), o: c, h: c.map((x) => x + 1), l: c.map((x) => x - 1), c };
const eng = { run: runStrategy, indicators };
for (const S of STRATEGIES.filter((s) => !s.benchmark)) {
  const r = simulate(b, S, eng);
  assert(Number.isFinite(r.profit));
  assert(r.trades.filter((t) => t.status !== "closed").length <= 1);
  const f = simulate(b, S, eng, { from: day(b.t[600]) });
  assert(f.trades.every((t) => t.entryI > 600), "forward test must not use earlier signals");
}
console.log("lab ok");
