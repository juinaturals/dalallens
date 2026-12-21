// Saves NSE's end-of-day file for every session since the packed price history ends, one small file per day (history/daily/YYYY-MM-DD.json.gz),
// and rebuilds public/deliv.json (delivery % per stock, last 20 sessions). Run nightly by .github/workflows/bhav-daily.yml.
//   node scripts/fetch_bhav_daily.mjs            catch up to the latest published session
// It stops at the first session it cannot get, never skips one: a missing session would make the next day's change look like a split.
// If NSE was shut on a weekday that is not in public/holidays.json, add the date there and run again.
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";
import vm from "node:vm";
import { parseBhav, parseIndexClose, loadDays, dayToDate, dateToDay } from "./lib/tail.mjs";

const ROOT = new URL("../", import.meta.url), DIR = new URL("history/daily/", ROOT);
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const MAX_PER_RUN = 160, GIVE_UP = 3, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const p2 = (n) => String(n).padStart(2, "0");
const ddmmyyyy = (iso) => iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4);
export const bhavUrl = (iso) => "https://nsearchives.nseindia.com/products/content/sec_bhavdata_full_" + ddmmyyyy(iso) + ".csv";
export const indexUrl = (iso) => "https://nsearchives.nseindia.com/content/indices/ind_close_all_" + ddmmyyyy(iso) + ".csv";

// delivery % table for the portal: { at, dates, rows: { SYM: [pct or null per date] } }
export function buildDeliv(days, keep = 20) {
  const d = days.slice(-keep), rows = {};
  d.forEach((day, i) => { for (const r of day.rows) { if (r[9] == null) continue; (rows[r[0]] = rows[r[0]] || new Array(d.length).fill(null))[i] = Math.round(r[9] * 10) / 10; } });
  return { at: new Date().toISOString(), dates: d.map((x) => x.date), rows };
}

async function lastPackedDate() {
  const sandbox = { module: { exports: {} }, Blob, Response, DecompressionStream, Uint8Array, console }; sandbox.globalThis = sandbox;
  vm.runInNewContext(readFileSync(new URL("public/history-codec.js", ROOT), "utf8"), sandbox);
  const bars = await sandbox.module.exports.decodeHistory(readFileSync(new URL("packed/prices/I/IDX_NSEI.bin", ROOT)));
  return dayToDate(Math.floor(bars[bars.length - 1].d / 86400));
}

let noReply = 0;
async function get(url) {
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetch(url, { headers: { "user-agent": UA, accept: "text/csv,*/*", referer: "https://www.nseindia.com/" }, signal: AbortSignal.timeout(20000) });
      noReply = 0;
      return { status: r.status, text: r.ok ? await r.text() : "" };
    } catch (e) { if (++noReply >= GIVE_UP) return { status: 0, text: "", dead: true, error: String(e.message || e).slice(0, 100) }; await sleep(2000); }
  }
  return { status: 0, text: "", error: "no reply" };
}

async function main() {
  mkdirSync(DIR, { recursive: true });
  const hol = new Set((JSON.parse(readFileSync(new URL("public/holidays.json", ROOT), "utf8")).dates || []).map((x) => (typeof x === "string" ? x : x.date)));
  const have = readdirSync(DIR).filter((n) => /^\d{4}-\d{2}-\d{2}\.json\.gz$/.test(n)).map((n) => n.slice(0, 10)).sort();
  const from = have.length ? have[have.length - 1] : await lastPackedDate();
  const nowIst = new Date(Date.now() + 19800000), today = nowIst.toISOString().slice(0, 10);
  const status = { at: new Date().toISOString(), from, saved: [], stoppedAt: "", note: "" };
  let day = dateToDay(from) + 1, n = 0;
  while (dayToDate(day) <= today && n < MAX_PER_RUN) {
    const iso = dayToDate(day), dow = new Date(iso + "T00:00:00Z").getUTCDay(); day++;
    if (dow === 0 || dow === 6 || hol.has(iso)) continue;
    const r = await get(bhavUrl(iso));
    const bhav = r.status === 200 ? parseBhav(r.text) : null;
    if (!bhav || bhav.date !== iso) {
      const recent = dateToDay(today) - dateToDay(iso) <= 1;
      status.stoppedAt = iso;
      status.note = r.dead ? "NSE gave no reply: " + r.error : recent ? "The file for " + iso + " is not published yet. It will be picked up on the next run." : "No file for " + iso + " (HTTP " + r.status + "). If NSE was closed that day, add it to public/holidays.json.";
      break;
    }
    const idx = await get(indexUrl(iso)), nifty = idx.status === 200 ? parseIndexClose(idx.text) : null;
    writeFileSync(new URL(iso + ".json.gz", DIR), gzipSync(JSON.stringify({ date: iso, rows: bhav.rows, idx: nifty ? { nifty } : null })));
    status.saved.push(iso + (nifty ? "" : " (no index)")); n++;
    await sleep(800);
  }
  const days = loadDays(DIR);
  if (days.length) writeFileSync(new URL("public/deliv.json", ROOT), JSON.stringify(buildDeliv(days)));
  status.last = days.length ? days[days.length - 1].date : from; status.sessions = days.length;
  writeFileSync(new URL("public/bhav-status.json", ROOT), JSON.stringify(status));
  console.log("saved", status.saved.length, "sessions; last", status.last, status.note ? "| " + status.note : "");
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((e) => { console.error(e); process.exit(1); });
