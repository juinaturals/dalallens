import { readFileSync } from "node:fs";
import vm from "node:vm";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, "../public/myx.js"), "utf8");
const store = {};
const el = () => ({ classList: { contains: () => false }, style: {}, appendChild() {}, prepend() {}, append() {}, setAttribute() {}, querySelector: () => null, dataset: {}, click() {}, addEventListener() {}, innerHTML: "", textContent: "", hidden: false });
const doc = { head: { appendChild() {} }, body: { appendChild() {} }, getElementById: () => null, createElement: () => el(), addEventListener() {} };
const ctx = {
  setInterval: () => 0, console, JSON, Math, Date, Object, Array, Number, String, Set, Map, isFinite, Promise,
  localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => (store[k] = String(v)) },
  document: doc, window: {}, URL: { createObjectURL: () => "x" }, Blob: class {},
  tab: "Pulse", H: [], render: () => {}, esc: (s) => String(s), f: (v) => v,
};
ctx.window = ctx; vm.createContext(ctx); vm.runInContext(src, ctx);
const P = ctx.mx2Pure;
let fails = 0; const check = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };

// XIRR: 100 invested one year ago, worth 110 now -> 10%.
const yr = 31557600000, t0 = Date.now() - yr;
const r = P.xirrOf([{ t: t0, a: -100 }, { t: Date.now(), a: 110 }]);
check(Math.abs(r - 10) < 0.05, `XIRR one year +10% = ${r?.toFixed(3)}`);
// Two-year, doubled: (2)^(1/2)-1 = 41.42%
const r2 = P.xirrOf([{ t: Date.now() - 2 * yr, a: -100 }, { t: Date.now(), a: 200 }]);
check(Math.abs(r2 - 41.42) < 0.05, `XIRR two years x2 = ${r2?.toFixed(3)}`);
check(P.xirrOf([{ t: t0, a: -100 }]) === null, "XIRR needs two flows");

// Journal logs only changes.
const B1 = { L: [{ h: { s: "TCS" }, act: "HOLD", q: 0, x: 0, s: { price: 3500, scores: { total: 70 } }, why: "ok", stop: 3200 }] };
let j = P.journalStep([], B1, "2026-12-01");
check(j.length === 1 && j[0].act === "HOLD", "first visit logs the initial call");
j = P.journalStep(j, B1, "2026-12-02");
check(j.length === 1, "same action again is not logged");
const B2 = { L: [{ h: { s: "TCS" }, act: "EXIT", q: 5, s: { price: 3300, scores: { total: 40 } }, why: "trend broke", stop: 3200 }] };
j = P.journalStep(j, B2, "2026-12-03");
check(j.length === 2 && j[1].from === "HOLD" && j[1].act === "EXIT", "change to EXIT is logged with previous action");

// Changes since last visit.
const c = P.changes({ score: 60, value: 100000, acts: { TCS: "HOLD", INFY: "HOLD", WIPRO: "TOP UP" } },
  { score: 66, value: 110000, acts: { TCS: "EXIT", INFY: "HOLD" } });
check(c.some((l) => l.includes("TCS: HOLD → EXIT")), "action change listed");
check(c.some((l) => l.includes("WIPRO: no longer")), "removed holding listed");
check(P.changes(null, {}) === null, "no changes on first visit");

// Charges on a 1,00,000 sale: STT 100, exchange 2.97, SEBI 0.1, GST 18% on exchange+SEBI.
const sc = P.costs(100000, "sell", 0);
const exp = 100 + 2.97 + 0.1 + 0.18 * (2.97 + 0.1);
check(Math.abs(sc - exp) < 0.01, `sell charges 1 lakh = ${sc.toFixed(2)} (expected ${exp.toFixed(2)})`);
const hz = P.switchHurdle(100000, 100000, 0, 12);
check(hz.perYear > 0 && hz.perYear < 0.6, `switch hurdle 12m = ${hz.perYear.toFixed(3)}% a year`);
const hz6 = P.switchHurdle(100000, 100000, 0, 6);
check(Math.abs(hz6.perYear - hz.perYear * 2) < 1e-9, "hurdle per year doubles when the hold is halved");


// ---- batch 4: alerts and progress ----
const day = "2026-12-13";
const B4 = { L: [
  { h: { s: "AAA" }, act: "HOLD", s: { price: 90 }, stop: 100, w: 10 },
  { h: { s: "BBB" }, act: "HOLD", s: { price: 101 }, stop: 100, w: 10 },
  { h: { s: "CCC" }, act: "HOLD", s: { price: 120 }, stop: 100, w: 10 },
  { h: { s: "DDD" }, act: "HOLD", s: { price: 120 }, stop: 100, w: 10 },
] };
const cald = new Map([["CCC", "2026-12-16"], ["DDD", "2026-12-25"]]);
const al = P.alertsFor(B4, cald, day);
check(al.some((a) => a.s === "AAA" && a.sev === 1 && a.text.includes("Warning: below exit level")), "price below exit level raises a sev-1 alert");
check(al.some((a) => a.s === "BBB" && a.text.includes("Warning: within 3%")), "price within 3% of exit raises a near alert");
check(al.some((a) => a.s === "CCC" && a.text.includes("in 3 days")), "results due in 3 days raises an alert");
check(!al.some((a) => a.s === "DDD"), "results 12 days away raise no alert");
check(!al.some((a) => a.s === "CCC" && a.key.startsWith("exit")), "no exit alert when price is above the level");
check(al[0].sev === 1, "most urgent alert is listed first");
check(P.alertsFor(B4, null, day).every((a) => !a.key.startsWith("result")), "no results alerts while the calendar is still loading");

// Progress: value 100 -> 110 -> 99; Nifty 20000 -> 22000 -> 21000 (seconds timestamps).
const hist = [{ d: "2026-12-01", score: 60, value: 100000 }, { d: "2026-12-02", score: 64, value: 110000 }, { d: "2026-12-03", score: 62, value: 99000 }];
const PT = (d) => Date.parse(d) / 1000 + 36000; // 10:00 UTC on that date
const nifty = [[PT("2026-11-30"), 20000], [PT("2026-12-01"), 20000], [PT("2026-12-02"), 22000], [PT("2026-12-03"), 21000]];
const ps = P.progressSeries(hist, nifty);
check(Math.abs(ps.port[1] - 110) < 1e-9 && Math.abs(ps.port[2] - 99) < 1e-9, "portfolio line rebased to 100 on the first day");
check(Math.abs(ps.nif[1] - 110) < 1e-9 && Math.abs(ps.nif[2] - 105) < 1e-9, "Nifty line rebased to 100 on the first day");
check(ps.score.join() === "60,64,62", "health score line carried through");
const ps2 = P.progressSeries(hist, []);
check(ps2.nif === null && ps2.port.length === 3, "no Nifty data gives a null Nifty line, portfolio still shown");


// ---- batch 5: goals ----
const g0 = P.goalPlan({ value: 100000, target: 300000, months: 12, monthly: 0, annual: 0 });
check(Math.abs(g0.fv - 100000) < 1e-6, "0% return, no monthly: value stays flat");
const g1 = P.goalPlan({ value: 100000, target: 220000, months: 12, monthly: 10000, annual: 0 });
check(Math.abs(g1.fv - 220000) < 1e-6 && g1.onTrack, "0% return: value plus 12 months of savings");
const g2 = P.goalPlan({ value: 100000, target: 300000, months: 12, monthly: 0, annual: 0 });
check(Math.abs(g2.need - 16666.6667) < 0.01, `0% return: need ${g2.need.toFixed(2)} a month (expected 16666.67)`);
const g3 = P.goalPlan({ value: 100000, target: 150000, months: 24, monthly: 0, annual: 12 });
const back = P.goalPlan({ value: 100000, target: 150000, months: 24, monthly: g3.need, annual: 12 });
check(Math.abs(back.fv - 150000) < 0.01, "need gives exactly the target when used as the monthly amount");
const g4 = P.goalPlan({ value: 500000, target: 300000, months: 6, monthly: 0, annual: 10 });
check(g4.onTrack && g4.need === 0, "already above target: on track and needs nothing more");

// ---- batch 6: scorecard ----
const TS = (d) => Date.parse(d) / 1000;
const nowMs = Date.parse("2026-12-13");
const nifty6 = [[TS("2026-01-01"), 10000], [TS("2026-04-01"), 10000], [TS("2026-07-01"), 10000], [TS("2027-01-01"), 10000]];
const hist6 = {
  GOOD: [[TS("2026-01-01"), 100], [TS("2026-04-01"), 120], [TS("2026-07-01"), 130], [TS("2027-01-01"), 150]],
  LAG: [[TS("2026-01-01"), 100], [TS("2026-04-01"), 80], [TS("2026-07-01"), 70], [TS("2027-01-01"), 60]],
};
const ent = [
  { d: "2026-01-01", s: "GOOD", act: "TOP UP", price: 100 },   // buy call, stock +20% vs Nifty flat -> right at 3m
  { d: "2026-01-01", s: "LAG", act: "EXIT", price: 100 },      // sell call, stock -20% -> right at 3m
  { d: "2026-01-01", s: "GOOD", act: "HOLD", price: 100 },     // not checked
  { d: "2026-12-01", s: "GOOD", act: "TOP UP", price: 140 },   // too recent for 3m
  { d: "2026-01-01", s: "NOHIST", act: "TOP UP", price: 100 },// no history: skipped
];
const scA = P.scorecard(ent, hist6, nifty6, nowMs);
check(scA[3].n === 2 && scA[3].hits === 2, `3-month checks: ${scA[3].n} checked, ${scA[3].hits} right (expected 2 of 2)`);
check(scA[3].rows.every((r) => r.act !== "HOLD" && r.s !== "NOHIST"), "HOLD and no-history calls are not scored");
check(scA[6].n === 2 && scA[6].rows.length === 2, "6-month checks: the recent call is still pending");
check(scA[12].n === 0 && scA[12].rate === null, "12-month check: no call is old enough yet");
const wrong = P.scorecard([{ d: "2026-01-01", s: "GOOD", act: "EXIT", price: 100 }], hist6, nifty6, nowMs);
check(wrong[3].hits === 0, "exiting a stock that beat Nifty is scored as wrong");
check(Math.abs(P.addMonths(Date.parse("2026-01-31"), 1) - Date.parse("2026-03-03")) < 3 * 864e5, "addMonths keeps the day within reason");


// ---- batch A: data freshness ----
check(P.priceFreshness("NSE live, 1 to 3 minutes delayed", true).level === "ok", "live NSE price is marked ok");
check(P.priceFreshness("Yahoo, saved data", false).level === "warn", "saved Yahoo price is marked warn");
check(P.priceFreshness("Yahoo, saved data", true).label.includes("market is open"), "Yahoo price while open says it is delayed");
check(P.priceFreshness("", false).level === "stale", "unknown source is marked stale");
check(Math.abs(P.ageDays("2026-12-11T12:58+00:00", Date.parse("2026-12-13T12:58+00:00")) - 2) < 1e-9, "fundamentals two days old");
check(P.ageDays(undefined, Date.now()) === null, "missing fundamentals date gives no age");

// ---- contract: every engine function mx2.js uses must exist in myx.js ----
const myx = readFileSync(join(here, "../public/myx.js"), "utf8");
const mx2src = readFileSync(join(here, "../public/myx.js"), "utf8").split("/* ---- My Analysis extras (mx2) ---- */")[1] || "";
const hook = myx.match(/window\.mxInternals=\{([^}]*)\}/);
const exposed = hook ? hook[1].split(",").map((t) => t.trim().split(":")[0]) : [];
const used = [...new Set([...mx2src.matchAll(/(?:m|eng\(\))\.([a-zA-Z]+)\(/g)].map((x) => x[1]))];
for (const fn of used) check(exposed.includes(fn), `engine function ${fn} is exposed to mx2.js`);
const page = readFileSync(join(here, "../public/index.html"), "utf8") + myx;
for (const fn of new Set([...mx2src.matchAll(/window\.(mx[A-Za-z]+)\(/g)].map((x) => x[1]))) {
  check(new RegExp("window\\." + fn + "\\s*=").test(page), `window.${fn} exists for the onclick handlers`);
}


// ---- v89: alert conflict is stated, not hidden ----
const Bc = { L: [{ h: { s: "ABCD" }, act: "HOLD", s: { price: 108 }, stop: 115, w: 5 }] };
const ac = P.alertsFor(Bc, null, day);
check(ac[0] && ac[0].text.includes("No automatic sale"), "exit breach is stated as a warning with no automatic sale");


// ---- batch G: gold dip ladder and macro readings ----
const gl = P.goldLadder(92, 100, [5, 10, 15], []);
check(P.goldLadder(92, 100, [5, 10, 15], []).hit.map((h) => h.pct).join() === "5", "at 92 only the 5% rung (at 95) is reached; the 10% rung is at 90");
check(P.goldLadder(89, 100, [5, 10, 15], []).hit.map((h) => h.pct).join() === "5,10", "at 89 both the 5% and 10% rungs are reached");
check(P.goldLadder(92, 100, [5, 10, 15], []).next.pct === 5, "next add level is the 5% rung when nothing is bought yet");
check(P.goldLadder(89, 100, [5, 10, 15], [10]).hit.map((h) => h.pct).join() === "5", "a rung already bought is not reached again");
check(P.rearm(94, 100, [10], [10]).length === 1, "rung stays used before a 5% recovery");
check(P.rearm(96, 100, [10], [10]).length === 0, "rung re-arms after 5% recovery above its level (96 >= 90 x 1.05)");
const mr = P.macroReadings({ dollar: { c: [100, 103] }, yield: { c: [4.0, 4.5] }, brent: { c: [80, 80] }, inr: { c: [85, 85] }, gold: { c: [1, 1] } }, 1);
const eff = (f) => (mr.find((r) => r.factor.startsWith(f)) || {}).effect;
check(eff("US dollar") === "headwind", "dollar up 3% reads as a headwind for gold");
check(eff("US 10-year") === "headwind", "yield up 0.5 points reads as a headwind");
check(eff("Brent") === "neutral", "flat oil is neutral");
check(P.trendOf([1, 2, 4], 1) === 100, "trend over one session is the change between the last two closes");
check(P.trendOf([1], 5) === null, "not enough data gives no trend");


// ---- v92: one scorecard, warning-only exits, gold sized from the whole portfolio ----
const cc = P.combinedCalls([{ d: "2026-01-02", s: "AAA", act: "TOP UP", price: 10 }],
  [{ type: "Add", s: "BBB", price: 20, at: Date.parse("2026-01-01T10:00:00Z") },
   { type: "Idea", s: "CCC", price: 5, at: Date.parse("2026-01-03T10:00:00Z") },
   { type: "Early", s: "DDD", price: 0, at: Date.parse("2026-01-04T10:00:00Z") },
   { type: "EXIT", s: "EEE", price: 30, at: Date.parse("2026-01-05T10:00:00Z") }]);
check(cc.length === 4 && cc[0].s === "BBB" && cc[0].src === "ideas", "Ideas calls join the journal, sorted by date");
check(cc.find((e) => e.s === "EEE").act === "EXIT" && cc.find((e) => e.s === "CCC").act === "TOP UP", "Ideas types map to buy and sell actions");
check(!cc.some((e) => e.s === "DDD"), "Ideas calls with no price are skipped");
check(P.goldGap(1000000, 60000, 10) === 40000, "gap to a 10% target on 10 lakh with 0.6 lakh gold is 40,000");
check(P.goldGap(1000000, 150000, 10) === 0, "gold above target gives no gap");
check(P.goldRungAmount(40000, 3, false, 0) === 40000 / 3, "gap is split evenly across three rungs");
check(P.goldRungAmount(40000, 3, true, 2) === (40000 / 3) / 2, "two headwinds halve each rung");


// ---- A2: date badges ----
const now9 = Date.parse("2026-12-13T12:00:00+05:30");
check(P.ageLabel(now9 - 3 * 864e5, now9) === "3 days old", "a timestamp three days back reads '3 days old'");
check(P.ageLabel(now9, now9) === "today", "the same moment reads 'today'");
check(P.ageLabel(0, now9) === "date unknown", "a missing date reads 'date unknown'");
check(P.asOfDate(Date.parse("2026-12-11T12:58:00+05:30")) === "2026-12-11", "the date shown is the IST calendar date");
check(P.parseNseAt("2026-12-13T13:55:00+05:30 IST") > 0, "NSE timestamp with ' IST' suffix is read");
check(P.parseNseAt("") === 0, "an empty NSE timestamp gives no date");


// ---------- live data check (npm run test:live -- <site>) ----------
async function liveChecks(base) {
  let bad = 0;
  const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) bad++; };
  const getJ = async (p) => { const r = await fetch(base + p); if (!r.ok) throw new Error(p + " returned " + r.status); return r.json(); };
  const step = async (name, fn) => { try { await fn(); } catch (e) { ok(false, name + ": " + e.message); } };
  await step("health", async () => { const h = await getJ("/api/health"); ok(h.ok === true && typeof h.marketOpen === "boolean", "/api/health reports ok and marketOpen"); });
  await step("NSE prices", async () => {
    const r = await fetch(base + "/api/nse/ltp?symbols=TCS,INFY");
    const text = await r.text();
    let j; try { j = JSON.parse(text); } catch (e) { ok(false, "/api/nse/ltp is not JSON: " + text.slice(0, 200)); return; }
    ok(typeof j.at === "string" && j.at.length > 0, "/api/nse/ltp has a timestamp");
    const good = j.quotes && j.quotes.TCS > 0 && j.quotes.INFY > 0;
    ok(good, "/api/nse/ltp gives numeric prices for TCS and INFY");
    if (j.missing) console.log("      rows from NSE: " + j.rows + ", symbols not priced: " + (j.missing.join(", ") || "none"));
    if (!good) console.log("      raw response (first 300 characters): " + text.slice(0, 300));
  });
  await step("indices", async () => { const j = await getJ("/api/quotes?symbols=TCS"); ok(j && typeof j === "object", "/api/quotes returns an object"); console.log("      keys: " + Object.keys(j).join(", ")); });
  await step("Nifty history", async () => { const j = await getJ("/api/nifty"); ok(Array.isArray(j.t) && Array.isArray(j.c) && j.t.length === j.c.length && j.t.length > 100, "/api/nifty has matching t and c arrays"); ok(j.t.at(-1) < 4102444800, "/api/nifty times are in seconds"); });
  await step("macro", async () => { const j = await getJ("/api/macro"); for (const k of ["dollar", "yield", "brent", "gold", "inr"]) ok(Array.isArray(j[k] && j[k].c) && Array.isArray(j[k] && j[k].t) && j[k].c.length > 20, "/api/macro " + k + " has closes with dates"); });
  await step("stock history", async () => { const j = await getJ("/api/history/TCS"); const m = j.monthly || []; ok(m.length > 12 && Array.isArray(m[0]) && m[0].length === 2, "/api/history/TCS has monthly time and close pairs"); });
  await step("global markets", async () => { const j = await getJ("/api/global"); ok(Array.isArray(j.items) && j.items.length > 5, "/api/global has items"); });
  await step("data files", async () => { const d = await (await fetch(base + "/data.json")).json(); ok(Array.isArray(d.stocks) && d.stocks.length > 10 && typeof d.updated === "string", "data.json has stocks and an update time"); const c = await (await fetch(base + "/calendar.json")).json(); ok(Array.isArray(c) && c.length > 0 && c[0].s && c[0].d, "calendar.json has results dates"); });
  return bad;
}

// ---------- browser test on desktop and phone sizes (npm run test:browser -- <site>) ----------
async function browserChecks(url) {
  let pw;
  try { pw = await import("playwright"); } catch (e) { console.log("FAIL browser test not run: Playwright is missing. Run: npm install && npx playwright install --with-deps chromium"); return 1; }
  const { mkdirSync } = await import("node:fs");
  mkdirSync("smoke-output", { recursive: true });
  let bad = 0; const errs = [];
  const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) bad++; };
  const browser = await pw.chromium.launch();
  for (const [name, viewport] of [["desktop", { width: 1280, height: 900 }], ["phone", { width: 390, height: 844 }]]) {
    console.log("== " + name + " ==");
    const page = await browser.newPage({ viewport });
    // A fresh browser has no holdings, and My Analysis only draws its cards when there are some.
    // Seed a small test portfolio into this browser profile only (your real holdings are never touched).
    await page.addInitScript(() => {
      if (!localStorage.getItem("dl_holds")) localStorage.setItem("dl_holds", JSON.stringify([
        { s: "TCS", q: 10, a: 2600, d: "2025-01-15" },
        { s: "INFY", q: 10, a: 1400, d: "2025-01-15" },
        { s: "GOLDIETF", q: 50, a: 100, d: "2025-01-15" },
      ]));
    });
    page.on("console", (m) => { if (m.type() === "error") errs.push(name + ": " + m.text()); });
    page.on("pageerror", (e) => errs.push(name + ": " + e.message));
    await page.goto(url, { waitUntil: "networkidle", timeout: 60000 });
    await page.evaluate(() => go("My Analysis"));
    let loaded = true;
    try { await page.waitForSelector("#mx2", { timeout: 30000 }); } catch (e) { loaded = false; }
    ok(loaded, name + ": My Analysis loads (needs holdings saved in this browser)");
    if (!loaded) { await page.screenshot({ path: "smoke-output/" + name + "-failed.png", fullPage: true }); await page.close(); continue; }
    // The cards appear only after each holding's price analysis has loaded, which can take a minute or more.
    let cardsReady = true;
    try { await page.waitForSelector("#mx2 h3:has-text('Data freshness')", { timeout: 120000 }); }
    catch (e) {
      cardsReady = false;
      console.log("      page showed (first 300 characters): " + (await page.locator("#app").innerText().catch(() => "")).slice(0, 300).replace(/\n/g, " | "));
      await page.screenshot({ path: "smoke-output/" + name + "-cards-missing.png", fullPage: true });
    }
    ok(cardsReady, name + ": cards appear within two minutes (price analysis loaded)");
    ok((await page.locator(".mx2-nav button").count()) === 5, name + ": five section buttons");
    for (const h of ["Data freshness", "Goal", "Call scorecard", "Gold factors"]) ok((await page.locator("#mx2 h3", { hasText: h }).count()) > 0, name + ": " + h + " card");
    const badges = await page.locator(".mx2-badge").count();
    ok(badges >= 5, name + ": date badges shown (" + badges + ")");
    await page.getByRole("button", { name: "Actions", exact: true }).click();
    // The page redraws on the next frame after a click, so wait for the section instead of checking at once.
    let actionsOpen = true;
    try { await page.locator('[data-sec="Actions"]').waitFor({ state: "visible", timeout: 5000 }); } catch (e) { actionsOpen = false; }
    ok(actionsOpen, name + ": Actions section opens");
    ok(await page.locator('[data-sec="Overview"]').isHidden(), name + ": Overview hides when Actions is open");
    // The holdings rows live in the Actions section, so stay there for the side-panel checks.
    const rows = page.locator("#mxlist summary");
    if ((await rows.count()) > 0) {
      await rows.first().click();
      await page.waitForSelector("#mx2-panel:not([hidden])", { timeout: 10000 });
      const txt = await page.locator("#mx2-panel").innerText();
      ok(txt.includes("XIRR") && txt.includes("Thesis"), name + ": side panel opens with XIRR and thesis");
      await page.screenshot({ path: "smoke-output/" + name + "-panel.png" });
      await page.getByRole("button", { name: "Close", exact: true }).click();
      ok(await page.locator("#mx2-panel").isHidden(), name + ": side panel closes");
    } else ok(false, name + ": no holdings rows to open the side panel");
    await page.getByRole("button", { name: "Overview", exact: true }).click();
    await page.screenshot({ path: "smoke-output/" + name + "-overview.png", fullPage: true });
    await page.close();
  }
  await browser.close();
  if (errs.length) { console.log("Console errors:"); errs.forEach((e) => console.log("  " + e)); bad += errs.length; }
  return bad;
}

// ---------- entry point ----------
// node test/run.mjs                      unit tests only (no internet)
// node test/run.mjs live <site>          live data check
// node test/run.mjs browser <site>       browser test
// node test/run.mjs all <site>           everything, report in smoke-output/batch-a-report.txt
const mode = process.argv[2] || "unit", site = (process.argv[3] || "https://dalallens.juinaturals.com").replace(/\/$/, "");
let total = fails;
if (mode === "live" || mode === "all") { console.log("\n== live data =="); total += await liveChecks(site); }
if (mode === "browser" || mode === "all") { console.log("\n== browser =="); total += await browserChecks(site); }
const report = "Test run " + new Date().toISOString() + " mode=" + mode + " site=" + site + "\nFailures: " + total + "\n";
if (mode !== "unit") { const { mkdirSync, writeFileSync } = await import("node:fs"); mkdirSync("smoke-output", { recursive: true }); writeFileSync("smoke-output/batch-a-report.txt", report); }
console.log(total ? "\n" + total + " check(s) failed." : "\nALL PASS");
console.log("Report: smoke-output/batch-a-report.txt" + (mode === "unit" ? " (not written for unit-only runs)" : ""));
process.exit(total ? 1 : 0);
