// NSE holidays: the Worker must treat a weekday holiday as closed (health flag) and send no brief, digest or sharp-move
// alerts built on the previous session's numbers. Offline: fake clock, fake KV, fake Telegram, fake NSE.
import { readFileSync } from "fs";
let fails = 0;
const check = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };

globalThis.caches = { default: { match: async () => null, put: async () => {} } };
const realNow = Date.now; let clock = realNow();
Date.now = () => clock;
const ist = (iso) => { clock = Date.parse(iso + "+05:30"); };   // e.g. ist("2026-12-25T10:00:00")

const tg = [], out = [];   // out: every outbound request that is not Telegram
globalThis.fetch = async (u, o = {}) => {
  u = String(u);
  if (!u.includes("api.telegram.org")) out.push(u);
  if (u.includes("api.telegram.org")) { tg.push(JSON.parse(o.body).text); return new Response(JSON.stringify({ ok: true, result: {} })); }
  if (u.includes("mcp.nseindia.in")) throw new Error("offline");
  return new Response("{}", { status: 503 });
};

const fileHol = JSON.parse(readFileSync(new URL("../public/holidays.json", import.meta.url), "utf8"));
const mkEnv = (holidays) => {
  const store = { briefprefs: { on: true, syms: ["TCS"] } };
  return {
    SITE_URL: "https://x.example", TG_TOKEN: "t", TG_CHAT: "c",
    ALERTS: { get: async (k) => store[k] ?? null, put: async (k, v) => { store[k] = JSON.parse(v); }, list: async () => ({ keys: [] }), delete: async () => {} },
    ASSETS: { fetch: async (rq) => { const n = new URL(rq.url).pathname.slice(1);
      if (n === "holidays.json") return holidays === null ? new Response("no", { status: 404 }) : new Response(JSON.stringify(holidays));
      return new Response("{}", { status: 404 }); } },
  };
};
const fresh = async (tag) => (await import("../worker.js?" + tag)).default;   // a new module instance, so its holiday cache starts empty
const health = async (w, env) => (await (await w.fetch(new Request("https://x.example/api/health"), env)).json());

// ---- the shipped file is well formed
check(/^\d{4}-\d{2}-\d{2}$/.test(fileHol.completeThrough) && Array.isArray(fileHol.dates) && fileHol.dates.every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)), "public/holidays.json has completeThrough and ISO dates");
check(fileHol.dates.includes("2026-12-25"), "Christmas Day 2026 (Friday) is listed");
check(fileHol.dates.every((d) => ![0, 6].includes(new Date(d + "T00:00:00Z").getUTCDay())), "only weekday holidays are listed");

// ---- health / isOpen with the shipped file
let w = await fresh("a"), env = mkEnv(fileHol);
ist("2026-12-24T10:00:00"); let h = await health(w, env);
check(h.marketOpen === true && h.holidays?.today === false, "Thu 24 Dec 10:00 IST: open");
ist("2026-12-25T10:00:00"); h = await health(w, env);
check(h.marketOpen === false && h.holidays?.today === true, "Fri 25 Dec 10:00 IST: closed, flagged as a holiday");
ist("2026-12-26T10:00:00"); h = await health(w, env);
check(h.marketOpen === false, "Sat 26 Dec: closed (weekend)");
ist("2026-12-28T10:00:00"); h = await health(w, env);
check(h.marketOpen === true && h.holidays?.stale === false, "Mon 28 Dec 10:00 IST: open, list still current");
ist("2026-12-28T15:31:00"); h = await health(w, env);
check(h.marketOpen === false, "Mon 28 Dec 15:31 IST: closed after the session");
ist("2027-01-04T10:00:00"); h = await health(w, env);
check(h.marketOpen === true && h.holidays?.stale === true, "Jan 2027 with only 2026 on file: still open as before, but health says the list is stale");

// ---- a holiday on the boundary of UTC and IST dates: 00:30 IST on 25 Dec is 19:00 UTC on 24 Dec
ist("2026-12-25T00:30:00"); h = await health(w, env);
check(h.holidays?.today === true, "holiday is judged on the IST date, not the UTC date");

// ---- the file cannot be read: the built-in fallback still covers 25 Dec
w = await fresh("b"); env = mkEnv(null);
ist("2026-12-25T10:00:00"); h = await health(w, env);
check(h.marketOpen === false, "holidays.json unreachable: fallback still closes 25 Dec");

// ---- a new year's list added by the owner works without a code change
w = await fresh("c"); env = mkEnv({ completeThrough: "2027-12-31", dates: ["2027-01-26"] });
ist("2027-01-26T10:00:00"); h = await health(w, env);
check(h.marketOpen === false && h.holidays?.stale === false, "26 Jan 2027 from the file: closed and list not stale");
ist("2027-01-27T10:00:00"); h = await health(w, env);
check(h.marketOpen === true, "27 Jan 2027: open");

// ---- scheduled jobs
const BRIEF = "30 3 * * 1-5", DIGEST = "7 10 * * 1-5";
w = await fresh("d"); env = mkEnv(fileHol);
ist("2026-12-25T09:00:00"); tg.length = 0; out.length = 0;
await w.scheduled({ cron: BRIEF }, env, {});
check(out.length === 0 && tg.length === 0, "25 Dec: the morning brief does not run (no news lookups, no message)");
await w.scheduled({ cron: DIGEST }, env, {});
check(out.length === 0 && tg.length === 0, "25 Dec: the digest and end-of-day summary do not run (no NSE lookup, no message)");
ist("2026-12-25T11:00:00");   // inside normal trading hours, so only the holiday gate can stop the scan
await w.scheduled({ cron: "*/5 3-10 * * 1-5" }, env, {});
check(!out.some((u) => u.includes("mcp.nseindia.in")) && tg.length === 0, "25 Dec 11:00 IST: no sharp-move scan of the NSE feed, no message");
// controls: the same jobs do run on a normal weekday, so the checks above really test the holiday gate
ist("2026-12-28T09:00:00"); out.length = 0;
await w.scheduled({ cron: BRIEF }, env, {});
check(out.length > 0, "28 Dec: the morning brief runs on a normal day");
out.length = 0; ist("2026-12-28T15:37:00");
await w.scheduled({ cron: DIGEST }, env, {});
check(out.some((u) => u.includes("mcp.nseindia.in")), "28 Dec: the end-of-day summary looks up the NSE feed on a normal day");
out.length = 0; ist("2026-12-28T11:00:00");
await w.scheduled({ cron: "*/5 3-10 * * 1-5" }, env, {});
check(out.some((u) => u.includes("mcp.nseindia.in")), "28 Dec: the sharp-move scan looks up the NSE feed on a normal day");
// ---- the page's "last trading day" skips holidays too (the function is extracted from index.html and run with the fake clock)
const page = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const m = /lastDay=\(\)=>\{[^\n]*?\};/.exec(page);
check(!!m, "found lastDay() in index.html");
if (m) {
  const lastDay = new Function("DLHOL", "return (" + m[0].replace(/^lastDay=/, "").replace(/;$/, "") + ")")(new Set(fileHol.dates));
  ist("2026-12-24T18:00:00"); check(lastDay() === "2026-12-24", "Thu evening: last trading day is today");
  ist("2026-12-25T11:00:00"); check(lastDay() === "2026-12-24", "Fri 25 Dec (holiday): last trading day is Thu 24 Dec");
  ist("2026-12-28T08:00:00"); check(lastDay() === "2026-12-24", "Mon 28 Dec before the open: skips the weekend and the Friday holiday");
  ist("2026-12-28T10:00:00"); check(lastDay() === "2026-12-28", "Mon 28 Dec after the open: today");
}
console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
