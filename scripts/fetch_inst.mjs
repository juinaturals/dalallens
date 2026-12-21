// Nightly institutional, insider and surveillance data -> public/inst/*.json (run by .github/workflows/inst-data.yml).
//   flows.json    FII / DII cash-market net flows, one row a day, last ~260 days
//   deals.json    bulk and block deals, last 90 days
//   insider.json  insider (SEBI PIT) disclosures, last 120 days
//   pledge.json   promoter pledge per stock (latest)
//   surv.json     ASM and GSM lists and trade-for-trade series
//   status.json   what each source did tonight: ok, HTTP status, rows read, rows dropped, the URL that worked
// Every feed tries its sources in order. A feed that fails keeps its previous file and says so in status.json; nothing is invented.
// Needs internet access to nseindia.com. Usage: node scripts/fetch_inst.mjs
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { parseDealsCsv, parseDealsJson, parseFiiDii, mergeFlows, parsePit, parseSurvList, seriesFlags, parsePledge } from "../public/inst-parse.mjs";

const OUT = new URL("../public/inst/", import.meta.url);
mkdirSync(OUT, { recursive: true });
const read = (f, d) => { try { return existsSync(new URL(f, OUT)) ? JSON.parse(readFileSync(new URL(f, OUT), "utf8")) : d; } catch (e) { return d; } };
const write = (f, o) => writeFileSync(new URL(f, OUT), JSON.stringify(o));
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const p2 = (n) => String(n).padStart(2, "0");
const now = new Date(Date.now() + 19800000), today = now.toISOString().slice(0, 10);
const dmy = (d) => p2(d.getUTCDate()) + "-" + p2(d.getUTCMonth() + 1) + "-" + d.getUTCFullYear();

let cookie = "";
async function warm() {
  try {
    const r = await fetch("https://www.nseindia.com/", { headers: { "user-agent": UA, accept: "text/html" }, signal: AbortSignal.timeout(25000) });
    const sc = typeof r.headers.getSetCookie === "function" ? r.headers.getSetCookie() : [];
    cookie = sc.map((c) => c.split(";")[0]).join("; ");
  } catch (e) { cookie = ""; }
}
async function get(url, asText) {
  let last = { ok: false, status: 0, error: "not tried" };
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: { "user-agent": UA, accept: asText ? "text/csv,*/*" : "application/json,text/plain,*/*", "accept-language": "en-US,en;q=0.9", referer: "https://www.nseindia.com/", ...(cookie ? { cookie } : {}) }, signal: AbortSignal.timeout(30000) });
      const body = await r.text();
      if (r.ok) return { ok: true, status: r.status, body };
      last = { ok: false, status: r.status, error: "HTTP " + r.status };
      if (r.status === 401 || r.status === 403) await warm();
    } catch (e) { last = { ok: false, status: 0, error: String((e && e.message) || e).slice(0, 120) }; }
    await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
  }
  return last;
}

const status = { at: new Date().toISOString(), feeds: {} };
// run one feed: sources = [{ url, text, parse(body) -> { count, data, dropped } }]
async function feed(name, sources, onData) {
  const tried = [];
  for (const s of sources) {
    const r = await get(s.url, s.text);
    if (!r.ok) { tried.push({ url: s.url, ok: false, status: r.status, error: r.error }); continue; }
    try {
      const out = s.parse(r.body);
      if (!out || !out.count) { tried.push({ url: s.url, ok: false, status: r.status, error: "answer had no usable rows" + (out && out.dropped ? " (" + out.dropped + " dropped)" : "") }); continue; }
      onData(out);
      status.feeds[name] = { ok: true, url: s.url, rows: out.count, dropped: out.dropped || 0, tried };
      console.log(name + ": ok, " + out.count + " rows from " + s.url);
      return;
    } catch (e) { tried.push({ url: s.url, ok: false, status: r.status, error: "could not read the answer: " + String((e && e.message) || e).slice(0, 100) }); }
  }
  status.feeds[name] = { ok: false, tried };
  console.log(name + ": FAILED", JSON.stringify(tried.map((t) => t.url.split("/").slice(2, 6).join("/") + " " + (t.error || t.status))));
}
const json = (f) => (b) => f(JSON.parse(b));

await warm();
const A = "https://nsearchives.nseindia.com/content/equities/", W = "https://www.nseindia.com/api/";

// FII / DII
await feed("flows", [{ url: W + "fiidiiTradeReact", parse: json((j) => { const r = parseFiiDii(j); return { count: r.rows.length, data: r.rows, dropped: r.dropped }; }) }], (o) => {
  write("flows.json", { at: status.at, unit: "₹ crore", rows: mergeFlows(read("flows.json", {}).rows, o.data) });
});

// Bulk and block deals: the archive CSVs first (the same host the bhavcopy comes from), then the JSON snapshot.
const keep = (rows, days) => { const from = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10); return rows.filter((x) => x.date >= from); };
const dealKey = (x) => [x.date, x.sym, x.client, x.side, x.qty, x.kind].join("|");
const got = [];
const dealsDone = () => { const old = read("deals.json", {}).rows || [], m = new Map(); for (const x of [...old, ...got]) m.set(dealKey(x), x); write("deals.json", { at: status.at, rows: keep([...m.values()], 90).sort((a, b) => b.date.localeCompare(a.date)) }); };
await feed("deals_bulk", [{ url: A + "bulk.csv", text: true, parse: (b) => { const r = parseDealsCsv(b, "bulk"); return { count: r.rows.length, data: r.rows, dropped: r.dropped }; } }], (o) => got.push(...o.data));
await feed("deals_block", [{ url: A + "block.csv", text: true, parse: (b) => { const r = parseDealsCsv(b, "block"); return { count: r.rows.length, data: r.rows, dropped: r.dropped }; } }], (o) => got.push(...o.data));
if (!got.length) await feed("deals_json", [{ url: W + "snapshot-capital-market-largedeal", parse: json((j) => { const r = parseDealsJson(j); return { count: r.rows.length, data: r.rows, dropped: r.dropped }; }) }], (o) => got.push(...o.data));
if (got.length) dealsDone();

// Insider trading disclosures, last 30 days (merged into a 120-day window)
{
  const from = new Date(Date.now() - 30 * 864e5);
  await feed("insider", [{ url: W + "corporates-pit?index=equities&from_date=" + dmy(from) + "&to_date=" + dmy(now), parse: json((j) => { const r = parsePit(j); return { count: r.rows.length, data: r.rows, dropped: r.dropped }; }) }], (o) => {
    const old = read("insider.json", {}).rows || [], m = new Map();
    for (const x of [...old, ...o.data]) m.set([x.date, x.sym, x.person, x.type, x.qty].join("|"), x);
    write("insider.json", { at: status.at, rows: keep([...m.values()], 120).sort((a, b) => b.date.localeCompare(a.date)) });
  });
}

// Promoter pledge
await feed("pledge", [{ url: W + "corporate-pledgedata?index=equities", parse: json((j) => { const r = parsePledge(j); return { count: r.count, data: r.map, dropped: r.dropped }; }) }], (o) => write("pledge.json", { at: status.at, map: o.data }));

// Surveillance: ASM, GSM and trade-for-trade series
{
  const surv = read("surv.json", { asm: {}, gsm: {}, series: {} }); let any = false;
  await feed("asm", [{ url: W + "reportASM", parse: json((j) => { const r = parseSurvList(j, "asm"); return { count: r.count, data: r.map, dropped: r.dropped }; }) }], (o) => { surv.asm = o.data; any = true; });
  await feed("gsm", [{ url: W + "reportGSM", parse: json((j) => { const r = parseSurvList(j, "gsm"); return { count: r.count, data: r.map, dropped: r.dropped }; }) }], (o) => { surv.gsm = o.data; any = true; });
  // the series file the Worker already uses; walk back over the last week for the latest trading day
  let ser = null;
  for (let k = 0; k < 8 && !ser; k++) {
    const d = new Date(now.getTime() - k * 864e5), w = d.getUTCDay(); if (w === 0 || w === 6) continue;
    const u = "https://nsearchives.nseindia.com/products/content/sec_bhavdata_full_" + p2(d.getUTCDate()) + p2(d.getUTCMonth() + 1) + d.getUTCFullYear() + ".csv";
    const r = await get(u, true);
    if (r.ok) { const m = seriesFlags(r.body); if (Object.keys(m).length) { ser = { date: d.toISOString().slice(0, 10), map: m, url: u }; } }
  }
  if (ser) { surv.series = ser.map; surv.seriesDate = ser.date; any = true; status.feeds.series = { ok: true, url: ser.url, rows: Object.keys(ser.map).length, tried: [] }; console.log("series: ok " + Object.keys(ser.map).length); }
  else status.feeds.series = { ok: false, tried: [{ url: "sec_bhavdata_full", ok: false, error: "no usable bhavcopy in the last 8 days" }] };
  if (any) write("surv.json", { ...surv, at: status.at });
}

// keep the previous status for feeds that worked earlier, so the portal can say "last worked on ..."
const prev = read("status.json", { feeds: {} });
for (const [k, v] of Object.entries(status.feeds)) v.lastOk = v.ok ? status.at : (prev.feeds[k] && prev.feeds[k].lastOk) || null;
write("status.json", status);
const bad = Object.entries(status.feeds).filter(([, v]) => !v.ok).map(([k]) => k);
console.log(bad.length ? "Feeds that did not work tonight: " + bad.join(", ") : "All feeds worked.");
