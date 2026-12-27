// Offline tests for sector rotation, stock suggestions and holding periods. Run: node test/test_rotation_core.mjs
import assert from "node:assert/strict";
import { loadBrowserScript } from "../scripts/browser_loader.mjs";
const A = loadBrowserScript(new URL("../public/analytics-core.js", import.meta.url), "AnalyticsCore");

// quadrants: ahead and growing is Leading; ahead and slowing is Weakening; behind and rising is Improving; behind and falling is Lagging
assert.equal(A.quadrantOf(2, 1), "Leading");
assert.equal(A.quadrantOf(2, -1), "Weakening");
assert.equal(A.quadrantOf(-2, 1), "Improving");
assert.equal(A.quadrantOf(-2, -1), "Lagging");

// rotation points from trails: last value and the change over the last four weeks
const flat = (v) => Array.from({ length: 26 }, () => v);
const rising = Array.from({ length: 26 }, (_, i) => 100 + i * 0.5);              // ahead and rising at the end
const turning = Array.from({ length: 26 }, (_, i) => (i < 20 ? 100 + i * 0.5 : 109.5 - (i - 19) * 0.8));   // ahead, but slowing at the end
const improving = Array.from({ length: 26 }, (_, i) => 90 + i * 0.3);             // behind, but turning up
const pts = A.rrgPoints({ Tech: { trail: rising, n: 10 }, Metals: { trail: turning, n: 6 }, Short: { trail: [100, 101], n: 2 } });
const tech = pts.find((p) => p.sector === "Tech");
assert.equal(tech.quadrant, "Leading");
assert.ok(Math.abs(tech.x - 12.5) < 0.01, "x is the gap against the Nifty: " + tech.x);
assert.ok(Math.abs(tech.y - 2) < 0.01, "y is the four-week change: " + tech.y);
assert.equal(pts.find((p) => p.sector === "Metals").quadrant, "Weakening");
assert.equal(A.rrgPoints({ Energy: { trail: improving, n: 5 } })[0].quadrant, "Improving");
assert.equal(pts.some((p) => p.sector === "Short"), false, "too short a trail is left out");

// suggestions: a universe with clear winners and losers, plus exclusions
const stocks = [];
const st = {};
const fund = [];
const add = (sym, sector, r6m, r3m, vol, pe, above, score) => {
  st[sym] = { sector, r6m, r3m, vol, r12m: 0, beta: 1, mdd: -10 };
  fund.push({ symbol: sym, sector, pe, above200: above, scores: { total: score } });
};
add("WIN1", "Tech", 40, 15, 20, 20, true, 80);
add("WIN2", "Tech", 30, 10, 22, 25, true, 75);
add("MID1", "Tech", 10, 2, 30, 30, false, 50);
add("MID2", "Tech", 8, 1, 35, 28, false, 45);
add("MID3", "Tech", 5, -1, 40, 35, false, 40);
add("BAD1", "Tech", -20, -8, 45, 60, false, 30);
add("LOSS", "Tech", 60, 20, 20, -5, true, 90);     // negative P/E: excluded
add("PRICEY", "Tech", 55, 18, 20, 120, true, 90);  // P/E above 80: excluded
add("LOW1", "Metals", -10, -5, 40, 12, false, 40);
for (let i = 0; i < 4; i++) add("LM" + i, "Metals", -12 - i, -6, 42, 14, false, 35);
for (let i = 0; i < 5; i++) add("EN" + i, "Energy", 10 + i, 3 + i, 25, 18, i > 1, 60 + i);
const AN = { nifty: { r3m: 0, r12m: 0 }, stocks: st, sectors: { Tech: { trail: rising, n: 9 }, Metals: { trail: turning, n: 6 }, Energy: { trail: improving, n: 5 } } };
const sugg = A.sectorSuggestions(AN, fund, { perSector: 3, minStocks: 5 });
assert.equal(sugg.length, 2, "Leading and Improving sectors are suggested; Weakening is not");
assert.equal(sugg[0].sector, "Tech", "Leading comes before Improving");
assert.equal(sugg[1].sector, "Energy");
assert.equal(sugg[1].quadrant, "Improving");
assert.equal(sugg.find((g) => g.sector === "Metals"), undefined);
const picks = sugg[0].picks.map((p) => p.sym);
assert.equal(picks[0], "WIN1", "the strongest stock ranks first");
assert.ok(picks.indexOf("WIN2") < picks.indexOf("MID1"));
assert.ok(!picks.includes("LOSS") && !picks.includes("PRICEY"), "negative and very high P/E are left out");
assert.ok(sugg[0].picks[0].reasons.some((r) => r.startsWith("6M +")), "reasons explain the pick");
assert.ok(sugg[0].picks[0].reasons.includes("above 200-day average"));
// a sector with too few stocks is not suggested
const small = A.sectorSuggestions({ ...AN, sectors: { Energy: { trail: improving, n: 5 } } }, fund, { minStocks: 9 });
assert.equal(small.length, 0, "a sector with too few stocks is not suggested");

// holding periods: over 365 days is long-term, the rest is short-term
const hp = A.holdingPeriods([
  { s: "OLD", sector: "Tech", value: 1000, cost: 800, pl: 200, d: "2025-01-01" },
  { s: "NEW", sector: "Tech", value: 500, cost: 600, pl: -100, d: "2026-06-01" },
  { s: "NODATE", sector: "Tech", value: 300, cost: 300, pl: 0 },
], "2026-12-27");
assert.equal(hp.items.length, 2, "holdings without a purchase date are not classified");
assert.equal(hp.items[0].term, "Long-term");
assert.equal(hp.items[1].term, "Short-term");
assert.equal(hp.byTerm.find((t) => t.term === "Long-term").value, 1000);
assert.equal(hp.byTerm.find((t) => t.term === "Short-term").pl, -100);
assert.equal(hp.bySector[0].longPl, 200);

console.log("ALL PASS");
