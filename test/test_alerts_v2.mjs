// Offline checks for Alerts v2: fewer writes, no lost alerts, Telegram errors, test tools, digest. No network.
import { sideOf, needsSave, prune, activeCount, alreadyPastNote, alertMessage, digestMessage, evaluateAlerts } from "../public/alerts-core.mjs";
let fails = 0;
const check = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };

// ---------- pure helpers ----------
check(sideOf(5, 10) === -1 && sideOf(10, 10) === 0 && sideOf(11, 10) === 1 && Number.isNaN(sideOf(null, 10)), "sideOf: below, equal, above, unknown");
const A = (o) => ({ id: "x", sym: "TCS", op: "above", value: 100, lastPrice: 90, fired: false, ...o });
check(needsSave([A()], [A({ lastPrice: 95 })]) === false, "a price change on the same side of the level needs no write");
check(needsSave([A()], [A({ lastPrice: 101 })]) === true, "crossing to the other side needs a write");
check(needsSave([A({ lastPrice: null })], [A({ lastPrice: 90 })]) === true, "first recorded price needs a write");
check(needsSave([A()], [A({ fired: true })]) === true && needsSave([A()], []) === true, "fired or removed alerts need a write");
const old = Date.now() - 8 * 864e5;
check(prune([A({ fired: true, firedAt: old }), A({ fired: true, firedAt: Date.now() }), A()]).length === 2, "prune drops fired alerts older than a week only");
check(activeCount([A(), A({ fired: true })]) === 1, "activeCount ignores fired alerts");
check(/already above 100/.test(alreadyPastNote(A(), 120)) && alreadyPastNote(A(), 90) === "", "note appears only when the price is already past the level");
const m = alertMessage(A({ sym: "TCS", value: 4000 }), 4100.5, "https://x.example/", false);
check(m.includes("TCS crossed above 4000") && m.includes("Now 4100.50") && m.includes("https://x.example/chart.html?s=TCS"), "message names the stock, level, price and chart link");
check(alertMessage(A(), 1, "", true).startsWith("🧪 TEST"), "test messages are clearly marked");
const dg = digestMessage([{ sym: "AAA", op: "above", value: 110, price: 100 }, { sym: "BBB", op: "below", value: 99, price: 100 }, { sym: "CCC", op: "above", value: 100, price: null }], [{ sym: "ZZZ", op: "above", value: 5 }], "2026-12-18", "");
check(dg.indexOf("BBB") < dg.indexOf("AAA") && dg.includes("Fired today: ZZZ") && dg.includes("1 without a price"), "digest lists the nearest alert first, what fired, and unpriced ones");
check(digestMessage([], [], "d", "") === "", "digest is empty when there is nothing to report");

// ---------- worker with fake KV, Yahoo, NSE and Telegram ----------
globalThis.caches = { default: { match: async () => null, put: async () => {} } };
const PX = { TCS: 3500, INFY: 1500, RELIANCE: 1246 };
let NSE_ON = false, TG_MODE = "ok", onPrice = null;
const tg = [], seen = { nseCalls: 0, yahoo: 0 };
globalThis.fetch = async (u, o = {}) => {
  u = String(u);
  if (u.includes("api.telegram.org")) {
    const body = JSON.parse(o.body); tg.push(body.text);
    if (TG_MODE === "ok") return new Response(JSON.stringify({ ok: true, result: {} }), { status: 200 });
    if (TG_MODE === "nochat") return new Response(JSON.stringify({ ok: false, error_code: 400, description: "Bad Request: chat not found" }), { status: 400 });
    if (TG_MODE === "badtoken") return new Response(JSON.stringify({ ok: false, error_code: 401, description: "Unauthorized" }), { status: 401 });
  }
  if (u.includes("mcp.nseindia.in")) {
    if (!NSE_ON) throw new Error("offline");
    const b = JSON.parse(o.body);
    if (b.method === "initialize") return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: {} }));
    if (b.method === "tools/call") { seen.nseCalls++; return new Response(JSON.stringify({ jsonrpc: "2.0", id: 2, result: { content: [{ type: "text", text: JSON.stringify({ updatedAt: "2026-12-18 15:30:00", stocks: Object.entries(PX).map(([symbol, p]) => ({ symbol, series: "EQ", lastTradedPrice: p })) }) }] } })); }
    return new Response("");
  }
  if (u.includes("finance/chart")) {
    seen.yahoo++;
    if (onPrice) { const f = onPrice; onPrice = null; await f(); }
    const sym = decodeURIComponent(u.split("/chart/")[1].split("?")[0]).replace(".NS", "");
    return new Response(JSON.stringify({ chart: { result: [{ timestamp: [1, 2], meta: { regularMarketPrice: PX[sym] }, indicators: { quote: [{ open: [1, 1], high: [1, 1], low: [1, 1], close: [PX[sym], PX[sym]], volume: [1, 1] }] } }] } }));
  }
  throw new Error("unexpected fetch " + u);
};
const worker = (await import("../worker.js")).default;
const store = new Map(); let alertPuts = 0;
const kv = {
  get: async (k, t) => (store.has(k) ? (t === "json" ? JSON.parse(store.get(k)) : store.get(k)) : null),
  put: async (k, v) => { if (k.startsWith("a:")) alertPuts++; store.set(k, String(v)); },
  list: async ({ prefix }) => ({ keys: [...store.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }),
};
const SECRETS = { TG_TOKEN: "123456:SECRET-TOKEN", TG_CHAT: "42" };
const ENV = { ALERTS: kv, ...SECRETS, ADMIN_PASSCODE: "pw" };
const CL = "clientclientclient01";
let ipn = 0;
const call = (method, path, body, env = ENV, pass) => worker.fetch(new Request("https://d.example" + path, { method, headers: { "content-type": "application/json", "cf-connecting-ip": "10.1." + Math.floor(ipn / 250) + "." + (ipn++ % 250), ...(pass ? { "x-passcode": pass } : {}) }, body: body ? JSON.stringify(body) : undefined }), env);
const list = () => JSON.parse(store.get("a:" + CL) || "[]");
const logs = []; const origLog = console.log; 
const quiet = async (f) => { console.log = (...a) => logs.push(a.join(" ")); try { return await f(); } finally { console.log = origLog; } };
const cron = (c = "*/5 3-10 * * 1-5", env = ENV) => worker.scheduled({ cron: c }, env, {});

// old binding name still works
let r = await call("GET", "/api/alerts?client=" + CL, null, { DALALLENS_ALERTS: kv });
check(r.status === 200, "the old binding name DALALLENS_ALERTS is accepted");

// creating alerts records the price and explains an already-passed level
r = await call("POST", "/api/alerts", { client: CL, sym: "TCS", op: "above", value: 3000 }); let j = await r.json();
check(j.ok && j.alert.lastPrice === 3500 && /already above 3000/.test(j.note), "a new alert that is already past its level says so and records the price");
r = await call("POST", "/api/alerts", { client: CL, sym: "TCS", op: "above", value: 4000 }); j = await r.json();
check(j.ok && j.alert.lastPrice === 3500 && j.note === "", "a new alert not yet reached records the price and has no warning");

// nothing happens while the price stays put; no alert writes
alertPuts = 0; tg.length = 0;
await cron();
check(tg.length === 0 && alertPuts === 0, "no message and no alert writes while nothing changes");
check(!!(await (await call("GET", "/api/health")).json()).lastRun, "health shows when the last check ran");

// same-side move: still no write
PX.TCS = 3600; await cron();
check(alertPuts === 0 && tg.length === 0, "a price move that does not cross a level causes no write");

// race: an alert added while prices are loading is not lost; the crossing fires exactly once
PX.TCS = 4100;
onPrice = async () => { const l = list(); l.push({ id: "late1", sym: "INFY", op: "above", value: 9999, created: 1, lastPrice: 1500, fired: false, firedAt: null }); store.set("a:" + CL, JSON.stringify(l)); };
await cron();
check(tg.length === 1 && tg[0].includes("TCS crossed above 4000") && tg[0].includes("chart.html?s=TCS"), "the crossing sends one Telegram message with a chart link");
check(list().some((a) => a.id === "late1"), "an alert added during the check is kept");
check(list().filter((a) => a.fired).length === 1 && list().find((a) => a.value === 4000).fired === true, "the crossed alert is marked fired");
await cron(); check(tg.length === 1, "a fired alert does not message again");

// Telegram failures are visible and safe
PX.TCS = 3000; store.set("a:" + CL, JSON.stringify([{ id: "t2", sym: "TCS", op: "above", value: 3100, created: 1, lastPrice: 2900, fired: false, firedAt: null }]));
TG_MODE = "nochat"; PX.TCS = 3200; logs.length = 0;
await quiet(() => cron());
check(logs.some((l) => l.includes("Telegram error") && l.includes("chat not found")), "a Telegram refusal is written to the Worker log");
check(!logs.join(" ").includes("SECRET-TOKEN"), "the bot token never appears in logs");
r = await quiet(() => call("POST", "/api/telegram/test", {}, ENV, "pw")); j = await r.json();
check(j.ok === false && j.step === "chat" && /Start/.test(j.hint) && !JSON.stringify(j).includes("SECRET-TOKEN"), "test endpoint says the chat id is the problem, without leaking the token");
TG_MODE = "badtoken"; j = await (await quiet(() => call("POST", "/api/telegram/test", {}, ENV, "pw"))).json();
check(j.step === "token", "test endpoint says the token is the problem");
j = await (await call("POST", "/api/telegram/test", {}, { ALERTS: kv, ADMIN_PASSCODE: "pw" }, "pw")).json();
check(j.step === "secrets", "test endpoint says when the secrets are missing");
TG_MODE = "ok";

// admin protection
check((await call("POST", "/api/telegram/test", {}, { ALERTS: kv, ...SECRETS })).status === 501, "owner tools are off until ADMIN_PASSCODE is set");
check((await call("POST", "/api/telegram/test", {}, ENV)).status === 401, "owner tools need the passcode");
check((await call("POST", "/api/telegram/test", {}, ENV, "wrong")).status === 401, "a wrong passcode is refused");
tg.length = 0; j = await (await call("POST", "/api/telegram/test", {}, ENV, "pw")).json();
check(j.ok === true && tg.length === 1 && /connected/.test(tg[0]), "the test message is sent with the right passcode");

// simulate: tests the chain on a closed market, changes nothing
store.set("a:" + CL, JSON.stringify([
  { id: "s1", sym: "RELIANCE", op: "above", value: 1240, created: 1, lastPrice: 1246, fired: false, firedAt: null },
  { id: "s2", sym: "RELIANCE", op: "above", value: 1300, created: 1, lastPrice: 1246, fired: false, firedAt: null }]));
const snapshot = store.get("a:" + CL); tg.length = 0; alertPuts = 0;
j = await (await call("POST", "/api/alerts/run", { simulate: true }, ENV, "pw")).json();
check(j.ok && j.detail.find((d) => d.value === 1240).wouldFire === true && j.detail.find((d) => d.value === 1300).wouldFire === false, "simulate reports which alerts would fire at the current price");
check(tg.length === 1 && tg[0].startsWith("🧪 TEST") && store.get("a:" + CL) === snapshot && alertPuts === 0, "simulate sends one marked test message and changes no alert");

// one NSE list for many symbols, no Yahoo calls
NSE_ON = true; seen.nseCalls = 0; seen.yahoo = 0;
store.set("a:" + CL, JSON.stringify(["TCS", "INFY", "RELIANCE"].map((s, i) => ({ id: "n" + i, sym: s, op: "above", value: 99999, created: 1, lastPrice: PX[s], fired: false, firedAt: null }))));
await cron();
check(seen.nseCalls === 1 && seen.yahoo === 0, "three symbols cost one NSE call and no Yahoo calls");
NSE_ON = false;

// limits count only active alerts; old fired ones are pruned
store.set("a:" + CL, JSON.stringify(Array.from({ length: 50 }, (_, i) => ({ id: "f" + i, sym: "TCS", op: "above", value: 10 + i, created: 1, lastPrice: 1, fired: true, firedAt: Date.now() - 9 * 864e5 }))));
check((await call("POST", "/api/alerts", { client: CL, sym: "TCS", op: "above", value: 5000 })).status === 200, "50 old fired alerts do not block a new alert");
check(list().length === 1, "old fired alerts are removed when saving");

// health
j = await (await call("GET", "/api/health")).json();
check(j.alerts === true && j.telegram === true && j.adminSet === true, "health reports alerts, Telegram and owner tools");
j = await (await call("GET", "/api/health", null, {})).json();
check(j.alerts === false && j.telegram === false, "health reports when nothing is set up");

// digest
store.set("a:" + CL, JSON.stringify([{ id: "d1", sym: "RELIANCE", op: "above", value: 1250, created: 1, lastPrice: 1246, fired: false, firedAt: null }, { id: "d2", sym: "TCS", op: "above", value: 3000, created: 1, lastPrice: 1, fired: true, firedAt: Date.now() }]));
tg.length = 0; await cron("7 10 * * 1-5");
check(tg.length === 1 && tg[0].includes("end of day") && tg[0].includes("RELIANCE ≥ 1250") && tg[0].includes("to go") && tg[0].includes("Fired today: TCS"), "the end-of-day digest lists waiting and fired alerts");
store.set("a:" + CL, "[]"); tg.length = 0; await cron("7 10 * * 1-5");
check(tg.length === 0, "the digest stays quiet when there is nothing to report");

console.log(fails ? `\n${fails} FAILED` : "\nAll Alerts v2 checks passed.");
process.exit(fails ? 1 : 0);
