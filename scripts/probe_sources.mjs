// Connectivity probe: which market-data sites answer from the runner tonight. Writes public/inst/probe.json.
// No data is fetched or stored beyond HTTP status and timing. Run from the Actions tab (workflow "Source probe").
import { writeFileSync, mkdirSync } from "node:fs";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const SITES = [
  ["NSE website", "https://www.nseindia.com/"],
  ["NSE FII/DII API (the data endpoint that times out)", "https://www.nseindia.com/api/fiidiiTradeReact"],
  ["NSE archives (bhavcopy host)", "https://nsearchives.nseindia.com/"],
  ["BSE website", "https://www.bseindia.com/"],
  ["BSE API", "https://api.bseindia.com/"],
  ["NSDL FPI (FII flows source)", "https://www.fpi.nsdl.co.in/"],
  ["SEBI", "https://www.sebi.gov.in/"],
  ["Zerodha Kite API host", "https://api.kite.trade/"],
  ["Yahoo Finance", "https://query1.finance.yahoo.com/v8/finance/chart/RELIANCE.NS?range=5d&interval=1d"],
];
const results = [];
for (const [name, url] of SITES) {
  const t0 = Date.now();
  try {
    const r = await fetch(url, { headers: { "user-agent": UA, accept: "*/*" }, redirect: "manual", signal: AbortSignal.timeout(15000) });
    results.push({ name, url, status: r.status, ms: Date.now() - t0, ok: r.status < 500 && r.status !== 0 });
  } catch (e) {
    results.push({ name, url, status: 0, ms: Date.now() - t0, ok: false, error: String((e && e.message) || e).slice(0, 80) });
  }
  console.log(`${name}: ${results.at(-1).ok ? "answered" : "no answer"} (HTTP ${results.at(-1).status}, ${results.at(-1).ms} ms)`);
}
mkdirSync(new URL("../public/inst/", import.meta.url), { recursive: true });
writeFileSync(new URL("../public/inst/probe.json", import.meta.url), JSON.stringify({ at: new Date().toISOString(), results }, null, 1));
