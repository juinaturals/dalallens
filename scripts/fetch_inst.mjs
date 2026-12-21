// Nightly institutional, insider and surveillance data -> public/inst/*.json (run by .github/workflows/inst-data.yml).
//   flows.json    FII / DII cash-market net flows, one row a day, last ~260 days
//   deals.json    bulk and block deals, last 90 days
//   insider.json  insider (SEBI PIT) disclosures, last 120 days
//   pledge.json   promoter pledge per stock (latest)
//   surv.json     ASM and GSM lists and trade-for-trade series
//   status.json   what each source did tonight: ok, HTTP status, rows read, rows dropped, the URL that worked
// Every feed tries its sources in order. A feed that fails keeps its previous file and says so in status.json; nothing is invented.
// Failure handling: each request gets 15 seconds and two attempts. If NSE gives no reply to three requests in a row
// before any reply arrives (typical when it blocks a cloud runner's IP address), the run stops asking NSE and marks the
// rest as skipped, so a blocked night finishes in minutes instead of running into the workflow's time limit.
// status.json is written even when something throws, so the portal always shows what happened tonight.
// NSE serves the API on nseindia.in (nseindia.com times out from GitHub runners). Each host has its own give-up counter,
// so a blocked archive host does not stop the API feeds. Needs internet access to NSE. Usage: node scripts/fetch_inst.mjs
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { parseDealsCsv, parseDealsJson, parseFiiDii, mergeFlows, parsePit, parseSurvList, seriesFlags, parsePledge } from "../public/inst-parse.mjs";

const OUT = new URL("../public/inst/", import.meta.url);
mkdirSync(OUT, { recursive: true });
const read = (f, d) => { try { return existsSync(new URL(f, OUT)) ? JSON.parse(readFileSync(new URL(f, OUT), "utf8")) : d; } catch (e) { return d; } };
const write = (f, o) => writeFileSync(new URL(f, OUT), JSON.stringify(o));
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const REQUEST_MS = 15000;      // per request
const ATTEMPTS = 2;            // per URL
const GIVE_UP_AFTER = 3;       // consecutive no-reply requests before NSE is treated as unreachable tonight
const p2 = (n) => String(n).padStart(2, "0");
const now = new Date(Date.now() + 19800000), today = now.toISOString().slice(0, 10);
const dmy = (d) => p2(d.getUTCDate()) + "-" + p2(d.getUTCMonth() + 1) + "-" + d.getUTCFullYear();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const status = { at: new Date().toISOString(), feeds: {} };
let cookie = "";
const noReplyInRow = {};            // per host; counts only data requests in a row with no reply
const gaveUpHosts = new Set();      // hosts that stopped answering this run

async function warm() {
  try {
    const r = await fetch("https://www.nseindia.in/", { headers: { "user-agent": UA, accept: "text/html" }, signal: AbortSignal.timeout(REQUEST_MS) });
    const sc = typeof r.headers.getSetCookie === "function" ? r.headers.getSetCookie() : [];
    cookie = sc.map((c) => c.split(";")[0]).join("; ");
  } catch (e) { cookie = ""; }
}

async function get(url, asText) {
  const host = new URL(url).host;
  if (gaveUpHosts.has(host)) return { ok: false, status: 0, error: "skipped: " + host + " gave no reply earlier in this run" };
  let last = { ok: false, status: 0, error: "not tried" };
  for (let i = 0; i < ATTEMPTS; i++) {
    try {
      const r = await fetch(url, { headers: { "user-agent": UA, accept: asText ? "text/csv,*/*" : "application/json,text/plain,*/*", "accept-language": "en-US,en;q=0.9", referer: "https://" + host + "/", ...(cookie && host.endsWith("nseindia.in") ? { cookie } : {}) }, signal: AbortSignal.timeout(REQUEST_MS) });
      noReplyInRow[host] = 0;   // any HTTP answer, even an error status, means the host is reachable
      const body = await r.text();
      if (r.ok) return { ok: true, status: r.status, body };
      last = { ok: false, status: r.status, error: "HTTP " + r.status };
      if (r.status === 401 || r.status === 403) await warm();
    } catch (e) {
      last = { ok: false, status: 0, error: String((e && e.message) || e).slice(0, 120) };
      if ((noReplyInRow[host] = (noReplyInRow[host] || 0) + 1) >= GIVE_UP_AFTER) {
        gaveUpHosts.add(host);
        console.log(host + " gave no reply to " + GIVE_UP_AFTER + " requests in a row; skipping its remaining requests in this run.");
        return { ok: false, status: 0, error: host + " gave no reply (" + last.error + "); remaining requests to it skipped" };
      }
    }
    await sleep(2000 * (i + 1));
  }
  return last;
}

// run one feed: sources = [{ url, text, parse(body) -> { count, data, dropped } }]
async function feed(name, sources, onData) {
  const tried = [];
  for (const s of sources) {
    let r = await get(s.url, s.text);
    if (!r.ok) { tried.push({ url: s.url, ok: false, status: r.status, error: r.error }); continue; }
    let out;
    try { out = s.parse(r.body); } catch (e) { out = null; }
    // NSE sometimes answers with an empty shell ({"data":[]}) when the session is stale. Refresh the session and ask once more.
    if ((!out || !out.count) && s.url.includes("nseindia.in")) {
      await warm();
      const again = await get(s.url, s.text);
      if (again.ok) { r = again; try { out = s.parse(again.body); } catch (e) { out = null; } }
    }
    try {
      if (!out || !out.count) { tried.push({ url: s.url, ok: false, status: r.status, error: "answer had no usable rows" + (out && out.dropped ? " (" + out.dropped + " dropped)" : ""), sample: String(r.body).slice(0, 300) }); continue; }
      onData(out);
      status.feeds[name] = { ok: true, url: s.url, rows: out.count, dropped: out.dropped || 0, tried };
      console.log(name + ": ok, " + out.count + " rows from " + s.url);
      return;
    } catch (e) { tried.push({ url: s.url, ok: false, status: r.status, error: "could not read the answer: " + String((e && e.message) || e).slice(0, 100) }); }
  }
  status.feeds[name] = { ok: false, tried };
  console.log(name + ": FAILED " + JSON.stringify(tried.map((t) => t.url.split("/").slice(2, 6).join("/") + " " + (t.error || t.status))));
}
const json = (f) => (b) => f(JSON.parse(b));

function finish() {
  const prev = read("status.json", { feeds: {} });
  for (const [k, v] of Object.entries(status.feeds)) v.lastOk = v.ok ? status.at : (prev.feeds[k] && prev.feeds[k].lastOk) || null;
  if (gaveUpHosts.size) status.unreachableHosts = [...gaveUpHosts];
  write("status.json", status);
  const bad = Object.entries(status.feeds).filter(([, v]) => !v.ok).map(([k]) => k);
  console.log(bad.length ? "Feeds that did not work tonight: " + bad.join(", ") : "All feeds worked.");
}

const A = "https://nsearchives.nseindia.com/content/equities/", W = "https://www.nseindia.in/api/";
try {
  await warm();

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
  if (got.length) status.feeds.deals_json = { ok: true, skipped: true, tried: [{ url: "not needed", ok: true, error: "not needed: the bulk and block files worked" }] };
  else await feed("deals_json", [{ url: W + "snapshot-capital-market-largedeal", parse: json((j) => { const r = parseDealsJson(j); return { count: r.rows.length, data: r.rows, dropped: r.dropped }; }) }], (o) => got.push(...o.data));
  if (got.length) dealsDone();

  // Insider trading disclosures, last 30 days (merged into a 120-day window)
  {
    const from = new Date(Date.now() - 30 * 864e5);
    // The first request returned an empty shell on the first live run. The alternatives below change one thing at a time (window length, other
    // NSE host, with and without dates) so status.json shows which one NSE answers. The first that returns rows wins.
    const parsePitJ = json((j) => { const r = parsePit(j); return { count: r.rows.length, data: r.rows, dropped: r.dropped }; });
    const win = (days) => dmy(new Date(Date.now() - days * 864e5));
    const pitUrls = [
      W + "corporates-pit?index=equities&from_date=" + dmy(from) + "&to_date=" + dmy(now),
      W + "corporates-pit?index=equities&from_date=" + win(7) + "&to_date=" + dmy(now),
      W + "corporates-pit?index=equities",
      "https://www.nseindia.com/api/corporates-pit?index=equities&from_date=" + dmy(from) + "&to_date=" + dmy(now),
      W + "corporates-pit?from_date=" + dmy(from) + "&to_date=" + dmy(now),
    ];
    await feed("insider", pitUrls.map((url) => ({ url, parse: parsePitJ })), (o) => {
      const old = read("insider.json", {}).rows || [], m = new Map();
      for (const x of [...old, ...o.data]) m.set([x.date, x.sym, x.person, x.type, x.qty].join("|"), x);
      write("insider.json", { at: status.at, rows: keep([...m.values()], 120).sort((a, b) => b.date.localeCompare(a.date)) });
    });
  }

  // Promoter pledge
  {
    const parsePledgeJ = json((j) => { const r = parsePledge(j); return { count: r.count, data: r.map, dropped: r.dropped }; });
    const d30 = dmy(new Date(Date.now() - 30 * 864e5)), d = dmy(now);
    const urls = [
      W + "corporate-pledgedata?index=equities",
      W + "corporate-pledgedata?index=equities&from_date=" + d30 + "&to_date=" + d,
      W + "corporate-pledgedata?index=equities&from_date=" + dmy(new Date(Date.now() - 120 * 864e5)) + "&to_date=" + d,
      "https://www.nseindia.com/api/corporate-pledgedata?index=equities",
      W + "corporate-pledgedata",
    ];
    await feed("pledge", urls.map((url) => ({ url, parse: parsePledgeJ })), (o) => write("pledge.json", { at: status.at, map: o.data }));
  }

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
    else status.feeds.series = { ok: false, tried: [{ url: "sec_bhavdata_full", ok: false, error: gaveUpHosts.has("nsearchives.nseindia.com") ? "skipped: archive host gave no reply earlier in this run" : "no usable bhavcopy in the last 8 days" }] };
    if (any) write("surv.json", { ...surv, at: status.at });
  }
} catch (e) {
  status.crash = String((e && e.stack) || e).slice(0, 500);
  console.log("Fetch stopped early: " + status.crash);
} finally {
  // every feed that did not run tonight is named, so the portal never shows a stale green
  for (const f of ["flows", "deals_bulk", "deals_block", "deals_json", "insider", "pledge", "asm", "gsm", "series"]) if (!status.feeds[f]) status.feeds[f] = { ok: false, tried: [{ url: f, ok: false, error: "not reached: the run stopped early" }] };
  finish();
}
