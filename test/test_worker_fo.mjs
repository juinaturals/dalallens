// Runs the real Worker for /api/fo/*, with an in-memory KV and no network.
let fails = 0;
const check = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
globalThis.caches = { default: { match: async () => null, put: async () => {} } };
globalThis.fetch = async () => { throw new Error("offline in tests"); };
let worker;
try { worker = (await import("../worker.js")).default; } catch (e) { console.log("FAIL could not load worker.js: " + e.message); process.exit(1); }

const store = new Map(), puts = [];
const kv = {
  get: async (k, t) => (store.has(k) ? (t === "json" ? JSON.parse(store.get(k)) : store.get(k)) : null),
  put: async (k, v) => { puts.push(k); store.set(k, String(v)); },
  list: async ({ prefix }) => ({ keys: [...store.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }),
};
let ipn = 1;
const call = (method, path, body, env, pass) => worker.fetch(new Request("https://dalallens.example" + path, { method, headers: { "content-type": "application/json", "cf-connecting-ip": "10.1.0." + (ipn++ % 250), ...(pass ? { "x-passcode": pass } : {}) }, body: body ? JSON.stringify(body) : undefined }), env);
const ENV = { ALERTS: kv, ADMIN_PASSCODE: "secret-pass" };

// Dates in the future so the test does not depend on today's date
const E1 = "30-Dec-2099", E2 = "06-Jan-2100";
const row = (k, exp, ceOI, peOI) => ({ strikePrice: k, expiryDate: exp, CE: { openInterest: ceOI, changeinOpenInterest: 5, totalTradedVolume: 10, impliedVolatility: 11, lastPrice: 50, change: 1, underlyingValue: 24010 }, PE: { openInterest: peOI, changeinOpenInterest: -5, totalTradedVolume: 20, impliedVolatility: 12, lastPrice: 45, change: -1, underlyingValue: 24010 } });
const raw1 = { records: { timestamp: "23-Dec-2026 15:29:58", underlyingValue: 24010, data: [row(23900, E1, 100, 600), row(24000, E1, 300, 300), row(24100, E1, 500, 100)] } };
const raw2 = { records: { timestamp: "23-Dec-2026 15:29:58", underlyingValue: 24010, data: [row(24000, E2, 10, 10)] } };

// Owner only
let r = await call("POST", "/api/fo/push", { items: [{ symbol: "NIFTY", raw: raw1 }] }, ENV);
check(r.status === 401, "push without the passcode is refused");
r = await call("POST", "/api/fo/push", { items: [{ symbol: "NIFTY", raw: raw1 }] }, ENV, "wrong");
check(r.status === 401, "push with a wrong passcode is refused");
r = await call("POST", "/api/fo/push", { items: [{ symbol: "NIFTY", raw: raw1 }] }, { ALERTS: kv }, "x");
check(r.status === 501, "push says what to set up when ADMIN_PASSCODE is missing");
r = await call("POST", "/api/fo/push", { items: [{ symbol: "NIFTY", raw: raw1 }] }, { ADMIN_PASSCODE: "p" }, "p");
check(r.status === 503, "push says so when the KV binding is missing");
r = await call("GET", "/api/fo/push", null, ENV, "secret-pass");
check(r.status === 405, "push only accepts POST");

// Nothing yet
r = await call("GET", "/api/fo/chain?symbol=NIFTY", null, ENV);
let j = await r.json();
check(r.status === 404 && /No option chain/.test(j.error) && j.hint, "before any push, the chain endpoint says why and what to do");

// Push two answers for one symbol (two expiries) plus a bad one
r = await call("POST", "/api/fo/push", { items: [{ symbol: "nifty", raw: raw1 }, { symbol: "NIFTY", raw: raw2 }, { symbol: "bad sym", raw: raw1 }, { symbol: "BANKNIFTY", raw: { records: { data: [] } } }] }, ENV, "secret-pass");
j = await r.json();
check(r.status === 200 && j.ok && j.saved.join() === "NIFTY" && j.rejected.length === 2, "valid answers are saved, bad ones are reported");
check(puts.length === 1, "one push is one storage write (keeps KV writes low)");

r = await call("GET", "/api/fo/chain?symbol=NIFTY&width=5", null, ENV);
j = await r.json();
check(r.status === 200 && j.symbol === "NIFTY" && j.spot === 24010 && j.expiries.join() === E1 + "," + E2, "chain returns the pushed symbol with both expiries");
check(j.expiry === E1 && j.rows.length === 3 && j.summary.pcr === 1.11 && j.summary.atm === 24000, "chain returns rows and a summary for the nearest expiry");
check(typeof j.ageSec === "number" && j.ageSec < 30, "chain says how old the data is");
j = await (await call("GET", "/api/fo/chain?symbol=NIFTY&expiry=" + E2, null, ENV)).json();
check(j.expiry === E2 && j.rows.length === 1, "another expiry can be chosen");
check((await call("GET", "/api/fo/chain?symbol=%3Cb%3E", null, ENV)).status === 400, "a bad symbol is refused");
check((await call("GET", "/api/fo/chain?symbol=RELIANCE", null, ENV)).status === 404, "a symbol with no data is a 404");

j = await (await call("GET", "/api/fo/symbols", null, ENV)).json();
check(j.symbols.length === 1 && j.symbols[0].symbol === "NIFTY" && j.symbols[0].spot === 24010, "symbols lists what has data");

// A second push for another symbol keeps the first
await call("POST", "/api/fo/push", { items: [{ symbol: "RELIANCE", raw: raw1 }] }, ENV, "secret-pass");
j = await (await call("GET", "/api/fo/symbols", null, ENV)).json();
check(j.symbols.map((x) => x.symbol).join() === "NIFTY,RELIANCE", "a later push for another symbol does not erase the first");

// Probe and the phone script
j = await (await call("GET", "/api/fo/probe", null, ENV)).json();
check(Array.isArray(j.results) && j.results.length === 2 && j.results.every((x) => x.ok === false), "probe reports failure (not a crash) when NSE cannot be reached");
r = await call("GET", "/api/fo/pusher.py", null, { ...ENV, ASSETS: { fetch: async () => new Response("print('hi')") } });
check(r.status === 200 && (await r.text()) === "print('hi')", "the phone script is served as text");
check((await call("GET", "/api/fo/pusher.py", null, { ...ENV, ASSETS: { fetch: async () => new Response("no", { status: 404 }) } })).status === 404, "a missing script is a clear 404");

console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
