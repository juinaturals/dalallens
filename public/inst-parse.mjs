// Institutional, insider and surveillance data: pure parsers and summaries. No network.
// Used by the nightly job (scripts/fetch_inst.mjs), the Worker (/api/inst/*) and the browser (public/inst.js).
// The parsers read NSE's published shapes defensively: headers are matched by meaning, not position, and a row
// that cannot be read is dropped and counted, never guessed. Educational only.

export const normKey = (k) => String(k == null ? "" : k).toLowerCase().replace(/[^a-z0-9]/g, "");
const num = (v) => { const n = parseFloat(String(v == null ? "" : v).replace(/[₹,\s]/g, "")); return Number.isFinite(n) ? n : null; };
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const p2 = (n) => String(n).padStart(2, "0");

// "19-Dec-2026", "19-12-2026", "2026-12-19", "19/12/2026", "19-Dec-2026 14:30" -> "2026-12-19" (or "")
export function isoDate(v) {
  const s = String(v == null ? "" : v).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return m[0];
  m = s.match(/^(\d{1,2})[-\/ ]([A-Za-z]{3})[a-z]*[-\/ ,]*(\d{4})/); if (m && MON[m[2].toLowerCase()]) return m[3] + "-" + p2(MON[m[2].toLowerCase()]) + "-" + p2(m[1]);
  m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})/); if (m) return m[3] + "-" + p2(m[2]) + "-" + p2(m[1]);
  return "";
}

export function parseCsv(t) {
  const rows = []; let r = [], c = "", q = false;
  t = String(t || "").replace(/^\uFEFF/, "");
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) { if (ch === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; }
    else if (ch === '"') q = true;
    else if (ch === ",") { r.push(c); c = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && t[i + 1] === "\n") i++; r.push(c); c = ""; if (r.some((x) => x.trim() !== "")) rows.push(r); r = []; }
    else c += ch;
  }
  r.push(c); if (r.some((x) => x.trim() !== "")) rows.push(r);
  return rows;
}
const sideOf = (v) => { const s = String(v || "").trim().toUpperCase(); return s.startsWith("B") ? "BUY" : s.startsWith("S") ? "SELL" : ""; };
const symOk = (s) => /^[A-Z0-9&-]{1,20}$/.test(s);

// ---- bulk and block deals ----
// CSV (nsearchives bulk.csv / block.csv, or a file the person downloads): Date, Symbol, Security Name, Client Name, Buy/Sell, Quantity Traded, Trade Price / Wght. Avg. Price, Remarks
export function parseDealsCsv(text, kind) {
  const rows = parseCsv(text); const out = []; let dropped = 0;
  const hi = rows.findIndex((r) => { const h = r.map(normKey); return h.includes("symbol") && h.some((x) => x.startsWith("buysell") || x === "side") && h.some((x) => x.startsWith("quantity") || x === "qty"); });
  if (hi < 0) return { rows: [], dropped: rows.length, error: "Could not find the Symbol, Buy/Sell and Quantity columns." };
  const h = rows[hi].map(normKey), ix = (...f) => { for (const x of f) { const i = h.findIndex((y) => y === x || y.startsWith(x)); if (i >= 0) return i; } return -1; };
  const iD = ix("date", "tradedate"), iS = ix("symbol"), iN = ix("securityname", "name"), iC = ix("clientname", "client"), iB = ix("buysell", "side"), iQ = ix("quantity", "qty"), iP = ix("tradeprice", "price", "watp"), iR = ix("remarks");
  for (const r of rows.slice(hi + 1)) {
    const sym = String(r[iS] || "").trim().toUpperCase(), side = sideOf(r[iB]), qty = num(r[iQ]), price = num(r[iP]), date = isoDate(r[iD]);
    if (!symOk(sym) || !side || !(qty > 0) || !date) { dropped++; continue; }
    out.push({ date, sym, name: String(r[iN] || "").trim(), client: String(r[iC] || "").trim(), side, qty, price, kind: kind || "bulk", remarks: iR >= 0 ? String(r[iR] || "").trim() : "" });
  }
  return { rows: out, dropped, error: "" };
}
// JSON (nseindia.com snapshot-capital-market-largedeal): { BULK_DEALS_DATA: [...], BLOCK_DEALS_DATA: [...] }
export function parseDealsJson(j) {
  const out = []; let dropped = 0;
  for (const [key, kind] of [["BULK_DEALS_DATA", "bulk"], ["BLOCK_DEALS_DATA", "block"]]) {
    for (const x of (j && Array.isArray(j[key]) ? j[key] : [])) {
      const sym = String(x.symbol || "").trim().toUpperCase(), side = sideOf(x.buySell || x.buy_sell), qty = num(x.qty ?? x.quantity), date = isoDate(x.date);
      if (!symOk(sym) || !side || !(qty > 0) || !date) { dropped++; continue; }
      out.push({ date, sym, name: String(x.name || x.securityName || "").trim(), client: String(x.clientName || x.client || "").trim(), side, qty, price: num(x.watp ?? x.price), kind, remarks: String(x.remarks || "").trim() });
    }
  }
  return { rows: out, dropped, error: out.length || dropped ? "" : "No bulk or block deal rows in this answer." };
}

// ---- FII / DII cash-market flows ----  [{category:"FII/FPI *", date:"19-Dec-2026", buyValue:"..", sellValue:"..", netValue:".."}, {category:"DII **", ...}]  (Rs crore)
export function parseFiiDii(j) {
  const byDate = {}; let dropped = 0;
  for (const x of Array.isArray(j) ? j : []) {
    const cat = String(x.category || "").toUpperCase(), date = isoDate(x.date), buy = num(x.buyValue), sell = num(x.sellValue);
    const net = num(x.netValue) ?? (buy != null && sell != null ? Math.round((buy - sell) * 100) / 100 : null);
    const who = cat.includes("FII") || cat.includes("FPI") ? "fii" : cat.includes("DII") ? "dii" : "";
    if (!who || !date || net == null) { dropped++; continue; }
    (byDate[date] = byDate[date] || { date })[who] = { buy, sell, net };
  }
  return { rows: Object.values(byDate).sort((a, b) => a.date.localeCompare(b.date)), dropped };
}
// Appends new days to the saved history (same date: newest wins), keeps the last `keep` days.
export function mergeFlows(old, fresh, keep = 260) {
  const m = {}; for (const r of [...(old || []), ...(fresh || [])]) m[r.date] = { ...(m[r.date] || {}), ...r };
  return Object.values(m).sort((a, b) => a.date.localeCompare(b.date)).slice(-keep);
}
export function flowSummary(rows) {
  const r = (rows || []).filter((x) => x.fii && x.dii); if (!r.length) return null;
  const sum = (k, n) => Math.round(r.slice(-n).reduce((t, x) => t + (x[k].net || 0), 0));
  const streak = (k) => { let n = 0, sign = 0; for (let i = r.length - 1; i >= 0; i--) { const s = Math.sign(r[i][k].net); if (!s) break; if (!sign) sign = s; if (s !== sign) break; n++; } return { days: n, dir: sign > 0 ? "buying" : sign < 0 ? "selling" : "" }; };
  return { last: r[r.length - 1], days: r.length, fii5: sum("fii", 5), fii20: sum("fii", 20), dii5: sum("dii", 5), dii20: sum("dii", 20), fiiStreak: streak("fii"), diiStreak: streak("dii") };
}

// ---- insider trading disclosures (SEBI PIT) ----
const pick = (o, ...ks) => { for (const k of ks) { const f = Object.keys(o).find((x) => normKey(x) === normKey(k)); if (f && o[f] != null && o[f] !== "" && o[f] !== "-") return o[f]; } return null; };
export function parsePit(j) {
  const arr = Array.isArray(j) ? j : j && Array.isArray(j.data) ? j.data : []; const out = []; let dropped = 0;
  for (const x of arr) {
    const sym = String(pick(x, "symbol") || "").trim().toUpperCase(), date = isoDate(pick(x, "date", "intimDt", "acqtoDt", "acqfromDt", "broadcastDateTime")), qty = num(pick(x, "secAcq", "noOfSecurities", "qty"));
    const t = String(pick(x, "tdpTransactionType", "acqMode", "transactionType") || "").toLowerCase();
    const type = /^(buy|acq)|acquisition|market purchase/.test(t) ? "BUY" : /^(sell|disp)|disposal|market sale/.test(t) ? "SELL" : /pledge|invoke|revoke/.test(t) ? "PLEDGE" : "OTHER";
    if (!symOk(sym) || !date || !(qty > 0)) { dropped++; continue; }
    out.push({ date, sym, company: String(pick(x, "company") || "").trim(), person: String(pick(x, "acqName", "name") || "").trim(), category: String(pick(x, "personCategory", "category") || "").trim(), type, mode: String(pick(x, "acqMode") || "").trim(), qty, value: num(pick(x, "secVal", "value")) });
  }
  return { rows: out, dropped };
}

// ---- surveillance lists (ASM, GSM) ----
// The report shape has changed over time, so find every list of objects that has a symbol, and read the stage from any "stage" field.
function walk(o, path, found) {
  if (Array.isArray(o)) { if (o.length && typeof o[0] === "object" && o[0] && Object.keys(o[0]).some((k) => /symbol/i.test(k))) found.push([path, o]); else o.forEach((v) => walk(v, path, found)); }
  else if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) walk(v, path + "/" + k, found);
}
export function parseSurvList(j, kind) {
  const found = []; walk(j, "", found); const out = {}; let dropped = 0;
  for (const [path, arr] of found) {
    for (const x of arr) {
      const symKey = Object.keys(x).find((k) => /^symbol$/i.test(k)) || Object.keys(x).find((k) => /symbol/i.test(k));
      const sym = String(x[symKey] || "").trim().toUpperCase(); if (!symOk(sym)) { dropped++; continue; }
      const stageKey = Object.keys(x).find((k) => /stage/i.test(k)), stage = stageKey ? String(x[stageKey]).replace(/stage/i, "").trim() : "";
      const list = /long/i.test(path) ? "long" : /short/i.test(path) ? "short" : "";
      const cur = out[sym];
      if (!cur || String(stage).length > String(cur.stage).length || stage > cur.stage) out[sym] = { stage, list, kind };
    }
  }
  return { map: out, count: Object.keys(out).length, dropped };
}
// Trade-for-trade and other non-normal series, from the latest bhavcopy (sec_bhavdata_full): BE and BZ are trade-for-trade.
export function seriesFlags(csv) {
  const rows = parseCsv(csv); if (!rows.length) return {};
  const h = rows[0].map((x) => normKey(x)), iS = h.indexOf("symbol"), iR = h.indexOf("series"); if (iS < 0 || iR < 0) return {};
  const eq = new Set(), other = {};
  for (const r of rows.slice(1)) { const s = String(r[iS] || "").trim(), ser = String(r[iR] || "").trim().toUpperCase(); if (!s) continue; if (ser === "EQ") eq.add(s); else if (ser === "BE" || ser === "BZ" || ser === "ST" || ser === "SM") other[s] = ser; }
  for (const s of eq) delete other[s];
  return other;
}
// ---- promoter pledge ----
export function parsePledge(j) {
  const arr = Array.isArray(j) ? j : j && Array.isArray(j.data) ? j.data : []; const out = {}; let dropped = 0;
  for (const x of arr) {
    const sym = String(pick(x, "symbol") || "").trim().toUpperCase();
    const k = Object.keys(x).find((y) => /pledg/i.test(y) && /(perc|pct|%)/i.test(y) && /(promoter|total|share)/i.test(y)) || Object.keys(x).find((y) => /pledg/i.test(y) && /(perc|pct|%)/i.test(y));
    const pct = k ? num(x[k]) : null;
    if (!symOk(sym) || pct == null) { dropped++; continue; }
    out[sym] = { pct, date: isoDate(pick(x, "date", "asOnDate", "recordDate") || "") };
  }
  return { map: out, count: Object.keys(out).length, dropped };
}

// ---- delivery %: the share of a day's traded shares that were taken into holding instead of squared off the same day ----
// d = public/deliv.json { dates, rows: { SYM: [pct or null per date] } }. Returns the latest figure against the average of the days before it.
export function delivery(sym, d) {
  const a = d && d.rows && d.rows[sym];
  if (!Array.isArray(a)) return null;
  const v = a.filter((x) => typeof x === "number"), last = a[a.length - 1];
  if (typeof last !== "number" || v.length < 8) return null;               // needs a week of history to say anything
  const prior = v.slice(0, -1), avg = prior.reduce((t, x) => t + x, 0) / prior.length;
  return { last, avg: Math.round(avg * 10) / 10, n: v.length, diff: Math.round((last - avg) * 10) / 10, date: (d.dates || [])[a.length - 1] || "" };
}

// ---- what happened in a stock (used for holdings, watchlist and the stock page) ----
const cutoff = (days, today) => { const t = new Date((today ? Date.parse(today) : Date.now()) - days * 864e5); return t.toISOString().slice(0, 10); };
export function activity(sym, d, days = 30, today) {
  const from = cutoff(days, today), A = [], inRange = (x) => x.sym === sym && x.date >= from;
  const deals = ((d && d.deals) || []).filter(inRange), ins = ((d && d.insider) || []).filter(inRange);
  const dealNet = deals.reduce((t, x) => t + (x.side === "BUY" ? 1 : -1) * x.qty, 0);
  const iv = (type) => ins.filter((x) => x.type === type).reduce((t, x) => t + (x.value || 0), 0);
  if (deals.length) A.push(deals.length + " bulk/block deal" + (deals.length > 1 ? "s" : "") + " in " + days + " days, net " + (dealNet >= 0 ? "buying" : "selling") + " of " + Math.abs(dealNet).toLocaleString("en-IN") + " shares");
  const buy = ins.filter((x) => x.type === "BUY").length, sell = ins.filter((x) => x.type === "SELL").length, pl = ins.filter((x) => x.type === "PLEDGE").length;
  if (sell) A.push("Insider selling: " + sell + " disclosure" + (sell > 1 ? "s" : "") + (iv("SELL") ? " (about ₹" + (iv("SELL") / 1e7).toFixed(2) + " crore)" : ""));
  if (buy) A.push("Insider buying: " + buy + " disclosure" + (buy > 1 ? "s" : "") + (iv("BUY") ? " (about ₹" + (iv("BUY") / 1e7).toFixed(2) + " crore)" : ""));
  if (pl) A.push(pl + " pledge-related disclosure" + (pl > 1 ? "s" : ""));
  const pledge = d && d.pledge && d.pledge[sym];
  if (pledge && pledge.pct >= 10) A.push("Promoters have pledged " + pledge.pct.toFixed(1) + "% of their shares");
  const dv = delivery(sym, d && d.deliv);
  if (dv && dv.diff >= 15 && dv.last >= 50) A.push("Delivery was high on " + dv.date + ": " + dv.last + "% of shares traded were taken into holding, against a " + dv.avg + "% average");
  else if (dv && dv.diff <= -15) A.push("Delivery was low on " + dv.date + ": " + dv.last + "% against a " + dv.avg + "% average, so more of the day's trading was same-day");
  return { sym, deals, insider: ins, delivery: dv, lines: A, flags: { dealSell: dealNet < 0 && deals.length > 0, insiderSell: sell > buy && sell > 0, pledgeHigh: !!(pledge && pledge.pct >= 25) } };
}
