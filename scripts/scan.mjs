// Daily/weekly/monthly reversal scan of every NSE stock -> public/reversals.json
import { readFile, writeFile } from "node:fs/promises";
import "../public/engine.js";
let list = [];
try { list = JSON.parse(await readFile("public/all.json", "utf8")).filter((x) => !x[0].endsWith(".BO")).map((x) => [x[0], x[1]]); } catch {}
if (!list.length) list = (await readFile("universe.csv", "utf8")).trim().split("\n").slice(1).map((l) => l.split(","));
const rows = []; let i = 0, ok = 0; const end = Date.now() + 18 * 6e4;
async function one([s, name]) {
  const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(s)}.NS?range=10y&interval=1d`, { headers: { "user-agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) return;
  const x = (await r.json()).chart.result[0], q = x.indicators.quote[0];
  const a = globalThis.Engine.analyse({ t: x.timestamp, o: q.open, h: q.high, l: q.low, c: q.close, v: q.volume });
  if (!a) return; ok++;
  for (const side of ["bull", "bear"]) { const v = a.rev[side]; if (v.grade) rows.push({ s, n: name, p: a.price, side, g: v.grade, sc: v.score, d: v.d, w: v.w, m: v.m, to: a.turnover }); }
}
await Promise.all(Array.from({ length: 6 }, async () => { while (i < list.length && Date.now() < end) await one(list[i++]).catch(() => {}); }));
if (!ok) throw new Error("scan got no data");
await writeFile("public/reversals.json", JSON.stringify({ at: new Date().toISOString(), scanned: ok, total: list.length, rows }));
console.log(ok, "scanned", rows.length, "setups");
