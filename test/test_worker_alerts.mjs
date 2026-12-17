// Runs the real Worker request handler for /api/alerts and the scheduled check, with an in-memory KV and no network.
let fails = 0;
const check = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };

// Record outbound calls instead of making them. Yahoo-shaped replies for chart requests, errors for everything else.
const seen = [];
globalThis.caches = { default: { match: async () => null, put: async () => {} } };
globalThis.fetch = async (u) => {
  seen.push(String(u));
  if (String(u).includes("finance/chart")) {
    return new Response(JSON.stringify({ chart: { result: [{ timestamp: [1600000000, 1600086400], meta: { regularMarketPrice: 123.4 }, indicators: { quote: [{ open: [1, 2], high: [2, 3], low: [0.5, 1], close: [1.5, 2.5], volume: [10, 20] }] } }] } }), { status: 200, headers: { "content-type": "application/json" } });
  }
  throw new Error("offline in tests");
};

let worker;
try { worker = (await import("../worker.js")).default; }
catch (e) { console.log("FAIL could not load worker.js: " + e.message); process.exit(1); }

const store = new Map();
const kv = {
  get: async (k, t) => (store.has(k) ? (t === "json" ? JSON.parse(store.get(k)) : store.get(k)) : null),
  put: async (k, v) => { store.set(k, String(v)); },
  list: async ({ prefix }) => ({ keys: [...store.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }),
};
const CLIENT = "abcdefghijklmnop1234";
const api = (method, path, body, env = { ALERTS: kv }) =>
  worker.fetch(new Request("https://dalallens.example" + path, { method, headers: { "content-type": "application/json", "cf-connecting-ip": "10.0.0." + Math.floor(Math.random() * 250) }, body: body ? JSON.stringify(body) : undefined }), env);

// Without the storage binding the site says so plainly
const off = await api("GET", "/api/alerts?client=" + CLIENT, null, {});
check(off.status === 503, "without the ALERTS binding the endpoint says alerts are not switched on");

// Save an alert
let r = await api("POST", "/api/alerts", { client: CLIENT, sym: "tcs", op: "above", value: 4000 });
let j = await r.json();
check(r.status === 200 && j.ok && j.alert.sym === "TCS" && j.alert.id, "a valid alert is saved with an id");

// Refuse bad input
check((await api("POST", "/api/alerts", { client: "short", sym: "TCS", op: "above", value: 5 })).status === 400, "a bad client id is refused");
check((await api("POST", "/api/alerts", { client: CLIENT, sym: "TCS", op: "sideways", value: 5 })).status === 400, "a bad direction is refused");
check((await api("POST", "/api/alerts", { client: CLIENT, sym: "<b>", op: "above", value: 5 })).status === 400, "a bad symbol is refused");

// List and delete
r = await api("GET", "/api/alerts?client=" + CLIENT);
j = await r.json();
check(r.status === 200 && j.alerts.length === 1, "the saved alert is listed for its client");
check((await api("GET", "/api/alerts?client=nobodynobodynobody1")).status === 200, "another client gets their own (empty) list");
const id = j.alerts[0].id;
r = await api("DELETE", "/api/alerts?client=" + CLIENT + "&id=" + id);
check(r.status === 200 && (await api("GET", "/api/alerts?client=" + CLIENT).then((x) => x.json())).alerts.length === 0, "an alert can be deleted");

// The 50-alert limit
for (let i = 0; i < 50; i++) await api("POST", "/api/alerts", { client: CLIENT, sym: "TCS", op: "above", value: 100 + i });
const over = await api("POST", "/api/alerts", { client: CLIENT, sym: "TCS", op: "above", value: 999 });
check(over.status === 400, "a browser cannot keep more than 50 alerts");

// Scheduled check runs without the network: alerts stay as they are
await worker.scheduled({}, { ALERTS: kv }, {});
const after = (await api("GET", "/api/alerts?client=" + CLIENT).then((x) => x.json())).alerts;
check(after.length === 50 && after.every((a) => !a.fired), "the scheduled check leaves alerts unchanged when prices cannot be read");
await worker.scheduled({}, {}, {});
check(true, "the scheduled check does nothing when no binding is set");

// Candles: Nifty maps to the index symbol, and recent=1 asks for one year of daily bars
const c1 = await worker.fetch(new Request("https://dalallens.example/api/candles?s=NIFTY&i=1d&recent=1", { headers: { "cf-connecting-ip": "10.9.9.9" } }), {});
const c1j = await c1.json();
check(c1.status === 200 && c1j.bars && c1j.bars.length === 2, "candles for NIFTY return bars");
check(seen.some((u) => u.includes("%5ENSEI") && u.includes("range=1y")), "NIFTY is requested as ^NSEI with a one-year range when recent=1");
const c2 = await worker.fetch(new Request("https://dalallens.example/api/candles?s=TCS&i=1d", { headers: { "cf-connecting-ip": "10.9.9.8" } }), {});
check(c2.status === 200 && seen.some((u) => u.includes("TCS.NS") && u.includes("range=10y")), "a stock without recent=1 still gets ten years and the .NS suffix");

console.log(fails ? `\n${fails} FAILED` : "\nAll Worker alert checks passed.");
process.exit(fails ? 1 : 0);
