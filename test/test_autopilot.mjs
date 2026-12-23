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
