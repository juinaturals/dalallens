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
