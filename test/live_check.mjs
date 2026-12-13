// Checks the live site's data endpoints against the shapes the portal expects.
// Run on your own computer (needs internet):   npm run test:live -- https://dalallens.juinaturals.com
// A FAIL means either the site or the expected shape is wrong; the message says which.
const base = (process.argv[2] || "https://dalallens.juinaturals.com").replace(/\/$/, "");
let fails = 0;
const check = (ok, msg) => { console.log((ok ? "PASS " : "FAIL ") + msg); if (!ok) fails++; };
const get = async (path) => {
  const r = await fetch(base + path, { headers: { accept: "application/json" } });
  if (!r.ok) throw new Error(`${path} returned ${r.status}`);
  return r.json();
};
const run = async (name, fn) => { try { await fn(); } catch (e) { check(false, `${name}: ${e.message}`); } };

await run("health", async () => {
  const h = await get("/api/health");
  check(h.ok === true && typeof h.marketOpen === "boolean", "/api/health reports ok and marketOpen");
});

await run("NSE prices", async () => {
  const j = await get("/api/nse/ltp?symbols=TCS,INFY");
  check(typeof j.at === "string" && j.at.length > 0, `/api/nse/ltp has a timestamp ("${j.at}")`);
  const q = j.quotes || {};
  check(q.TCS > 0 && q.INFY > 0, `/api/nse/ltp gives numeric prices for TCS and INFY (${q.TCS}, ${q.INFY})`);
});

await run("indices", async () => {
  const j = await get("/api/quotes?symbols=TCS");
  check(j && typeof j === "object", "/api/quotes returns an object");
  console.log("      keys:", Object.keys(j).join(", "));
});

await run("Nifty history", async () => {
  const j = await get("/api/nifty");
  check(Array.isArray(j.t) && Array.isArray(j.c) && j.t.length === j.c.length && j.t.length > 100, `/api/nifty has matching t and c arrays (${j.t?.length} bars)`);
  check(j.t.at(-1) < 4102444800, "/api/nifty times are in seconds, not milliseconds");
});

await run("macro", async () => {
  const j = await get("/api/macro");
  for (const k of ["dollar", "yield", "brent", "gold", "inr"]) {
    check(Array.isArray(j[k]?.c) && Array.isArray(j[k]?.t) && j[k].c.length > 20, `/api/macro ${k}: ${j[k]?.c?.length ?? 0} daily closes with dates`);
  }
});

await run("stock history", async () => {
  const j = await get("/api/history/TCS");
  const m = j.monthly || [];
  check(m.length > 12 && Array.isArray(m[0]) && m[0].length === 2, `/api/history/TCS has monthly [time, close] pairs (${m.length})`);
});

await run("global markets", async () => {
  const j = await get("/api/global");
  check(Array.isArray(j.items) && j.items.length > 5, `/api/global has ${j.items?.length ?? 0} items`);
});

await run("data files", async () => {
  const d = await (await fetch(base + "/data.json")).json();
  check(Array.isArray(d.stocks) && d.stocks.length > 10 && typeof d.updated === "string", `data.json: ${d.stocks?.length} stocks, updated ${d.updated}`);
  const c = await (await fetch(base + "/calendar.json")).json();
  check(Array.isArray(c) && c.length > 0 && c[0].s && c[0].d, `calendar.json: ${c.length} results dates`);
});

console.log(fails ? `\n${fails} check(s) failed.` : "\nAll live checks passed.");
process.exit(fails ? 1 : 0);
