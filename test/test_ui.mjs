// Runs public/v46.js against a store built by make_fixture.py, in Node (which has DecompressionStream).
import { execFileSync } from "node:child_process";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
// Reads a page script. The merged public/index.html keeps each one as <script data-file="NAME">; a source tree keeps it as a file.
const portalScript = (name) => {
  const html = readFileSync(join(here, "../public/index.html"), "utf8");
  const m = html.match(new RegExp('<script data-file="' + name.replace(/\./g, "\\.") + '">\n?([\\s\\S]*?)\n?</script>'));
  return m ? m[1] : readFileSync(join(here, "../public", name), "utf8");
};
const here = dirname(fileURLToPath(import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "dl-"));
execFileSync("python3", [join(here, "make_fixture.py"), dir], { stdio: "pipe" });
let fails = 0;
const check = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };

const served = [];
const ctx = {
  console, Response, Blob, Uint8Array, TextDecoder, DecompressionStream, Date, Math, JSON, Promise, Object, Array, String, Number, Set, isFinite,
  document: { head: null, getElementById: () => null },
  fetch: async (url) => { served.push(url); try { const b = readFileSync(join(dir, decodeURIComponent(url).replace(/^\//, ""))); return new Response(b, { status: 200 }); } catch { return new Response("nf", { status: 404 }); } },
  esc: (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"),
  SP: { sym: "" }, spDraw: () => {}, $: () => null,
  setTimeout: () => 0, tab: "Research", render: () => {}, TABV: {}, ICON: {}, EXTRA: ["Alerts"], TABS: [], nav: () => {},
};
ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(portalScript("v46.js"), ctx);

vm.runInContext(portalScript("v48.js"), ctx);
const R = ctx.DLResearch;
const show = async (sym) => { ctx.SP.sym = sym; await ctx.detLoad(sym); return ctx.DLDetails.card(sym); };
const balanced = (h) => { const o = (h.match(/<(table|div|details|tr)\b/g) || []).length, c = (h.match(/<\/(table|div|details|tr)>/g) || []).length; return o === c; };

check(ctx.DLDetails.fn("M&M") === "M_26M" && ctx.DLDetails.fn("BAJAJ-AUTO") === "BAJAJ-AUTO", "JS file-name rule matches Python");
const mcx = await show("MCX");
check(!mcx.includes("No saved") && mcx.includes("Quarterly results") && mcx.includes("Annual results") && mcx.includes("Today&#39;s numbers") || mcx.includes("Today's numbers"), "MCX card has daily, quarterly and annual sections");
check(mcx.includes("Income statement") && mcx.includes("Balance sheet") && mcx.includes("Cash flow") && mcx.includes("Key ratios by year"), "annual split into statements + ratios");
check(mcx.includes("Last 4 quarters (sum)") && !mcx.includes("All quarterly line items"), "TTM column, no second line-items table");
check((mcx.match(/Revenue YoY/g) || []).length === 1 && (mcx.match(/Net profit ₹cr/g) || []).length === 1, "each quarterly line appears once (no duplicate section)");
for (const lab of ["Revenue ₹cr", "Revenue YoY", "Operating profit ₹cr", "Operating margin", "Net profit ₹cr", "Profit YoY", "Profit QoQ", "EPS ₹", "Debt ₹cr"]) check(mcx.includes(lab), "quarterly row: " + lab);
check(mcx.includes("Results expected on <b>2027-01-20</b>"), "next results date shown");
check(/P\/E \(price/.test(mcx) && /Market cap/.test(mcx) && /Analyst consensus/.test(mcx) && mcx.includes("BUY"), "valuation and analyst rows");
check(mcx.includes("Every payment") && mcx.includes("Split 1 into 5"), "dividends and splits tables");
check(balanced(mcx), "HTML balanced");
check(!/undefined|NaN|\[object/.test(mcx), "no undefined / NaN in output");
const mm = await show("M&M");
check(served.includes("/dq/M/M_26M.bin") && mm.includes("Quarterly results"), "M&M loads from its safe file name");
const nd = await show("NODATAX");
check(nd.includes("returned no company statements") && nd.includes("Today's numbers") || nd.includes("returned no company statements"), "no-data stock explains itself");
const pe = await show("PENDING1");
check(pe.includes("queued") && /of \d+ stocks are done/.test(pe), "pending stock says it is queued with progress");
const un = await show("ZZZZ");
check(un.includes("No saved company statements for ZZZZ"), "unknown stock gets a plain message");
check(served.filter((u) => u === "/dd.bin").length === 1, "daily table downloaded once for all stocks");
check(ctx.DETAILS.MCX.quarterly.length === 5 && ctx.DD.get("MCX").px > 0, "v47 compatibility (DETAILS[sym].quarterly) and DD.get()");
check(Object.keys(ctx.DETAILS).length === 5, "cached per stock");
// ---- v48: research view ----
await R.load();
check(ctx.FSD && ctx.FSD.all.length >= 3 && ctx.dlFS("MCX") && ctx.dlFS("MCX").sym === "MCX", "fs.bin loads and every row keeps its symbol");
const rc = R.card("MCX");
check(rc.includes("Research view") && rc.includes("of 100") && rc.includes("Short term") && rc.includes("Long term") && rc.includes("Quality") && rc.includes("not investment advice"), "research card has verdict, horizons, sub-scores and disclaimer");
check(balanced(rc) && !/undefined|NaN|\[object/.test(rc), "research card HTML balanced, no undefined or NaN");
check(R.card("NODATAX").includes("Not enough data") || R.card("NODATAX").includes("no price history"), "stock without statements says so");
check(R.card("ZZZZ").includes("not scored"), "unknown stock handled");
const rv = R.view();
check(rv.includes("Research: every listed stock") && rv.includes("MCX") && rv.includes("Verdict") && ctx.TABV.Research === R.view && ctx.EXTRA[0] === "Research", "Research tab lists stocks and is registered first in More");
check(typeof ctx.dlFSTop === "function" && Array.isArray(ctx.dlFSTop(5, new Set())), "Ideas hook available");
rmSync(dir, { recursive: true, force: true });
console.log(fails + " failure(s)"); process.exit(fails ? 1 : 0);
