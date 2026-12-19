// Offline checks: the slim list file replaces data-full.json on the screens, and history is still loaded per stock.
import { readFileSync, existsSync } from "fs";
import vm from "vm";
const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };

// 1. no page script downloads the big file any more
const pub = ["index.html", "chart.html", "check.html", "paper.html", "patterns.html", "gate.html", "risk.html", "tracker.html", "buildplan.js", "planner.js", "myx.js", "engine.js", "newsdesk.js", "scan.js", "tools.js", "toolbox.js"];
const users = pub.filter(f => existsSync(new URL("../public/" + f, import.meta.url)) && /data-full/.test(read("public/" + f)));
ok(users.length === 0, "no page or script in public/ fetches data-full.json (found in: " + (users.join(", ") || "none") + ")");
ok(/data-list\.json/.test(read("public/buildplan.js")), "the Plan screen reads data-list.json");

// 2. the build does not serve the 12.5 MB file, and the workflow keeps the pair in step
ok(/rm\(new URL\("data-full\.json", out\)/.test(read("scripts/build.mjs")), "the site build leaves data-full.json out of dist/");
const wf = read(".github/workflows/score-full.yml");
ok(/make_list\.py merged\/data-full\.json merged\/data-list\.json/.test(wf), "the scoring workflow builds the list file from the merged file");
ok(wf.indexOf("make_list.py") < wf.indexOf("git add public/data-full.json public/data-list.json"), "the list file is built and checked before anything is committed");
ok(/git add public\/data-full\.json public\/data-list\.json/.test(wf), "both files are committed together");
ok(/test_make_list\.py/.test(read(".github/workflows/tests.yml")), "CI runs the list-file test");

// 3. the Plan screen: behaviour with a stub page
const mod = { exports: {} };
vm.runInNewContext(read("public/buildplan-core.js"), { module: mod, console, Math, Date, JSON, Number, String, Object, Array });
const stock = (s, sector, price) => ({ symbol: s, sector, price });
const LIST = { stocks: [stock("AAA", "Energy", 100), stock("BBB", "Financial Services", 200)] };
const OLD = { stocks: [stock("AAA", "Energy", 90)] };

async function run(responses) {
  const els = {}, urls = [], store = { dl_holds: JSON.stringify([{ s: "AAA", q: 10, a: 80 }, { s: "BBB", q: 5, a: 150 }]) };
  const el = id => els[id] || (els[id] = { id, value: "", innerHTML: "" });
  const ctx = {
    console, Math, Date, JSON, Number, String, Object, Array, Promise, Set, Map, Intl, setTimeout,
    localStorage: { getItem: k => store[k] ?? null, setItem() {} },
    document: { getElementById: el }, TABS: [], ICON: {}, tab: "Build plan", nav() {}, $: id => el(id), render() {},
    DLBuildPlan: mod.exports,
    fetch: url => { urls.push(url); const r = responses[url]; if (r instanceof Error) return Promise.reject(r); return Promise.resolve(r || { ok: false, json: async () => ({}) }); },
  };
  ctx.globalThis = ctx; ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(read("public/buildplan.js"), ctx, { filename: "buildplan.js" });
  ctx.render();
  el("pAmt").value = 10000; el("pYrs").value = 10; el("pRisk").value = "balanced"; el("pStk").value = "AAA, BBB";
  await ctx.DLPlan.go(); // the Build plan button
  await new Promise(r => setTimeout(r, 40));
  return { urls, html: el("app").innerHTML };
}
const good = o => ({ ok: true, json: async () => o });

let r = await run({ "data-list.json": good(LIST), "data.json": good(OLD) });
ok(r.urls.join() === "data-list.json", "list file works: only that one file is downloaded (" + r.urls.join() + ")");
ok(/Your holdings vs the plan/.test(r.html) && !/NaN|undefined/.test(r.html), "your holdings are valued from the list file prices");
ok(/AAA<\/td><td>Energy/.test(r.html) && /BBB<\/td><td>Financial Services/.test(r.html), "sectors come from the list file for stocks outside the 36-stock file");

r = await run({ "data-list.json": { ok: false, json: async () => ({}) }, "data.json": good(OLD) });
ok(r.urls.join() === "data-list.json,data.json", "list file missing: falls back to data.json");
ok(/Your holdings vs the plan/.test(r.html), "the screen still works from the fallback");

r = await run({ "data-list.json": good({ stocks: [] }), "data.json": good(OLD) });
ok(r.urls.length === 2, "an empty list file is treated as missing and the fallback is used");

r = await run({ "data-list.json": new Error("offline"), "data.json": good(OLD) });
ok(r.urls.length === 2 && /Your holdings vs the plan/.test(r.html), "a network error on the list file falls back without breaking the screen");

r = await run({ "data-list.json": { ok: true, json: async () => { throw new Error("bad json"); } }, "data.json": good(OLD) });
ok(r.urls.length === 2, "a broken list file falls back");

// 4. history is still loaded per stock (charts and Ideas), not from a list file
const idx = read("public/index.html");
ok(/\/api\/stock\/"\+encodeURIComponent\(sym\)/.test(idx) && /s\.hist=x\.hist/.test(idx), "Ideas and the stock sheet still load history per stock from /api/stock/");

// 5. the published list file
const lp = new URL("../public/data-list.json", import.meta.url);
if (existsSync(lp)) {
  const L = JSON.parse(readFileSync(lp, "utf8"));
  ok(L.stocks.length > 1000 && L.stocks.every(s => s.symbol && !("hist" in s)), "published list file: " + L.stocks.length + " stocks, none with history");
  ok(readFileSync(lp).length < 2e6, "published list file is under 2 MB");
}
console.log(fails ? `${fails} FAILED` : "ALL PASS");
process.exit(fails ? 1 : 0);
