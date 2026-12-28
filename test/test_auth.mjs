// Offline checks for WhatsApp login: code sending, sessions, and that users cannot see each other's data.
import assert from "node:assert/strict";
import worker from "../worker.js";

const store = new Map(), sent = [];
const kv = {
  get: async (k, t) => (store.has(k) ? (t === "json" ? JSON.parse(store.get(k)) : store.get(k)) : null),
  put: async (k, v) => { store.set(k, v); }, delete: async (k) => { store.delete(k); }, list: async () => ({ keys: [], list_complete: true }),
};
globalThis.caches = { default: { match: async () => undefined, put: async () => {} } };
globalThis.fetch = async (u, o) => {
  if (String(u).includes("graph.facebook.com")) { sent.push(JSON.parse(o.body)); return new Response("{}"); }
  throw new Error("offline");
};
const env = { ALERTS: kv, WA_TOKEN: "t", WA_PHONE_ID: "1", SESSION_SECRET: "test-secret", ASSETS: { fetch: async () => new Response("", { status: 404 }) } };
const call = (path, method = "GET", body, cookie = "", e = env) => worker.fetch(new Request("https://x.test" + path, { method, headers: cookie ? { cookie } : {}, body: body && JSON.stringify(body) }), e);
const login = async (phone) => {
  assert.equal((await call("/api/auth/send", "POST", { phone })).status, 200);
  const code = sent.at(-1).template.components[0].parameters[0].text;
  assert.equal((await call("/api/auth/verify", "POST", { phone, code: code === "000000" ? "111111" : "000000" })).status, 400);
  const r = await call("/api/auth/verify", "POST", { phone, code });
  assert.equal(r.status, 200);
  return r.headers.get("set-cookie").split(";")[0];
};

assert.equal((await (await call("/api/auth/me", "GET", null, "", { ...env, WA_TOKEN: "" })).json()).enabled, false);
assert.equal((await call("/api/sync")).status, 401);
const a = await login("9812345678"), b = await login("919898989898");
console.log("PASS a WhatsApp code logs a user in, a wrong code does not");
assert.equal((await call("/api/sync", "PUT", { keys: { dl_holds: { v: "[1]", t: 1 } } }, a)).status, 200);
assert.deepEqual((await (await call("/api/sync", "GET", null, b)).json()), {});
assert.ok((await (await call("/api/sync", "GET", null, a)).json()).keys.dl_holds);
assert.equal((await call("/api/sync", "GET", null, a.slice(0, -1) + (a.endsWith("0") ? "1" : "0"))).status, 401);
console.log("PASS each user reads only their own data, and a changed cookie is refused");
const list = async (c, client) => (await (await call("/api/alerts?client=" + client, "GET", null, c)).json()).alerts;
assert.equal((await call("/api/alerts?client=" + "a".repeat(32))).status, 401);
assert.equal((await call("/api/alerts", "POST", { client: "b".repeat(32), sym: "TCS", op: "above", value: 5000 }, a)).status, 200);
assert.equal((await list(a, "x")).length, 1);
assert.equal((await list(b, a.split("=")[1].split(".")[0])).length, 0);
console.log("PASS alerts need a login and stay with their owner");
const { default: _b } = await import("../public/backup-core.js").then((m) => ({ default: m.default || globalThis.DLBackup }));
const bk = _b.parseBackup(JSON.stringify({ app: "DalalLens", version: 1, keys: { dl_sbshut: "News|Home", dl_holds: "[]" } }));
assert.equal(bk.ok, true, bk.error);
console.log("PASS a backup with plain-text settings can be restored");
const job = "j".repeat(24), owner = { ...env, OWNER_PHONE: "9812345678", DL_SYNC_CODE: job };
assert.ok((await (await call("/api/sync?c=" + job, "GET", null, "", owner)).json()).keys.dl_holds);
assert.equal((await call("/api/sync?c=" + "k".repeat(24), "GET", null, "", owner)).status, 401);
assert.equal((await call("/api/sync?c=" + job)).status, 401);
console.log("PASS the daily job code opens only the owner's data");
const one = { sym: "INFY", op: "above", value: 5000 };
assert.equal((await call("/api/alerts", "POST", one, b, owner)).status, 403);
assert.equal((await call("/api/alerts", "POST", one, a, owner)).status, 200);
console.log("PASS only the owner can create Telegram alerts");
