// Daily price "tail": NSE's end-of-day file (sec_bhavdata_full) saved day by day in history/daily/, joined onto the packed 10-year history.
// The packed history (packed/prices) was fetched once and ends where its last bar ends; the evidence jobs and the factor lab read it through
// extend() below so they see every session since, without re-fetching ten years.
//
// Corporate actions: the packed prices are adjusted. NSE's own PREV_CLOSE is adjusted for splits and bonus issues, so when a stock's PREV_CLOSE
// differs from the close we hold for the previous session by more than 2%, that gap is a split or bonus (a dividend moves it by far less), and
// every earlier bar is scaled by the same ratio. This needs the daily files to be consecutive sessions, which fetch_bhav_daily.mjs guarantees by
// stopping at the first missing session instead of skipping it.
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { gunzipSync } from "node:zlib";

const DAY = 86400;
const SPLIT_GAP = 0.02;
export const unsafe = (n) => n.replace(/^IDX_/, "^").replace(/_([0-9a-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
export const dateToDay = (iso) => Math.floor(Date.parse(iso + "T00:00:00Z") / 1000 / DAY);
export const dayToDate = (day) => new Date(day * DAY * 1000).toISOString().slice(0, 10);

// ---------- parsing the NSE files ----------
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
export function isoFrom(s) {
  const t = String(s || "").trim(), m = t.match(/^(\d{1,2})[-\/ ]([A-Za-z]{3})[a-z]*[-\/ ](\d{4})$/) || null;
  if (m && MON[m[2].toLowerCase()]) return m[3] + "-" + String(MON[m[2].toLowerCase()]).padStart(2, "0") + "-" + m[1].padStart(2, "0");
  const n = t.match(/^(\d{2})-(\d{2})-(\d{4})$/); if (n) return n[3] + "-" + n[2] + "-" + n[1];
  return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : "";
}
const f = (v) => { const n = parseFloat(String(v == null ? "" : v).replace(/,/g, "")); return Number.isFinite(n) ? n : null; };
const cells = (line) => line.split(",").map((x) => x.trim());

// sec_bhavdata_full_DDMMYYYY.csv -> { date, rows: [[sym, series, prev, o, h, l, c, vol, delQty, delPct], ...] }. Only EQ, BE and BZ series.
export function parseBhav(text) {
  const lines = String(text || "").replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return null;
  const h = cells(lines[0]).map((x) => x.toUpperCase()), ix = (n) => h.indexOf(n);
  const I = { s: ix("SYMBOL"), se: ix("SERIES"), d: ix("DATE1"), pc: ix("PREV_CLOSE"), o: ix("OPEN_PRICE"), h: ix("HIGH_PRICE"), l: ix("LOW_PRICE"), c: ix("CLOSE_PRICE"), v: ix("TTL_TRD_QNTY"), dq: ix("DELIV_QTY"), dp: ix("DELIV_PER") };
  if (I.s < 0 || I.se < 0 || I.c < 0 || I.d < 0) return null;
  const by = new Map(); let date = "";
  for (const line of lines.slice(1)) {
    const c = cells(line), se = (c[I.se] || "").toUpperCase();
    if (!/^(EQ|BE|BZ)$/.test(se)) continue;
    const d = isoFrom(c[I.d]); if (!d) continue; date = date || d; if (d !== date) continue;
    const cl = f(c[I.c]), pc = f(c[I.pc]);
    if (!(cl > 0)) continue;
    const row = [c[I.s].toUpperCase(), se, pc, f(c[I.o]), f(c[I.h]), f(c[I.l]), cl, f(c[I.v]) || 0, I.dq >= 0 ? f(c[I.dq]) : null, I.dp >= 0 ? f(c[I.dp]) : null];
    const old = by.get(row[0]); if (!old || (se === "EQ" && old[1] !== "EQ")) by.set(row[0], row);
  }
  return date && by.size ? { date, rows: [...by.values()] } : null;
}
// ind_close_all_DDMMYYYY.csv -> [o, h, l, c] of the Nifty 50 index, or null
export function parseIndexClose(text) {
  const lines = String(text || "").replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return null;
  const h = cells(lines[0]).map((x) => x.toLowerCase().replace(/[^a-z]/g, "")), ix = (re) => h.findIndex((x) => re.test(x));
  const iN = ix(/^indexname/), iO = ix(/^open/), iH = ix(/^high/), iL = ix(/^low/), iC = ix(/^clos/);
  if (iN < 0 || iC < 0) return null;
  for (const line of lines.slice(1)) {
    const c = cells(line);
    if (/^nifty ?50$/i.test(c[iN] || "")) { const v = [f(c[iO]), f(c[iH]), f(c[iL]), f(c[iC])]; return v[3] > 0 ? v : null; }
  }
  return null;
}

// ---------- reading what is saved ----------
export function loadDays(dir) {
  const d = typeof dir === "string" ? new URL("file://" + dir.replace(/\/?$/, "/")) : dir;
  if (!existsSync(d)) return [];
  return readdirSync(d).filter((n) => /^\d{4}-\d{2}-\d{2}\.json\.gz$/.test(n)).sort().map((n) => JSON.parse(gunzipSync(readFileSync(new URL(n, d))).toString("utf8")));
}
export function makeTail(days) {
  const bySym = new Map(), nifty = [];
  for (const day of days) {
    for (const r of day.rows || []) { let a = bySym.get(r[0]); if (!a) bySym.set(r[0], (a = [])); a.push({ date: day.date, prev: r[2], o: r[3], h: r[4], l: r[5], c: r[6], v: r[7], dq: r[8], dp: r[9] }); }
    if (day.idx && day.idx.nifty) nifty.push({ date: day.date, o: day.idx.nifty[0], h: day.idx.nifty[1], l: day.idx.nifty[2], c: day.idx.nifty[3] });
  }
  return { days: days.map((d) => d.date), bySym, nifty, lastDate: days.length ? days[days.length - 1].date : "" };
}

// ---------- joining ----------
// bars: decoded packed bars [{ d (unix seconds), o, h, l, c, v }], adjusted. Returns a NEW array that also holds every tail session after the
// last packed bar. Never changes the input. A stock with no later sessions comes back unchanged.
export function extend(sym, bars, tail) {
  const rows = tail && tail.bySym && tail.bySym.get(sym);
  if (!rows || !bars || !bars.length) return bars;
  const last = bars[bars.length - 1], lastDay = Math.floor(last.d / DAY), tod = last.d - lastDay * DAY;
  const fresh = rows.filter((r) => dateToDay(r.date) > lastDay);
  if (!fresh.length) return bars;
  let rawPrev = last.c, scale = 1;
  const add = [];
  for (const r of fresh) {
    if (r.prev > 0 && rawPrev > 0) {
      const g = r.prev / rawPrev;
      if (Math.abs(g - 1) > SPLIT_GAP) {          // split or bonus: everything before this session was on the old share count
        scale *= g;
        for (const a of add) { a.o *= g; a.h *= g; a.l *= g; a.c *= g; a.v /= g; }
      }
    }
    add.push({ d: dateToDay(r.date) * DAY + tod, o: r.o || r.c, h: r.h || r.c, l: r.l || r.c, c: r.c, v: r.v || 0 });
    rawPrev = r.c;
  }
  // the packed bars were adjusted up to their own last day, so a later split scales them too (rounded to the codec's 4 decimals)
  const head = scale === 1 ? bars : bars.map((b) => ({ d: b.d, o: round4(b.o * scale), h: round4(b.h * scale), l: round4(b.l * scale), c: round4(b.c * scale), v: b.v / scale }));
  return head.concat(add);
}
// Nifty has no splits. bars as above.
export function extendIndex(bars, tail) {
  if (!tail || !tail.nifty.length || !bars || !bars.length) return bars;
  const last = bars[bars.length - 1], lastDay = Math.floor(last.d / DAY), tod = last.d - lastDay * DAY;
  const add = tail.nifty.filter((r) => dateToDay(r.date) > lastDay).map((r) => ({ d: dateToDay(r.date) * DAY + tod, o: r.o, h: r.h, l: r.l, c: r.c, v: 0 }));
  return add.length ? bars.concat(add) : bars;
}
const round4 = (x) => Math.round(x * 10000) / 10000;
