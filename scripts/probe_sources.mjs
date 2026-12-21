// Source probe (v8). Checks which NSE and other data sources answer from the GitHub runner, and whether the answer has the expected shape.
// It also reads NSE's report-index pages and prints the links to insider-trading and pledge pages, so they can be wired into the nightly job.
// Results go to the log and to public/inst/probe.json. Run from the Actions tab ("Source probe"). Nothing is stored beyond status and a short sample.
import { writeFileSync, mkdirSync } from "node:fs";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const TIMEOUT = 15000;
const NSE_IN = "https://www.nseindia.in", NSE_COM = "https://www.nseindia.com";

// Each check: name, url, expected shape ("json" | "csv" | "html" | "any"), whether to send the NSE cookie
const CHECKS = [
  { name: "NSE homepage (cookie)", url: NSE_IN + "/", want: "html", nse: true, warm: true },
  { name: "NSE FII/DII API (.in)", url: NSE_IN + "/api/fiidiiTradeReact", want: "json", nse: true },
  { name: "NSE FII/DII API (.com)", url: NSE_COM + "/api/fiidiiTradeReact", want: "json", nse: true },
  { name: "NSE bulk deals CSV", url: "https://nsearchives.nseindia.com/content/equities/bulk.csv", want: "csv", nse: true },
  { name: "NSE block deals CSV", url: "https://nsearchives.nseindia.com/content/equities/block.csv", want: "csv", nse: true },
  { name: "NSE ASM list (.in)", url: NSE_IN + "/api/reportASM", want: "json", nse: true },
  { name: "NSE insider trades (.in)", url: NSE_IN + "/api/corporates-pit?index=equities&from_date=01-12-2026&to_date=21-12-2026", want: "json", nse: true },
  { name: "NSE pledge data (.in)", url: NSE_IN + "/api/corporate-pledgedata?index=equities", want: "json", nse: true },
  { name: "NSDL FPI reports page", url: "https://www.fpi.nsdl.co.in/Reports/Latest.aspx", want: "html" },
  { name: "SEBI", url: "https://www.sebi.gov.in/", want: "html" },
  { name: "Zerodha Kite API host", url: "https://api.kite.trade/", want: "json" },
  { name: "Yahoo Finance (RELIANCE)", url: "https://query1.finance.yahoo.com/v8/finance/chart/RELIANCE.NS?range=5d&interval=1d", want: "json" },
];
// NSE pages that list other NSE reports; the probe reads them and prints links that look like insider, pledge or shareholding reports
const INDEX_PAGES = [NSE_IN + "/all-reports", NSE_IN + "/companies-listing/corporate-filings-annual-reports"];
const LINK_WORDS = /insider|pit-|pit$|pledge|shareholding/i;
// Report pages that load their data from an API in the browser; the probe reads their scripts to find that API path
const DATA_PAGES = [NSE_IN + "/companies-listing/corporate-filings-insider-trading", NSE_IN + "/companies-listing/corporate-filings-pledged-data"];

let cookie = "";
const rows = [];
const shape = (body, want, ok) => {
  if (!ok) return false;
  const html = /^\s*<(!doctype|html)/i.test(body) || /<html/i.test(body.slice(0, 400));
  if (want === "html") return html;
  if (want === "json") return !html && /^\s*[\[{]/.test(body);
  if (want === "csv") return !html && body.includes(",");
  return true;
};

async function fetchText(url, headers = {}) {
  const r = await fetch(url, { headers: { "user-agent": UA, accept: "*/*", "accept-language": "en-US,en;q=0.9", ...headers }, redirect: "follow", signal: AbortSignal.timeout(TIMEOUT) });
  return { r, body: await r.text() };
}

// Session warm-up: NSE's API needs the cookie set by its homepage
try {
  const { r } = await fetchText(NSE_IN + "/", { referer: NSE_IN + "/" });
  cookie = (typeof r.headers.getSetCookie === "function" ? r.headers.getSetCookie() : []).map((c) => c.split(";")[0]).join("; ");
  console.log(`session cookie: ${cookie ? "received" : "not received"}`);
} catch (e) { console.log("session warm-up failed: " + String((e && e.message) || e).slice(0, 80)); }

for (const c of CHECKS) {
  const t0 = Date.now();
  const headers = c.nse ? { referer: NSE_IN + "/", ...(cookie ? { cookie } : {}) } : {};
  try {
    const { r, body } = await fetchText(c.url, headers);
    const ok = r.status < 400 && shape(body, c.want, true);
    const note = ok ? "" : (/<html/i.test(body.slice(0, 400)) ? "HTML page instead of data (block or error page)" : "unexpected body");
    rows.push({ name: c.name, status: r.status, ms: Date.now() - t0, finalUrl: r.url, bytes: body.length, dataLooksRight: ok, note, sample: body.slice(0, 200) });
    console.log(`${ok ? "OK  " : "NO  "} ${c.name}: HTTP ${r.status}, ${body.length} bytes, ${Date.now() - t0} ms${note ? " (" + note + ")" : ""}`);
  } catch (e) {
    const msg = String((e && e.message) || e).slice(0, 80);
    rows.push({ name: c.name, status: 0, ms: Date.now() - t0, dataLooksRight: false, note: "no reply: " + msg });
    console.log(`NO   ${c.name}: no reply (${msg}), ${Date.now() - t0} ms`);
  }
}

// Discover report links from NSE index pages
const found = new Set();
for (const page of INDEX_PAGES) {
  try {
    const { body } = await fetchText(page, { referer: NSE_IN + "/", ...(cookie ? { cookie } : {}) });
    for (const m of body.matchAll(/href="([^"]+)"/gi)) {
      const h = m[1];
      if (!LINK_WORDS.test(h)) continue;
      found.add(h.startsWith("http") ? h : NSE_IN + (h.startsWith("/") ? "" : "/") + h);
    }
    console.log(`index page ${page}: read`);
  } catch (e) { console.log(`index page ${page}: no reply (${String((e && e.message) || e).slice(0, 60)})`); }
}
const links = [...found].sort();
console.log(`\nRelevant report links (${links.length}):`);
for (const l of links) console.log("  " + l);

// Read each data page and the scripts it loads; collect the API paths they call
const apiPaths = new Set();
const codeSamples = [];
for (const page of DATA_PAGES) {
  try {
    const { body } = await fetchText(page, { referer: NSE_IN + "/", ...(cookie ? { cookie } : {}) });
    const scripts = [...body.matchAll(/<script[^>]+src="([^"]+)"/gi)].map((m) => m[1]).map((u) => (u.startsWith("http") ? u : NSE_IN + u)).slice(0, 25);
    const texts = [body];
    for (const src of scripts) {
      try { const { body: js } = await fetchText(src, { referer: page, ...(cookie ? { cookie } : {}) }); texts.push(js); } catch (e) { /* skip */ }
    }
    for (const t of texts) for (const m of t.matchAll(/["'`](\/?api\/[A-Za-z0-9_\-\/]+)/g)) {
      if (/pit|insider|pledge|corporate/i.test(m[1])) apiPaths.add(m[1].startsWith("/") ? m[1] : "/" + m[1]);
      // keep the code around the insider, pledge and SAST calls, so the parameters they send are visible
      if (/pit|pledge|sast/i.test(m[1]) && codeSamples.length < 8) {
        const snip = t.slice(Math.max(0, m.index - 100), m.index + 220).replace(/\s+/g, " ");
        if (!codeSamples.includes(snip)) codeSamples.push(snip);
      }
    }
    console.log(`data page ${page}: read ${texts.length} files`);
  } catch (e) { console.log(`data page ${page}: no reply (${String((e && e.message) || e).slice(0, 60)})`); }
}
const api = [...apiPaths].sort();
console.log(`\nCode around the insider, pledge and SAST calls (${codeSamples.length}):`);
for (const c of codeSamples) console.log("  ..." + c + "...");

// Try the candidate endpoints the pages use, with the session cookie, and report the shape of each answer
const today = new Date(Date.now() + 19800000), ago = new Date(today.getTime() - 30 * 864e5);
const dmy = (d) => String(d.getUTCDate()).padStart(2, "0") + "-" + String(d.getUTCMonth() + 1).padStart(2, "0") + "-" + d.getUTCFullYear();
const CANDIDATES = [
  "/api/corporates-pit?index=equities&from_date=" + dmy(ago) + "&to_date=" + dmy(today),
  "/api/corporates-pit-gg?index=equities&from_date=" + dmy(ago) + "&to_date=" + dmy(today),
  "/api/corporate-IT-PIT-Annual?index=equities",
  "/api/corporate-pledgedata?index=equities",
  "/api/corporate-pledge-holding?index=equities",
  "/api/corporate-pledgedata-sast3132?index=equities",
  "/api/corporate-sast-reg29?index=equities",
];
console.log("\nCandidate endpoints (with session cookie):");
for (const path of CANDIDATES) {
  const t0 = Date.now();
  try {
    const { r, body } = await fetchText(NSE_IN + path, { referer: NSE_IN + "/", ...(cookie ? { cookie } : {}) });
    const hasRows = /"data"\s*:\s*\[\s*\{/.test(body) || (body.trim().startsWith("[") && body.trim().length > 4);
    console.log(`  ${hasRows ? "ROWS" : "    "} HTTP ${r.status}, ${body.length} bytes, ${Date.now() - t0} ms  ${path.split("?")[0]}  sample: ${body.slice(0, 90).replace(/\s+/g, " ")}`);
  } catch (e) { console.log(`  NO   no reply, ${Date.now() - t0} ms  ${path.split("?")[0]} (${String((e && e.message) || e).slice(0, 50)})`); }
}
console.log(`\nAPI paths the insider and pledge pages call (${api.length}):`);
for (const a of api) console.log("  " + a);

mkdirSync(new URL("../public/inst/", import.meta.url), { recursive: true });
writeFileSync(new URL("../public/inst/probe.json", import.meta.url), JSON.stringify({ at: new Date().toISOString(), results: rows, relevantLinks: links, apiPaths: api }, null, 1));
