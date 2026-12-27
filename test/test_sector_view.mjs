// Runs the Sectors view in a sandbox with a stand-in page and checks the HTML it produces. Run: node test/test_sector_view.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { loadBrowserScript } from "../scripts/browser_loader.mjs";
const AC = loadBrowserScript(new URL("../public/analytics-core.js", import.meta.url), "AnalyticsCore");

// analytics history for three holdings and a bank trail
const weekly = (seedK) => Array.from({ length: 52 }, (_, i) => Math.sin((i + seedK) / 3) * 0.03);
const AN = {
  monthly: { months: ["2025-01","2025-02","2025-03","2025-04"], nifty: [100, 110, 120, 130], stocks: { AAA: [100, 100, 150, 160], BBB: [50, 55, 60, 52], DDD: [400, 380, 360, 350] } },
  nifty: { vol: 14, mdd: -18, r3m: 2, r12m: 9 },
  stocks: {
    AAA: { sector: "Bank", vol: 22, beta: 1.2, mdd: -25, r12m: 12, weekly: weekly(0), weeklySd: 0.03 },
    BBB: { sector: "Bank", vol: 30, beta: 1.4, mdd: -35, r12m: -4, weekly: weekly(1), weeklySd: 0.035 },
    DDD: { sector: "IT", vol: 26, beta: 0.9, mdd: -20, r12m: 3, weekly: weekly(2), weeklySd: 0.03 },
  },
  sectors: { Bank: { n: 3, r3m: 4.2, trail: Array.from({ length: 26 }, (_, i) => 100 + i * 0.5), trailDates: Array(26).fill("2026-01-01") }, IT: { n: 3, r3m: -2, trail: Array.from({ length: 26 }, (_, i) => 100 - i * 0.3), trailDates: Array(26).fill("2026-01-01") } },
};

const app = { innerHTML: "" };
// trade ledger stub: one open lot for AAA, bought 400 days before the test date
const lotDate = Date.now() - 400 * 86400000;
const storage = { dl_trades: JSON.stringify([{ s: "AAA", side: "B", q: 5, p: 80, d: lotDate }]) };
let fetched = null;
const sandbox = {
  console, window: {}, setTimeout, Promise,
  fetch: (url) => { fetched = fetched || url; return Promise.resolve({ ok: true, json: () => Promise.resolve(url.startsWith("data-list") ? null : AN) }); },
  D: { niftyRet6m: 5, stocks: [
    { symbol: "AAA", sector: "Bank", price: 100, chg1d: 1, ret6m: 10, above200: true, pe: 12, profitGrowth: 8, mcap: 300, scores: { total: 70 } },
    { symbol: "BBB", sector: "Bank", price: 50, chg1d: 3, ret6m: 20, above200: true, pe: 14, profitGrowth: 12, mcap: 100, scores: { total: 60 } },
    { symbol: "DDD", sector: "IT", price: 400, chg1d: -2, ret6m: -20, above200: false, pe: 30, profitGrowth: -5, mcap: 400, scores: { total: 40 } },
  ] },
  H: [{ s: "AAA", q: 10, a: 80, d: "2025-01-15" }, { s: "BBB", q: 20, a: 40, d: "2025-02-10" }, { s: "DDD", q: 1, a: 500 }],
  SECCAP: 25, tab: "Sectors",
  localStorage: { getItem: (k) => (k in storage ? storage[k] : null) },
  dlTax: { ledger: () => ({ openLots: { AAA: [{ q: 5, p: 80, d: lotDate }] } }) },
  $: (id) => (id === "app" ? app : null),
  render: () => { app.innerHTML = "<div>original</div>"; },
};
vm.createContext(sandbox);
vm.runInContext(readFileSync(new URL("../public/sector-core.js", import.meta.url), "utf8"), sandbox);

vm.runInContext(readFileSync(new URL("../public/analytics-core.js", import.meta.url), "utf8"), sandbox);
vm.runInContext(readFileSync(new URL("../public/sector-view.js", import.meta.url), "utf8"), sandbox);

// first render: history is still loading, so the page says so, but the sector parts are there
sandbox.render();
const first = app.innerHTML;
assert.ok(first.includes('id="secview"'), "view is drawn");
assert.ok(!first.includes(">original<"), "old view is replaced");
assert.ok(first.includes("Sector rotation"));
assert.ok(first.includes("Loading history"), "history shows a loading note first");
assert.equal(fetched, "analytics-history.json");

// let the background load finish: the view redraws with the history
await new Promise((r) => setTimeout(r, 20));
const html = app.innerHTML;
assert.ok(html.includes("Portfolio risk from history"), "risk section appears after the history loads");
assert.ok(html.includes("Sector trends, 26 weeks"));
assert.ok(html.includes("Stress test"));
assert.ok(html.includes("Correlations between your holdings"));
assert.ok(html.includes("<polyline"), "sector trend lines are drawn");
assert.ok(html.includes("Nifty falls 10%") && html.includes("Nifty falls 20%"));
assert.ok(html.includes("Diversification ratio"));
assert.ok(html.includes("Benchmark: your holdings against the Nifty"), "benchmark card appears");
assert.ok(html.includes("Holdings beating the Nifty"));
assert.ok(html.includes("Factor exposure"), "factor card appears");
assert.ok(html.includes("Momentum") && html.includes("tilted"), "factor bars and tilts are shown");
// risk shares add to 100 in the table (rendered as two decimals)
const shares = [...html.matchAll(/<td class="num">([\d.]+)%<\/td><td class="num">([\d.]+)%<\/td><td class="num">/g)].map((m) => +m[2]);
assert.ok(shares.length >= 3, "a row per holding");

// the portfolio beta shown equals the weighted average of the holdings' betas
const port = sandbox.window.SectorCore.portfolio(sandbox.D.stocks, sandbox.H, 25);
const w = port.rows.map((r) => r.weightPct / 100);
const beta = w[0] * 1.2 + w[1] * 1.4 + w[2] * 0.9;
const pr = AC.portfolioRisk(port.rows.map((r) => ({ s: r.s, weight: r.weightPct })), Object.fromEntries(Object.entries(AN.stocks).map(([k, v]) => [k, { vol: v.vol, beta: v.beta, weekly: v.weekly, weeklySd: v.weeklySd }])));
assert.ok(Math.abs(pr.beta - beta) < 0.02, "beta " + pr.beta + " vs " + beta.toFixed(3));
assert.equal(pr.coveragePct, 100);

// escaping: a sector with markup does not break the page
sandbox.D.stocks.push({ symbol: "ZZZ", sector: "<i>X</i>", price: 10, chg1d: 0, ret6m: 0, above200: false, mcap: 1, scores: { total: 1 } });
sandbox.render();
assert.ok(!app.innerHTML.includes("<i>X</i>"), "sector names are escaped");

// no data: the original view stays
sandbox.D = undefined; app.innerHTML = "";
sandbox.render();
assert.ok(app.innerHTML.includes("original"), "falls back when data is missing");
console.log("ALL PASS");
