// NSE is used first; Yahoo only fills what NSE does not have.
import assert from "node:assert";
import worker from "../worker.js";
globalThis.caches = { default: { match: async () => undefined, put: async () => {} } };
globalThis.fetch = async (u, o) => {
  u = String(u);
  if (u.includes("nseindia.in")) {
    const b = JSON.parse(o.body), stocks = [{ symbol: "TCS", series: "EQ", lastTradedPrice: 100, preClosePrice: 98, perChange: 2.04 }];
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: b.id, result: { content: [{ text: JSON.stringify({ stocks }) }] } }), { headers: { "content-type": "application/json" } });
  }
  if (u.includes("/chart/")) return Response.json({ chart: { result: [{ meta: { regularMarketPrice: 50 }, timestamp: [1, 2], indicators: { quote: [{ close: [49, 50], open: [49, 50], high: [49, 50], low: [49, 50], volume: [1, 1] }] } }] } });
  return new Response("", { status: 404 });
};
const r = await worker.fetch(new Request("https://x/api/ltp?symbols=TCS,ABC"), {}, { waitUntil() {} });
const { quotes } = await r.json();
assert.equal(quotes.TCS?.src, "nse"); assert.equal(quotes.TCS.price, 100);
assert.equal(quotes.ABC?.src, "yahoo"); assert.equal(quotes.ABC.price, 50);
console.log("PASS price order: NSE first, Yahoo fallback");
