// Offline checks for the Server alerts and Telegram panel in the Alerts tab.
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
let fails = 0;
const check = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const mem = (o = {}) => { const m = new Map(Object.entries(o)); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), key: (i) => [...m.keys()][i], get length() { return m.size; } }; };
const tick = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); };

const calls = []; let health, mode = "ok";
const app = { innerHTML: "" }, ss = mem();
const json = (o, status = 200) => ({ ok: status < 400, status, json: async () => o });
const sb = {
  console, Math, Date, JSON, Array, Number, String, Object, Set, Map, RegExp, isFinite, Promise, setTimeout() {}, setInterval() {},
  localStorage: mem({ "dl-client": "clientclientclient01" }), sessionStorage: ss, TABS: [], ICON: {}, tab: "Alerts", render() {}, nav() {}, $: () => app,
  getComputedStyle: () => ({ color: "#888" }), prompt: () => "pw",
  fetch: async (u, o = {}) => {
    calls.push((o.method || "GET") + " " + u);
    if (u === "/api/health") return json(health);
    if (u.startsWith("/api/alerts?client=") && !o.method) return json({ alerts: [{ id: "a1", sym: "RELIANCE", op: "above", value: 1246, fired: false }, { id: "a2", sym: "<b>X</b>", op: "below", value: 5, fired: true, firedAt: Date.now() }] });
    if (o.method === "DELETE") return json({ ok: true });
    if (mode === "wrong") return json({ error: "Wrong passcode", need: "passcode" }, 401);
    if (u === "/api/telegram/test") return json({ ok: false, step: "chat", error: "Bad Request: chat not found", hint: "Open your bot in Telegram and press Start." });
    if (u === "/api/alerts/run") return json({ ok: true, simulate: true, fired: 1, sent: 1, failed: 0, detail: [{ sym: "RELIANCE", op: "above", value: 1246, price: 1246, wouldFire: true }] });
    return json({}, 404);
  },
};
sb.window = sb; vm.createContext(sb);
vm.runInContext(readFileSync(join(here, "../public/alertcentre.js"), "utf8"), sb);
health = { ok: true, alerts: true, telegram: true, adminSet: true, lastRun: { at: Date.now() - 120000, symbols: 3, fired: 0 } };

sb.render(); await tick();
check(/Server alerts on/.test(app.innerHTML) && /Telegram set/.test(app.innerHTML) && /Owner tools on/.test(app.innerHTML), "panel shows server, Telegram and owner-tool status");
check(/2m ago|just now/.test(app.innerHTML) || /ago/.test(app.innerHTML), "panel shows when the last check ran");
check(app.innerHTML.includes("RELIANCE") && app.innerHTML.includes("waiting") && app.innerHTML.includes("fired"), "panel lists this browser's server alerts with status");
check(!app.innerHTML.includes("<b>X</b>") && app.innerHTML.includes("&lt;b&gt;X"), "alert text is escaped");
check(!/undefined|NaN/.test(app.innerHTML), "no undefined or NaN in the panel");

await sb.DLInbox.srvTest(); await tick();
check(/Failed at: chat/.test(app.innerHTML) && /press Start/.test(app.innerHTML), "a Telegram test failure shows the failing step and the fix");
check(calls.some((c) => c === "POST /api/telegram/test") && ss.getItem("dl_admin_pw") === "pw", "the passcode is kept for this session only");

await sb.DLInbox.srvSim(); await tick();
check(/1 of 1 alert\(s\) would fire/.test(app.innerHTML) && /would fire/.test(app.innerHTML) && /1 Telegram message/.test(app.innerHTML), "simulated check shows which alerts would fire and messages sent");

mode = "wrong"; await sb.DLInbox.srvSim(); await tick();
check(/Wrong passcode/.test(app.innerHTML) && ss.getItem("dl_admin_pw") === null, "a wrong passcode is reported and forgotten");

await sb.DLInbox.srvDel("a1"); await tick();
check(calls.some((c) => c.startsWith("DELETE /api/alerts?client=clientclientclient01&id=a1")), "Delete removes the alert on the server");

health = { ok: true, alerts: false, telegram: false, adminSet: false, lastRun: null };
await sb.DLInbox.srvRefresh(); await tick();
check(/Server alerts off/.test(app.innerHTML) && /ALERTS KV binding/.test(app.innerHTML) && /TG_TOKEN/.test(app.innerHTML) && /ADMIN_PASSCODE/.test(app.innerHTML) && /never/.test(app.innerHTML), "when nothing is set up the panel says exactly what to add");

console.log(fails ? `\n${fails} FAILED` : "\nAll panel checks passed.");
process.exit(fails ? 1 : 0);
