// Fetches 10 years of daily prices for the universe and the Nifty, runs the history-check study, writes public/gate-study.json.
// Run by hand or from the "Gate study" workflow. Needs internet access to Yahoo Finance.
import { readFile, writeFile } from "node:fs/promises";
import { studySeries, runStudy, seriesFromChart } from "./gate_study.mjs";

const fetchYahoo = async (sym) => {
  const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=10y&interval=1d&events=div,splits`,
    { headers: { "user-agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const x = (await res.json()).chart?.result?.[0];
  if (!x || !x.timestamp) throw new Error("no data");
  return seriesFromChart(x);   // adjusted prices, exactly as the app uses them
};

// Universe: the listed universe.csv plus a spread of the full NSE list, as scripts/backtest.mjs does.
let syms = (await readFile("universe.csv", "utf8")).trim().split("\n").slice(1).map((l) => l.split(",")[0]);
try {
  const a = JSON.parse(await readFile("public/all.json", "utf8")).filter((x) => !x[0].endsWith(".BO") && x[2] > 20);
  syms = [...new Set([...syms, ...a.filter((_, i) => i % Math.ceil(a.length / 150) === 0).map((x) => x[0])])];
} catch {}

const bench = await fetchYahoo("^NSEI");
const series = [], failed = [];
for (const s of syms) {
  try { series.push(studySeries(s, await fetchYahoo(s + ".NS"), bench)); }
  catch (e) { failed.push({ sym: s, why: String(e.message || e).slice(0, 80) }); }
}
if (!series.length) throw new Error("no price data");

const out = { at: new Date().toISOString().slice(0, 10), ...runStudy(series, { failed }) };
await writeFile("public/gate-study.json", JSON.stringify(out, null, 1));
console.log(out.verdict, `(${out.stocks} stocks, ${out.samples} samples, ${failed.length} fetch failures)`);
