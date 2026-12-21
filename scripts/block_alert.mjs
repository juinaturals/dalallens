// Block and bulk deal alerts to Telegram. Runs every 10 minutes during market hours (.github/workflows/block-alert.yml).
// Reads NSE's block.csv and bulk.csv (the files that answer from GitHub runners), keeps today's deals worth at least MIN_CR crore,
// sends each new one once, and remembers what was sent in public/inst/alerted.json. Needs repo secrets TG_TOKEN and TG_CHAT.
// NSE publishes these files during and after the trading day, so an alert arrives within about 10 minutes of publication.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { parseDealsCsv } from "../public/inst-parse.mjs";

const OUT = new URL("../public/inst/", import.meta.url);
mkdirSync(OUT, { recursive: true });
const MIN_CR = Number(process.env.MIN_CR || 10);            // alert threshold in ₹ crore
const TOKEN = process.env.TG_TOKEN || "", CHAT = process.env.TG_CHAT || "";
const MAX_MESSAGES = 15;                                    // above this, send one summary line instead
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const today = new Date(Date.now() + 19800000).toISOString().slice(0, 10);   // IST date
const sentFile = new URL("alerted.json", OUT);
const sent = existsSync(sentFile) ? JSON.parse(readFileSync(sentFile, "utf8")) : {};
const SOURCES = [
  ["block", "https://nsearchives.nseindia.com/content/equities/block.csv"],
  ["bulk", "https://nsearchives.nseindia.com/content/equities/bulk.csv"],
];
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const inr = (n) => "₹" + (n / 1e7).toFixed(1) + " cr";

async function getCsv(url) {
  try {
    const r = await fetch(url, { headers: { "user-agent": UA, accept: "text/csv,*/*", referer: "https://www.nseindia.com/" }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) return { ok: false, error: "HTTP " + r.status };
    return { ok: true, body: await r.text() };
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 80) }; }
}

async function send(text) {
  const r = await fetch("https://api.telegram.org/bot" + TOKEN + "/sendMessage", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: CHAT, text, parse_mode: "HTML", disable_web_page_preview: true }),
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) throw new Error("Telegram answered HTTP " + r.status);
}

const fresh = [], report = {};
for (const [kind, url] of SOURCES) {
  const got = await getCsv(url);
  if (!got.ok) { report[kind] = "could not read: " + got.error; continue; }
  const parsed = parseDealsCsv(got.body, kind);
  const todays = parsed.rows.filter((x) => x.date === today);
  report[kind] = `${parsed.rows.length} rows, ${todays.length} dated ${today}`;
  for (const x of todays) {
    const value = x.qty * (x.price || 0);
    if (value < MIN_CR * 1e7) continue;
    const key = [x.kind, x.date, x.sym, x.client, x.side, x.qty, x.price].join("|");
    if (!sent[key]) fresh.push({ key, x, value });
  }
}
console.log("sources:", JSON.stringify(report), "| new deals at or above ₹" + MIN_CR + " cr:", fresh.length);

if (fresh.length) {
  const lines = fresh.map(({ x, value }) =>
    `${x.side === "BUY" ? "🟢" : "🔴"} <b>${esc(x.sym)}</b> ${esc(x.name)}\n` +
    `${x.side} ${x.qty.toLocaleString("en-IN")} @ ₹${x.price} = ${inr(value)} (${x.kind === "block" ? "block" : "bulk"} deal)\n` +
    `Client: ${esc(x.client)}`);
  const header = `📣 <b>Deal alert, ${today}</b> (≥ ₹${MIN_CR} cr)\n\n`;
  if (!TOKEN || !CHAT) {
    console.log("TG_TOKEN or TG_CHAT not set; not sending. Message would be:\n" + header + lines.join("\n\n"));
  } else {
    const shown = lines.slice(0, MAX_MESSAGES);
    const body = header + shown.join("\n\n") + (lines.length > MAX_MESSAGES ? `\n\n…and ${lines.length - MAX_MESSAGES} more on the portal's Smart money tab.` : "");
    await send(body);
  }
  for (const f of fresh) sent[f.key] = { at: new Date().toISOString() };
}

// Forget keys older than two days so the file stays small
const cutoff = new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10);
for (const k of Object.keys(sent)) { const d = k.split("|")[1]; if (d && d < cutoff) delete sent[k]; }
// Always write the file, even when empty, so the workflow has something to commit.
writeFileSync(sentFile, JSON.stringify(sent));
