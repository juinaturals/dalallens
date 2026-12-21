// Connectivity probe (v5). Adds the nseindia.in domain (NSE homepage now redirects there) and the links found on NSDL FPI pages. Same checks as v3, plus the first 600 characters of each body (saved to probe.json) so the page structure can be read. For each source it follows redirects and reports the FINAL status, content type and size,
// and whether the body looks like the data (JSON or CSV) rather than a block or redirect page.
// NSE needs a cookie from its homepage first, so that is fetched before the NSE data endpoints. Writes public/inst/probe.json.
import { writeFileSync, mkdirSync } from "node:fs";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const SITES = [
  { name: "NSE homepage (cookie warm-up)", url: "https://www.nseindia.com/", nse: true, want: "html" },
  { name: "NSE FII/DII API", url: "https://www.nseindia.com/api/fiidiiTradeReact", nse: true, want: "json" },
  { name: "NSE FII/DII API on nseindia.in", url: "https://www.nseindia.in/api/fiidiiTradeReact", nse: true, want: "json" },
  { name: "NSE bulk deals CSV", url: "https://nsearchives.nseindia.com/content/equities/bulk.csv", nse: true, want: "csv" },
  { name: "NSE bhavcopy (a real trading day)", url: "https://nsearchives.nseindia.com/products/content/sec_bhavdata_full_18122026.csv", nse: true, want: "csv" },
  { name: "BSE API", url: "https://api.bseindia.com/BseIndiaAPI/api/ListofScripData/w?Group=&Scripcode=&industry=&segment=Equity&status=Active", want: "json" },
  { name: "NSDL FPI", url: "https://www.fpi.nsdl.co.in/", want: "html" },
  { name: "NSDL FPI reports page", url: "https://www.fpi.nsdl.co.in/Reports/Latest.aspx", want: "html" },
  { name: "SEBI", url: "https://www.sebi.gov.in/", want: "html" },
  { name: "Zerodha Kite API host", url: "https://api.kite.trade/", want: "any" },
  { name: "Yahoo Finance", url: "https://query1.finance.yahoo.com/v8/finance/chart/RELIANCE.NS?range=5d&interval=1d", want: "json" },
];
let cookie = "";
const results = [];
for (const s of SITES) {
  const t0 = Date.now();
  const headers = { "user-agent": UA, accept: "*/*", "accept-language": "en-US,en;q=0.9", referer: "https://www.nseindia.com/", ...(s.nse && cookie ? { cookie } : {}) };
  try {
    const r = await fetch(s.url, { headers, redirect: "follow", signal: AbortSignal.timeout(20000) });
    const body = await r.text();
    if (s.name.startsWith("NSE homepage")) cookie = (typeof r.headers.getSetCookie === "function" ? r.headers.getSetCookie() : []).map((c) => c.split(";")[0]).join("; ");
    const ct = r.headers.get("content-type") || "";
    const looksJson = /^\s*[\[{]/.test(body), looksHtml = /^\s*<(!doctype|html)/i.test(body);
    const shape = s.want === "json" ? looksJson : s.want === "html" ? looksHtml : s.want === "csv" ? !looksHtml && body.includes(",") : r.ok;
    const row = { name: s.name, status: r.status, finalUrl: r.url, contentType: ct, bytes: body.length, ms: Date.now() - t0, snippet: body.slice(0, 600), links: looksHtml ? [...new Set([...body.matchAll(/href="([^"]+)"/gi)].map((m) => m[1]).filter((h) => /fpi|report|fii|dii|fiidii|daily|flow|bulk|block|insider|pit|pledge|corporate-filings/i.test(h)))].slice(0, 60) : undefined, dataLooksRight: shape && r.status < 400, note: shape ? "" : (looksHtml ? "got an HTML page, probably a block or error page" : "unexpected body") };
    results.push(row);
    console.log(`${s.name}: HTTP ${r.status}, ${body.length} bytes, ${row.ms} ms, data ${row.dataLooksRight ? "looks right" : "NOT right" + (row.note ? " (" + row.note + ")" : "")}`);
  } catch (e) {
    const row = { name: s.name, status: 0, ms: Date.now() - t0, dataLooksRight: false, note: "no reply: " + String((e && e.message) || e).slice(0, 80) };
    results.push(row);
    console.log(`${s.name}: no reply (${row.note}), ${row.ms} ms`);
  }
}
mkdirSync(new URL("../public/inst/", import.meta.url), { recursive: true });
writeFileSync(new URL("../public/inst/probe.json", import.meta.url), JSON.stringify({ at: new Date().toISOString(), results }, null, 1));
