// Offline checks for public/pro-tools.js (DLPro) and public/pattern-scan.js (DLScan).
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const sb = { console, Math, Date, JSON, Array, Number, String, Object, isFinite, Set, Map };
sb.window = sb; vm.createContext(sb);
for (const f of ["pro-tools.js", "pattern-scan.js"]) vm.runInContext(readFileSync(join(here, "../public", f), "utf8"), sb);
const P = sb.DLPro, S = sb.DLScan;
let fails = 0; const check = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const mk = (o, h, l, c, i, v = 1000) => ({ time: 1700000000 + i * 86400, open: o, high: h, low: l, close: c, volume: v });
// falling market then a hammer
const B = []; let px = 200; for (let i = 0; i < 60; i++) { const o = px, c = px - 1.5; B.push(mk(o, o + .3, c - .3, c, i)); px = c; }
B.push(mk(px, px + .6, px - 3, px + .5, 60));
const cp = S.candles(B, { last: 10 });
check(cp.some((x) => x.name === "Hammer" && x.dir === 1 && x.i === 60), "hammer found after a fall");
// bullish engulfing
const C = B.slice(0, 60); C.push(mk(px - .2, px + 2, px - .3, px + 1.8, 60)); // big green over red
check(S.candles(C, { last: 5 }).some((x) => x.name === "Bullish engulfing"), "bullish engulfing found");
const mk2 = S.markers(cp, B); check(mk2.length > 0 && mk2.every((m) => m.time && m.shape), "markers have time and shape");
check(mk2.every((m, i) => !i || mk2[i - 1].time <= m.time), "markers sorted by time");
// rising series: breakout + lean
const R = []; px = 100; for (let i = 0; i < 300; i++) { const o = px, c = px * 1.004; R.push(mk(o, c * 1.002, o * .998, c, i, 1000 + i)); px = c; }
const rep = S.report(R, null);
check(rep.signals.some((s) => /breakout/.test(s.name)), "breakout signal on a steady rise");
check(rep.score > 0 && /bullish/i.test(rep.label), "bullish lean on a steady rise: " + rep.label);
check(rep.signals.some((s) => /Above 50 and 200/.test(s.name)), "above both averages");
// support/resistance clustering
const Z = []; for (let i = 0; i < 120; i++) { const w = Math.sin(i / 4) * 5; const c = 100 + w; Z.push(mk(c, c + 1, c - 1, c, i)); }
const lv = S.levels(Z); check(lv.length >= 2 && lv.some((x) => x.kind === "support") && lv.some((x) => x.kind === "resistance"), "support and resistance from a range");
// DLPro
const n = 120, Q = []; px = 50; for (let i = 0; i < n; i++) { const c = 50 + i * .3 + Math.sin(i / 5) * 2; Q.push(mk(c - .5, c + 1, c - 1, c, i, 500 + (i % 7) * 100)); }
for (const [k, fs] of Object.entries(P.OVER)) for (const f of fs) { const a = f(Q); check(a.length === n && a.at(-1) != null && isFinite(a.at(-1)), "overlay " + k); }
for (const [k, f] of Object.entries(P.SUB)) { const a = f(Q); check(a.length === n && isFinite(a.at(-1)), "oscillator " + k + " = " + a.at(-1).toFixed(2)); }
const pr = P.profile(Q); check(pr.val <= pr.poc && pr.poc <= pr.vah, "value area contains POC");
const rk = P.renko(Q); check(rk.length > 3 && rk.every((b, i) => !i || b.time > rk[i - 1].time), "renko bricks, times increasing: " + rk.length);
check(rk.every((b) => b.high >= Math.max(b.open, b.close) && b.low <= Math.min(b.open, b.close)), "renko brick shape");
console.log(fails ? fails + " FAILED" : "all passed"); process.exit(fails ? 1 : 0);
