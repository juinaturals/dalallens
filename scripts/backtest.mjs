// How reversal grades behaved in the past -> public/backtest.json
import { readFile, writeFile } from "node:fs/promises";
import "../public/engine.js";
let syms = (await readFile("universe.csv", "utf8")).trim().split("\n").slice(1).map((l) => l.split(",")[0]);
try { const a = JSON.parse(await readFile("public/all.json", "utf8")).filter((x) => !x[0].endsWith(".BO") && x[2] > 20); syms = [...new Set([...syms, ...a.filter((_, i) => i % Math.ceil(a.length / 150) === 0).map((x) => x[0])])]; } catch {}
const S = {}; let done = 0;
const add = (k, up, r) => { const o = (S[k] ||= { n: 0, win: 0, sum: 0 }); o.n++; o.sum += r; if (up ? r > 0 : r < 0) o.win++; };
for (const s of syms) {
  try {
    const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(s)}.NS?range=10y&interval=1d`, { headers: { "user-agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(20000) });
    const x = (await res.json()).chart.result[0], q = x.indicators.quote[0];
    const keep = x.timestamp.map((_, i) => i).filter((i) => q.close[i] > 0), pick = (a) => keep.map((i) => a[i]);
    const b = { t: pick(x.timestamp), o: pick(q.open), h: pick(q.high), l: pick(q.low), c: pick(q.close), v: pick(q.volume) };
    for (let i = Math.max(500, b.c.length - 1100); i < b.c.length - 64; i += 21) {
      const cut = Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.slice(0, i + 1)]));
      const a = globalThis.Engine.analyse(cut, { now: b.t[i] + 43200 }); if (!a) continue;
      const r = (b.c[i + 64] / b.c[i + 1] - 1) * 100; // buy next close, hold about 3 months
      add("all", true, r);
      for (const side of ["bull", "bear"]) if (a.rev[side].grade) add(side + a.rev[side].grade, side === "bull", r);
    }
    done++;
  } catch {}
}
if (!done) throw new Error("no data");
await writeFile("public/backtest.json", JSON.stringify({ at: new Date().toISOString().slice(0, 10), stocks: done, S }));
console.log("backtested", done);
