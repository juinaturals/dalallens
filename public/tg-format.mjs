// Telegram message formats: short, tabled, HTML parse mode. Pure functions (used by the Worker and tests).
// Every dynamic piece of text goes through esc(), because Telegram reads the message as HTML.
// These are reading aids and market moves, not buy or sell instructions.

export const TG_LIMIT = 3900; // Telegram allows 4096 characters; keep a margin

export const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// "3,300" above 1,000, two decimals below. Returns "-" for missing values.
export function fmtPrice(n) {
  if (n == null || !isFinite(n)) return "-";
  return +n >= 1000 ? Math.round(+n).toLocaleString("en-IN") : (+n).toFixed(2);
}

// "+5.2%" with sign; "-" when missing.
export function fmtPct(n, dp = 1) {
  if (n == null || !isFinite(n)) return "-";
  return (+n >= 0 ? "+" : "") + (+n).toFixed(dp) + "%";
}

// A monospace table inside <pre>. cols: [{h: "Stock", a: "l"|"r"}]. rows: arrays of strings (already formatted).
export function table(cols, rows) {
  const cell = (v) => esc(v == null ? "" : v);
  const w = cols.map((c, i) => Math.max(c.h.length, ...rows.map((r) => String(r[i] == null ? "" : r[i]).length)));
  const line = (vals) => vals.map((v, i) => { const s = String(v == null ? "" : v); return cols[i].a === "r" ? s.padStart(w[i]) : s.padEnd(w[i]); }).join("  ").trimEnd();
  const out = [line(cols.map((c) => c.h))];
  for (const r of rows) out.push(line(r));
  return "<pre>" + out.map((l) => cell(l)).join("\n") + "</pre>";
}

function clip(lines, limit = TG_LIMIT) {
  let out = "", n = 0;
  for (const l of lines) { if (out.length + l.length + 1 > limit) { out += "\n…(cut to fit Telegram)"; break; } out += (n++ ? "\n" : "") + l; }
  return out;
}

const hm = (d) => new Date(d).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata", hour12: false });
const siteLink = (site, path = "") => (site ? "\n" + esc(String(site).replace(/\/$/, "") + path) : "");

// ---- sharp moves (intraday, every 5 minutes) ----
// moves: [{s, chp (day %), five (% in the last 5 minutes, or null), price, mine}]
export function sharpMovesMessage({ at, moves, site }) {
  if (!moves || !moves.length) return "";
  const cols = [{ h: "Stock", a: "l" }, { h: "Day", a: "r" }, { h: "5 min", a: "r" }, { h: "Price", a: "r" }];
  const row = (m) => [m.s, fmtPct(m.chp), fmtPct(m.five), fmtPrice(m.price)];
  const mine = moves.filter((m) => m.mine), others = moves.filter((m) => !m.mine);
  const L = ["⚡ <b>Sharp moves</b> · " + hm(at || Date.now()) + " IST"];
  if (mine.length) { L.push("", "<b>Your stocks</b>", table(cols, mine.map(row))); }
  if (others.length) { L.push("", "<b>Market</b>", table(cols, others.slice(0, 8).map(row))); }
  L.push("", "<i>Moves are facts, not advice. Check the chart before acting.</i>" + siteLink(site));
  return clip(L);
}

// ---- end of day: market movers, reversal signals, your holdings ----
// gainers / losers: [{s, chp, price}]; reversals: [{s, side ("bull"|"bear"), sc, price}]; holdings: [{s, price, chp}]
export function endOfDayMessage({ dateText, gainers = [], losers = [], reversals = [], holdings = [], site }) {
  const L = ["📊 <b>DalalLens end of day</b> · " + esc(dateText)];
  const cols = [{ h: "Stock", a: "l" }, { h: "Day", a: "r" }, { h: "Price", a: "r" }];
  if (holdings.length) {
    L.push("", "<b>Your stocks</b>", table(cols, holdings.slice(0, 15).map((h) => [h.s, fmtPct(h.chp), fmtPrice(h.price)])));
  }
  if (gainers.length) L.push("", "<b>Top gainers</b>", table(cols, gainers.slice(0, 5).map((h) => [h.s, fmtPct(h.chp), fmtPrice(h.price)])));
  if (losers.length) L.push("", "<b>Top losers</b>", table(cols, losers.slice(0, 5).map((h) => [h.s, fmtPct(h.chp), fmtPrice(h.price)])));
  if (reversals.length) {
    L.push("", "<b>Reversal signals (nightly scan)</b>", table(
      [{ h: "Stock", a: "l" }, { h: "Side", a: "l" }, { h: "Score", a: "r" }, { h: "Price", a: "r" }],
      reversals.slice(0, 5).map((r) => [r.s, r.side === "bull" ? "bullish" : "bearish", String(r.sc), fmtPrice(r.price)])));
  }
  if (L.length === 1) return "";
  L.push("", "<i>Reading aid, not investment advice.</i>" + siteLink(site));
  return clip(L);
}

// ---- morning news on your stocks ----
// items: [{s, title, src}] (already filtered to your stocks, newest first)
export function newsMessage({ dateText, items = [], site }) {
  if (!items.length) return "";
  const L = ["📰 <b>News on your stocks</b> · " + esc(dateText)];
  const seen = new Map();
  for (const it of items.slice(0, 12)) {
    const n = seen.get(it.s) || 0;
    if (n >= 2) continue; // at most two headlines per stock
    seen.set(it.s, n + 1);
    const t = String(it.title || "").replace(/\s+/g, " ").trim();
    const short = t.length > 110 ? t.slice(0, 107) + "…" : t;
    L.push("• <b>" + esc(it.s) + "</b> " + esc(short) + (it.src ? " <i>(" + esc(it.src) + ")</i>" : ""));
  }
  L.push("", "<i>Headlines are reported, not checked. Not investment advice.</i>" + siteLink(site));
  return clip(L);
}
