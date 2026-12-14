// Fetches 10 years of daily prices for the universe and the Nifty, runs the history-check study, writes public/gate-study.json.
// Run by hand or from the "Gate study" workflow. Needs internet access to Yahoo Finance.
import { readFile, writeFile } from "node:fs/promises";
import { studySeries, runStudy } from "./gate_study.mjs";

const fetchYahoo = async (sym) => {
  const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=10y&interval=1d`,
    { headers: { "user-agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(20000) });
  const x = (await res.json()).chart.result[0], q = x.indicators.quote[0];
  const keep = x.timestamp.map((_, i) => i).filter((i) => q.close[i] > 0), pick = (a) => keep.map((i) => a[i]);
  return { t: pick(x.timestamp), o: pick(q.open), h: pick(q.high), l: pick(q.low), c: pick(q.close), v: pick(q.volume).map((x) => x || 0) };
};

// Universe: the listed universe.csv plus a spread of the full NSE list, as scripts/backtest.mjs does.
let syms = (await readFile("universe.csv", "utf8")).trim().split("\n").slice(1).map((l) => l.split(",")[0]);
try {
  const a = JSON.parse(await readFile("public/all.json", "utf8")).filter((x) => !x[0].endsWith(".BO") && x[2] > 20);
  syms = [...new Set([...syms, ...a.filter((_, i) => i % Math.ceil(a.length / 150) === 0).map((x) => x[0])])];
} catch {}

const bench = await fetchYahoo("^NSEI");
const series = [];
for (const s of syms) {
  try { series.push(studySeries(s, await fetchYahoo(s + ".NS"), bench)); } catch {}
}
if (!series.length) throw new Error("no price data");

const out = { at: new Date().toISOString().slice(0, 10), ...runStudy(series) };
await writeFile("public/gate-study.json", JSON.stringify(out, null, 1));
console.log(out.verdict, `(${out.stocks} stocks, ${out.samples} samples)`);
