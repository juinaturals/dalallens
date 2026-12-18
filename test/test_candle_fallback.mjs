import assert from "node:assert";
import worker from "../worker.js";
globalThis.caches = { default: { match: async () => undefined, put: async () => {} } };
let yahooOk = true;
const csv = ["SYMBOL, SERIES, OPEN_PRICE, HIGH_PRICE, LOW_PRICE, CLOSE_PRICE, TTL_TRD_QNTY", ...Array.from({ length: 600 }, (_, i) => `S${i}, EQ, 10, 12, 9, 11, 500`), "TCS, EQ, 100, 110, 95, 105, 7000"].join("\n");
globalThis.fetch = async (u) => {
  u = String(u);
  if (u.includes("nsearchives")) return new Response(csv);
  if (!yahooOk) return new Response("", { status: 500 });
  return Response.json({ chart: { result: [{ timestamp: [1700000000, 1700086400], indicators: { quote: [{ open: [1, 2], high: [2, 3], low: [1, 2], close: [2, 3], volume: [5, 6] }] } }] } });
};
const get = async () => (await worker.fetch(new Request("https://x/api/candles?s=TCS&i=1d&recent=1"), {}, { waitUntil() {} })).json();
let j = await get();
assert.equal(j.bars.length, 3); assert.equal(j.bars.at(-1).close, 105); assert.equal(j.bars.at(-1).volume, 7000);
yahooOk = false; j = await worker.fetch(new Request("https://x/api/candles?s=TCS&i=1d"), {}, { waitUntil() {} }).then((r) => r.json());
assert.equal(j.bars.length, 1); assert.equal(j.src, "nse-eod");
console.log("PASS candles: NSE end-of-day bar appended; used alone if Yahoo is down");
