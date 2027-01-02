// DalalLens Worker: serves the static site (via the ASSETS binding) and a small live-data API.
//   GET /api/health
//   GET /api/quotes?symbols=TCS,INFY   live (about 15 min delayed) prices + index bar
//   GET /api/stock/PIDILITIND          on-demand technical analysis of any NSE stock
// Daily fundamentals come from public/data.json, built by the GitHub Action.

import "./public/engine.js";
import { ALERT_LIMIT, clientOk, keyFor, validateAlert, evaluateAlerts, needsSave, prune, activeCount, alreadyPastNote, alertMessage, digestMessage, briefMessage } from "./public/alerts-core.mjs";
import { authApi, authOn, sessionUser, cleanPhone, userId } from "./src/auth.mjs";
import { sharpMovesMessage, endOfDayMessage, newsMessage } from "./public/tg-format.mjs";
import { parseDealsCsv, parseDealsJson, parseFiiDii, parsePit, parseSurvList, parsePledge } from "./public/inst-parse.mjs";
import { parseAmfi, searchAmfi } from "./public/amfi.mjs";
import { FO_SYM, normalizeChain, combine, finishSnap, chainView } from "./src/fo.mjs";
import { impact, category, categoryLabel, parseFeed, parseAnnouncements, fingerprint, storyTokens, sameStory, buildIndex, mentions, encodeDay, decodeDay, RSS_FEEDS, isFeedUrl } from "./public/newswatch-core.mjs";

const J = { "content-type": "application/json; charset=utf-8", "x-content-type-options": "nosniff" };
const R = (o, s = 200, cc = "no-store") => new Response(JSON.stringify(o), { status: s, headers: { ...J, "cache-control": cc } });
const SYM = /^[A-Z0-9&-]{1,20}(\.BO)?$/;
const tk = (s) => (s.endsWith(".BO") ? s : s + ".NS");
// Index names the chart can use directly (for example Compare with Nifty).
const IDXMAP = { NIFTY: "^NSEI", BANKNIFTY: "^NSEBANK" };
const symFor = (s) => IDXMAP[s] || tk(s);
const YH = { headers: { "user-agent": "Mozilla/5.0 (compatible; DalalLens/1.0)", accept: "application/json" } };
const IDX = { "^NSEI": "Nifty 50", "^NSEBANK": "Bank Nifty", "^BSESN": "Sensex", "^INDIAVIX": "India VIX" };
const FINRE = /\b(bank|finance|financial|finserv|fincorp|capital|housing|insurance|assurance|nbfc|credit|microfin|amc|securities|broking|holdings?)\b/i;
const num = (x, d = 2) => (typeof x === "number" && isFinite(x) ? +x.toFixed(d) : null);

// NSE trading holidays on weekdays, as IST dates. public/holidays.json is the source of truth (loaded below);
// this short list is only the fallback if that file cannot be read.
const HOLIDAY_FALLBACK = ["2026-12-25"], HOLIDAY_FALLBACK_THROUGH = "2026-12-31";
let HOL = new Set(HOLIDAY_FALLBACK), HOL_THROUGH = HOLIDAY_FALLBACK_THROUGH, holAt = 0;
const istDate = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);
async function loadHolidays(env) {
  if (Date.now() - holAt < 3600000) return;
  holAt = Date.now() - 3300000;   // on failure, try again in about 5 minutes
  try {
    const j = await assetJson(env, "holidays.json");
    const d = j && Array.isArray(j.dates) ? j.dates.filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x)) : [];
    if (d.length) {
      HOL = new Set([...HOLIDAY_FALLBACK, ...d]);
      HOL_THROUGH = /^\d{4}-\d{2}-\d{2}$/.test(j.completeThrough || "") ? j.completeThrough : HOLIDAY_FALLBACK_THROUGH;
      holAt = Date.now();
    }
  } catch (e) { /* keep the fallback */ }
}

// Market hours in IST (UTC+5:30), Mon-Fri 09:15-15:30, except NSE holidays
function isOpen() {
  const n = new Date(Date.now() + 19800000), d = n.getUTCDay(), m = n.getUTCHours() * 60 + n.getUTCMinutes();
  return d > 0 && d < 6 && !HOL.has(n.toISOString().slice(0, 10)) && m >= 555 && m <= 930;
}

// Edge cache (works on custom domains; silently skipped on workers.dev)
async function cached(key, ttl, fn, keep = () => true) {
  const c = caches.default, k = new Request("https://dalallens.cache/" + encodeURIComponent(key));
  const hit = await c.match(k);
  if (hit) return hit.json();
  const v = await fn();
  if (keep(v)) await c.put(k, new Response(JSON.stringify(v), { headers: { "content-type": "application/json", "cache-control": "public, max-age=" + ttl } }));
  return v;
}

// Best-effort per-IP limit for the heavier endpoint
const hits = new Map();
async function mcpCall(url, calls) {
  const H = { "content-type": "application/json", accept: "application/json, text/event-stream" };
  let sid = null;
  const post = async (body) => {
    const r = await fetch(url, { method: "POST", headers: { ...H, ...(sid ? { "mcp-session-id": sid } : {}) }, body: JSON.stringify(body) });
    sid = r.headers.get("mcp-session-id") || sid;
    const t = (await r.text()).trim();
    if (!r.ok) throw new Error("NSE answered " + r.status + " " + t.slice(0, 100));
    if (!t) return null;
    if (t.startsWith("{")) return JSON.parse(t);
    const m = t.match(/data:\s*(\{.*\})/);
    return m ? JSON.parse(m[1]) : null;
  };
  await post({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "dalallens", version: "1" } } });
  await post({ jsonrpc: "2.0", method: "notifications/initialized" }).catch(() => {});
  const out = [null];
  let id = 2;
  for (const c of calls) out.push(await post({ jsonrpc: "2.0", id: id++, method: c.method, params: c.params }));
  return out;
}

// NSE live equity quotes (cm_get_equity_stocks). Values: prices in Rs, volume in shares, value in Rs crore.
const NSE_LIVE_URL = "https://mcp.nseindia.in/cmmkt/mcp";
const nseRow = (x) => ({ s: x.symbol, ser: x.series, o: x.openPrice, h: x.highPrice, l: x.lowPrice, pc: x.preClosePrice, p: x.lastTradedPrice, ch: x.change, chp: x.perChange, v: x.volume, valCr: x.value, hi52: x.fiftyTwoWeekHigh, lo52: x.fiftyTwoWeekLow, ch30: x.perChange30d, at: x.latestTimestamp });
async function nseEquities(args) {
  const [, res] = await mcpCall(NSE_LIVE_URL, [{ method: "tools/call", params: { name: "cm_get_equity_stocks", arguments: args } }]);
  if (res?.error) throw new Error("NSE: " + (res.error.message || "error"));
  const text = res?.result?.content?.map((c) => c.text).join("") || "";
  let j; try { j = JSON.parse(text); } catch (e) { throw new Error("NSE returned an unreadable answer"); }
  if (!Array.isArray(j.stocks)) throw new Error("NSE answer had no stock list");
  return { at: j.updatedAt || null, returned: j.returned ?? j.stocks.length, stocks: j.stocks.map(nseRow) };
}
function limited(ip, max) {
  const now = Date.now(), a = (hits.get(ip) || []).filter((t) => now - t < 60000);
  a.push(now); hits.set(ip, a);
  if (hits.size > 2000) hits.clear();
  return a.length > max;
}

// NSE official closing prices (what Zerodha shows as LTP after the close). Latest bhavcopy, kept in memory for an hour.
let BH = null, BHT = 0;
// Adds NSE's latest end-of-day bar to daily candles when Yahoo is missing it or has not caught up.
async function withNseDay(s, i, bars) {
  if (i !== "1d") return bars;
  const bh = await bhav(), b = bh.bar && bh.bar[s];
  if (!b || !bh.date) return bars;
  const [y, m, d] = bh.date.split("-").map(Number), t = Date.UTC(y, m - 1, d) / 1000 + 33300, last = bars.at(-1);
  return last && Math.floor(last.time / 86400) >= Math.floor(t / 86400) ? bars : [...bars, { time: t, ...b }];
}
async function bhav() {
  if (BH && Date.now() - BHT < 3600000) return BH;
  const now = Date.now() + 19800000, p2 = (n) => String(n).padStart(2, "0");
  for (let k = 0; k < 8; k++) {
    const d = new Date(now - k * 864e5), w = d.getUTCDay();
    if (w === 0 || w === 6) continue;
    const y = d.getUTCFullYear(), m = p2(d.getUTCMonth() + 1), dd = p2(d.getUTCDate());
    try {
      const r = await ft(`https://nsearchives.nseindia.com/products/content/sec_bhavdata_full_${dd}${m}${y}.csv`, YH, 15000);
      if (!r.ok) continue;
      const L = (await r.text()).split(/\r?\n/), h = L[0].split(",").map((x) => x.trim().toUpperCase()), is = h.indexOf("SYMBOL"), ie = h.indexOf("SERIES"), ic = h.indexOf("CLOSE_PRICE"), px = {}, bar = {}, io = h.indexOf("OPEN_PRICE"), ih = h.indexOf("HIGH_PRICE"), il = h.indexOf("LOW_PRICE"), iv = h.indexOf("TTL_TRD_QNTY");
      if (is < 0 || ic < 0) continue;
      for (let i = 1; i < L.length; i++) {
        const c = L[i].split(","), s = (c[is] || "").trim(), v = parseFloat(c[ic]);
        if (s && v > 0 && (!(s in px) || (c[ie] || "").trim() === "EQ")) {
          px[s] = v;
          const o = parseFloat(c[io]), hi = parseFloat(c[ih]), lo = parseFloat(c[il]);
          if (o > 0 && hi > 0 && lo > 0) bar[s] = { open: o, high: hi, low: lo, close: v, volume: parseFloat(c[iv]) || 0 };
        }
      }
      if (Object.keys(px).length > 500) { BH = { date: `${y}-${m}-${dd}`, px, bar }; BHT = Date.now(); return BH; }
    } catch (e) {}
  }
  return BH || { date: null, px: {} };
}

// ---------- Yahoo Finance ----------
const ft = (u, o = {}, ms = 9000) => fetch(u, { ...o, signal: AbortSignal.timeout(ms) });
async function yf(u) {
  const go = async (x) => { try { return await ft(x, YH); } catch (e) { return null; } };
  let r = await go(u);
  if (!r || (!r.ok && r.status !== 404)) { const r2 = await go(u.replace("query1.", "query2.")); if (r2) r = r2; }
  if (!r) throw new Error("yahoo timeout");
  return r;
}
// NSE's time text is India time. Returns epoch seconds, or "now" while the market is open.
function nseTime(at) {
  let s = String(at || "").trim();
  if (/^\d{4}-\d\d-\d\d[ T][\d:.]+$/.test(s)) s = s.replace(" ", "T") + "+05:30";
  else if (s && !/(Z|[+-]\d\d:?\d\d)$/.test(s)) s += " GMT+0530";
  const n = Date.parse(s);
  return Number.isFinite(n) ? Math.floor(n / 1000) : isOpen() ? Math.floor(Date.now() / 1000) : null;
}
// First price source: NSE's bulk list (about 500 stocks). Returns {} on failure so callers fall back.
async function nseBulk(want) {
  try {
    const all = await cached("nseall", isOpen() ? 60 : 900, () => nseEquities({ limit: 5000 }), (v) => !!(v && v.stocks && v.stocks.length));
    const set = new Set(want), t = nseTime(all.at), out = {};
    for (const x of all.stocks) if (set.has(x.s) && Number(x.p) > 0 && (!out[x.s] || x.ser === "EQ")) out[x.s] = { x, t };
    return out;
  } catch (e) { return {}; }
}
const nseQuote = ({ x, t }) => ({ price: num(+x.p), chg: x.chp == null ? null : num(+x.chp), t, src: "nse" });
async function spark(tickers) {
  const u = "https://query1.finance.yahoo.com/v8/finance/spark?range=5d&interval=1d&symbols=" + tickers.map(encodeURIComponent).join(",");
  const r = await yf(u);
  if (!r.ok) throw new Error("yahoo " + r.status);
  const j = await r.json(), out = {};
  // Yahoo has used two response shapes for this endpoint; accept both.
  const items = j?.spark?.result ? j.spark.result.map((x) => ({ s: x.symbol, r: x.response?.[0] })) : Object.entries(j).map(([s, v]) => ({ s, r: v }));
  for (const { s, r: x } of items) {
    const cl = (x?.indicators?.quote?.[0]?.close || x?.close || []).filter((v) => typeof v === "number");
    if (cl.length < 2) continue;
    const price = x?.meta?.regularMarketPrice ?? cl[cl.length - 1], prev = cl[cl.length - 2];
    out[s] = [price, (price / prev - 1) * 100, x?.meta?.regularMarketTime ?? (x?.timestamp || []).at(-1) ?? null];
  }
  return out;
}

async function chart(t, range) {
  const r = await yf(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(t)}?range=${range}&interval=1d`);
  if (!r.ok) throw new Error("yahoo " + r.status);
  const x = (await r.json())?.chart?.result?.[0];
  if (!x || !x.timestamp) throw new Error("no data");
  const q = x.indicators.quote[0], rows = x.timestamp.map((t, i) => ({ t, o: q.open[i], h: q.high[i], l: q.low[i], c: q.close[i], v: q.volume[i] || 0 })).filter((r) => typeof r.c === "number");
  return { meta: x.meta || {}, o: rows.map((r) => r.o), h: rows.map((r) => r.h), l: rows.map((r) => r.l), c: rows.map((r) => r.c), v: rows.map((r) => r.v), t: rows.map((r) => r.t) };
}

// Ten years of daily bars, with every price scaled to the adjusted close so splits and dividends do not look like falls.
async function series(t) {
  const r = await yf(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(t)}?range=10y&interval=1d&events=div,splits`);
  if (!r.ok) throw new Error("yahoo " + r.status);
  const x = (await r.json())?.chart?.result?.[0];
  if (!x || !x.timestamp) throw new Error("no data");
  const q = x.indicators.quote[0], adj = x.indicators.adjclose?.[0]?.adjclose || q.close, out = { t: [], c: [], v: [] };
  x.timestamp.forEach((ts, i) => { const c = adj[i] ?? q.close[i]; if (!(c > 0)) return; out.t.push(ts); out.c.push(+c.toFixed(2)); out.v.push(q.volume[i] || 0); });
  if (!out.c.length) throw new Error("no data");
  // show today's levels in real prices: the last bar always equals the last traded close
  const lastRaw = q.close.filter((v) => v > 0).at(-1), k = lastRaw / out.c.at(-1);
  if (k > 0 && Math.abs(k - 1) > 0.0005) out.c = out.c.map((v) => +(v * k).toFixed(2));
  return out;
}

// ---------- Indicators ----------
function smaS(c, n) {
  const o = new Array(c.length).fill(null); let s = 0;
  for (let i = 0; i < c.length; i++) { s += c[i]; if (i >= n) s -= c[i - n]; if (i >= n - 1) o[i] = s / n; }
  return o;
}
function rsi(c, n = 14) {
  let g = 0, l = 0;
  for (let i = 1; i <= n; i++) { const d = c[i] - c[i - 1]; d > 0 ? (g += d) : (l -= d); }
  g /= n; l /= n;
  let r = l === 0 ? 100 : 100 - 100 / (1 + g / l);
  for (let i = n + 1; i < c.length; i++) {
    const d = c[i] - c[i - 1];
    g = (g * (n - 1) + (d > 0 ? d : 0)) / n; l = (l * (n - 1) + (d < 0 ? -d : 0)) / n;
    r = l === 0 ? 100 : 100 - 100 / (1 + g / l);
  }
  return r;
}
const sc = (x, lo, hi) => (x == null ? 40 : Math.round(Math.max(0, Math.min(1, (x - lo) / (hi - lo))) * 100));
const avg = (a) => a.reduce((p, c) => p + c, 0) / (a.length || 1);

// ---------- Fundamentals (Yahoo timeseries, no login needed) ----------
const FQ = ["TotalRevenue", "NetIncome", "OperatingIncome", "DilutedEPS", "BasicEPS", "OperatingRevenue"], FA = ["StockholdersEquity", "TotalDebt", "OperatingCashFlow", "FreeCashFlow"];
async function fund(sym) {
  const types = [...FQ.map((x) => "annual" + x), ...FA.map((x) => "annual" + x), ...FQ.map((x) => "quarterly" + x)].join(","), now = Math.floor(Date.now() / 1000);
  const r = await yf(`https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/${encodeURIComponent(tk(sym))}?symbol=${encodeURIComponent(tk(sym))}&type=${types}&merge=false&period1=493590046&period2=${now + 86400}`);
  if (!r.ok) throw new Error("yahoo " + r.status);
  const o = {};
  for (const x of (await r.json())?.timeseries?.result || []) {
    const t = x.meta?.type?.[0];
    if (t && x[t]) for (const e of x[t]) if (e && typeof e.reportedValue?.raw === "number") (o[e.asOfDate] ||= {})[t] = e.reportedValue.raw;
  }
  return o;
}
const cr = (v) => (v == null ? null : +(v / 1e7).toFixed(1)); // rupees -> crore
const gr = (a, b) => (a != null && b != null && b > 0 ? +((a / b - 1) * 100).toFixed(1) : null);
function rows(o, p) {
  return Object.keys(o).filter((d) => o[d][p + "TotalRevenue"] != null || o[d][p + "NetIncome"] != null).sort().map((d) => {
    const g = (k) => o[d][p + k] ?? (k === "DilutedEPS" ? o[d][p + "BasicEPS"] : k === "TotalRevenue" ? o[d][p + "OperatingRevenue"] : null) ?? null;
    return { d, rev: cr(g("TotalRevenue")), op: cr(g("OperatingIncome")), ni: cr(g("NetIncome")), eps: g("DilutedEPS") == null ? null : +g("DilutedEPS").toFixed(2), eq: cr(g("StockholdersEquity")), debt: cr(g("TotalDebt")), ocf: cr(g("OperatingCashFlow")), fcf: cr(g("FreeCashFlow")) };
  });
}
function metrics(q, a, price) {
  const L = q.at(-1), P = q.at(-2), Y = L ? q.find((x) => x.d.slice(5, 7) === L.d.slice(5, 7) && +x.d.slice(0, 4) === +L.d.slice(0, 4) - 1) : null, A = a.at(-1), A0 = a.at(-2);
  const sg = L && Y ? gr(L.rev, Y.rev) : A && A0 ? gr(A.rev, A0.rev) : null, pg = L && Y ? gr(L.ni, Y.ni) : A && A0 ? gr(A.ni, A0.ni) : null, qq = L && P ? gr(L.ni, P.ni) : null;
  const opm = L && L.rev && L.op != null ? +((L.op / L.rev) * 100).toFixed(1) : null;
  const opmY = opm != null && Y && Y.rev && Y.op != null ? +(opm - (Y.op / Y.rev) * 100).toFixed(1) : null;
  const npm = L && L.rev && L.ni != null ? +((L.ni / L.rev) * 100).toFixed(1) : null;
  const e4 = q.slice(-4), full = e4.length === 4;
  const eps = full && e4.every((x) => x.eps != null) ? e4.reduce((s, x) => s + x.eps, 0) : A?.eps ?? null;
  const ni4 = full && e4.every((x) => x.ni != null) ? e4.reduce((s, x) => s + x.ni, 0) : A?.ni ?? null;
  return {
    sg, pg, qq, opm, opmY, npm, eps,
    pe: eps > 0 ? +(price / eps).toFixed(1) : null,
    roe: ni4 != null && A?.eq > 0 ? +((ni4 / A.eq) * 100).toFixed(1) : null,
    de: A?.debt != null && A.eq > 0 ? +(A.debt / A.eq).toFixed(2) : null,
    cc: A?.ocf != null && A.ni > 0 ? +(A.ocf / A.ni).toFixed(2) : null,
    fcf: A?.fcf ?? null,
  };
}
function review(m, t, q) {
  const good = [], bad = [], miss = [], steps = [], f1 = (x) => x.toFixed(1);
  if (m.sg != null) { if (m.sg >= 15) good.push(`Sales grew ${f1(m.sg)}% YoY, a strong top line.`); else if (m.sg < 0) bad.push(`Sales fell ${f1(-m.sg)}% YoY.`); else if (m.sg < 12) miss.push(`Sales growth of ${f1(m.sg)}% is below the 12% bar for growth stocks.`); }
  if (m.pg != null) { if (m.pg >= 20) good.push(`Net profit grew ${f1(m.pg)}% YoY.`); else if (m.pg < 0) bad.push(`Net profit fell ${f1(-m.pg)}% YoY.`); else if (m.pg < 15) miss.push(`Profit growth of ${f1(m.pg)}% is below the 15% bar.`); }
  if (m.sg != null && m.pg != null) {
    if (m.pg > m.sg + 10 && m.pg > 0) good.push("Profit is growing much faster than sales, which points to operating leverage.");
    if (m.sg > 5 && m.pg < 0) bad.push("Sales are up but profit is down: costs, interest or one-offs are eating the gains.");
  }
  if (m.qq != null && m.qq < -10) bad.push(`Profit dropped ${f1(-m.qq)}% versus the previous quarter.`);
  const ni = q.slice(-4).map((x) => x.ni);
  if (ni.length === 4 && ni.every((x) => x != null) && ni[0] > ni[1] && ni[1] > ni[2] && ni[2] > ni[3]) bad.push("Net profit has fallen three quarters in a row.");
  if (m.opmY != null) { if (m.opmY >= 1) good.push(`Operating margin expanded ${f1(m.opmY)} points to ${f1(m.opm)}%.`); else if (m.opmY <= -1) bad.push(`Operating margin shrank ${f1(-m.opmY)} points to ${f1(m.opm)}%.`); }
  if (m.npm != null && m.npm < 0) bad.push("The company made a net loss in the latest quarter.");
  if (m.roe != null) { if (m.roe >= 15) good.push(`ROE of ${f1(m.roe)}% shows efficient use of shareholder money.`); else if (m.roe < 10) miss.push(`ROE of ${f1(m.roe)}% is below the 15% quality bar.`); }
  if (m.de != null && !m.isFin) { if (m.de > 2) bad.push(`Debt/Equity of ${m.de} is high. (Normal for banks and NBFCs, which should be judged on asset quality instead.)`); else if (m.de > 1) miss.push(`Debt/Equity of ${m.de} is above the comfort level of 1.`); else if (m.de <= 0.5) good.push(`Low leverage (Debt/Equity ${m.de}).`); }
  if (m.cc != null && m.cc < 0.7) miss.push(`Operating cash flow is only ${m.cc}x net profit, so profits are not fully turning into cash.`);
  if (m.fcf != null && m.fcf < 0) miss.push("Free cash flow is negative; growth is being funded by cash burn or borrowing.");
  if (m.isFin) miss.push("Bank/NBFC: judge on asset quality (gross NPA), net interest margin and capital ratio too. Debt/Equity is not used for scoring.");
  if (m.pe != null) {
    const peg = m.pg > 0 ? m.pe / m.pg : null;
    if (m.pe > 50) miss.push(`PE of ${m.pe} is rich and needs sustained 25%+ earnings growth.`);
    if (peg != null && peg < 1) good.push(`PEG of ${peg.toFixed(1)} suggests growth is cheap for the price.`);
    else if (peg != null && peg > 2) miss.push(`PEG of ${peg.toFixed(1)} means you pay a lot for each point of growth.`);
  }
  if (t.above200) good.push("Price is above the 200-day average: the long-term trend is up."); else bad.push("Price is below the 200-day average: the long-term trend is down.");
  if (t.rs >= 70) miss.push(`RSI ${Math.round(t.rs)} is overbought; a pullback is common after this.`);
  if (bad.length >= 2) steps.push("Read the latest earnings call to separate one-off causes from lasting problems.");
  if (m.opmY != null && m.opmY <= -1) steps.push("Compare margins with the two closest peers and check commentary on input costs and pricing power.");
  if (m.pe > 40 && (m.pg == null || m.pg < 20)) steps.push("Avoid adding at this valuation. Wait for a correction toward the 50-day average or a stronger quarter.");
  if (good.length >= 4 && bad.length === 0) steps.push("Shortlist for deeper research: read the annual report, check promoter pledging and the order book, and consider staggered entries.");
  if (t.signals.includes("rebound") || t.signals.includes("bottoming")) steps.push("Wait for confirmation: a close above the 50-day average on rising volume, with a stop below the recent low.");
  if (t.rs <= 30) steps.push(`RSI ${Math.round(t.rs)} is oversold: a bounce is possible, but wait for a close above the 20-day high before acting.`);
  if (!t.above200) steps.push("If you hold it, review position size and set an exit level. Do not average down without a clear thesis.");
  steps.push("Check the next result date, promoter pledging and bulk/block deals on NSE and BSE before acting.");
  return { verdict: t.total >= 70 ? "Strong" : t.total >= 55 ? "Healthy" : t.total >= 40 ? "Mixed" : "Weak", good, bad, miss, steps };
}

async function analyse(sym) {
  const [h, n6, fd] = await Promise.all([
    chart(tk(sym), "2y"),
    cached("nifty6", 3600, async () => { const x = await chart("^NSEI", "1y"); return x.c.length > 126 ? (x.c.at(-1) / x.c.at(-126) - 1) * 100 : null; }),
    fund(sym).catch(() => null),
  ]);
  const c = h.c;
  if (c.length < 120) throw new Error("not enough history");
  const price = c.at(-1), last = c.slice(-250), hi = Math.max(...last), lo = Math.min(...last);
  const d50 = smaS(c, 50), d200 = smaS(c, 200), rs = rsi(c);
  const ret6m = c.length > 126 ? (price / c.at(-126) - 1) * 100 : null, rel = n6 == null || ret6m == null ? null : ret6m - n6;
  const volSurge = avg(h.v.slice(-50)) ? avg(h.v.slice(-5)) / avg(h.v.slice(-50)) : null;
  const fromHigh = (price / hi - 1) * 100, fromLow = (price / lo - 1) * 100, above200 = d200.at(-1) != null && price > d200.at(-1);
  const momentum = Math.round(0.3 * (above200 ? 100 : 0) + 0.25 * sc(rs, 40, 65) + 0.2 * sc(rel, -10, 25) + 0.25 * sc(fromHigh, -40, 0));

  let fin = null, m = {};
  const isFin = FINRE.test(h.meta.longName || h.meta.shortName || sym);
  if (fd) { const q = rows(fd, "quarterly").slice(-40), a = rows(fd, "annual").slice(-40); if (q.length || a.length) { fin = { q, a }; m = metrics(q, a, price); m.isFin = isFin; } }
  const quality = isFin ? Math.round(sc(m.roe, 8, 20)) : Math.round(0.5 * sc(m.roe, 5, 25) + 0.5 * sc(m.de == null ? null : -m.de, -2, 0)), growth = Math.round(0.5 * sc(m.sg, -5, 25) + 0.5 * sc(m.pg, -10, 40)), value = m.pe > 0 ? sc(-m.pe, -50, -10) : 30;
  const total = fin ? Math.round(0.3 * quality + 0.3 * growth + 0.2 * value + 0.2 * momentum) : momentum;

  const signals = [];
  if (fromLow <= 15 && rs >= 30 && rs <= 55 && Math.min(...c.slice(-20)) > Math.min(...c.slice(-60, -20))) signals.push("bottoming");
  if (price >= 0.97 * hi && (volSurge || 0) >= 1.3) signals.push("breakout");
  let cross = false;
  for (let i = c.length - 15; i < c.length; i++) if (d50[i] != null && d200[i] != null && d50[i - 1] != null && d200[i - 1] != null && d50[i] > d200[i] && d50[i - 1] <= d200[i - 1]) cross = true;
  if (cross && d50.at(-1) > d200.at(-1)) signals.push("golden_cross");
  if (fin) {
    if (m.sg != null && m.pg != null && m.sg >= 15 && m.pg >= 20 && (m.qq == null || m.qq > 0)) signals.push("result_performer");
    if (fromHigh <= -35 && (m.qq || 0) > 0 && rs >= 40 && price > d50.at(-1)) signals.push("rebound");
    if ((m.pg != null && m.pg <= -25) || (!isFin && m.de != null && m.de > 1.5 && (m.qq || 0) < 0)) signals.push("red_flag");
  }

  const tail = (a) => a.slice(-250).map((x) => num(x));
  return {
    symbol: sym, name: h.meta.longName || h.meta.shortName || sym, sector: isFin ? "Financials" : "Other", partial: !fin,
    price: num(price), chg1d: num((price / c.at(-2) - 1) * 100), high52: num(hi), low52: num(lo),
    fromHigh: num(fromHigh, 1), fromLow: num(fromLow, 1),
    eps: m.eps ?? null, opm: m.opm ?? null, opmY: m.opmY ?? null, npm: m.npm ?? null,
    pe: m.pe ?? null, roe: m.roe ?? null, de: m.de ?? null, promoter: null, salesGrowth: m.sg ?? null, profitGrowth: m.pg ?? null, profitQoQ: m.qq ?? null,
    rsi: num(rs, 0), above200, volSurge: num(volSurge), ret6m: num(ret6m, 1), relStrength: num(rel, 1), mcap: null,
    scores: { quality: fin ? quality : null, growth: fin ? growth : null, value: fin ? value : null, momentum, total },
    signals, fin, review: fin ? review(m, { rs, above200, signals, total }, fin.q) : null,
    hist: { o: tail(h.o), h: tail(h.h), l: tail(h.l), c: tail(c), d50: tail(d50), d200: tail(d200), v: h.v.slice(-250), t: h.t.slice(-250) },
  };
}

// ---------- Screenshot import (needs the ANTHROPIC_API_KEY secret) ----------
const OCR_PROMPT = 'This is a screenshot of a stock portfolio or holdings page from an Indian broker app. Extract every holding. Reply with a JSON array only, no other text: [{"symbol":"NSE ticker in capitals without .NS (convert company names to NSE tickers)","qty":number,"avg":number or null}]. "avg" is the average buy price per share, null if not visible. Skip totals, indices and mutual funds. If nothing is readable reply [].';
// Daily cap for the paid screenshot reader (uses the edge cache; skipped on workers.dev)
async function dailyCap(max) {
  const c = caches.default, k = new Request("https://dalallens.cache/ocr-day-" + new Date().toISOString().slice(0, 10)), h = await c.match(k), n = h ? +(await h.text()) || 0 : 0;
  if (n >= max) return true;
  await c.put(k, new Response(String(n + 1), { headers: { "cache-control": "public, max-age=86400" } }));
  return false;
}
const safeEq = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
async function ocr(rq, env, ip) {
  if (rq.method !== "POST") return R({ error: "Method not allowed" }, 405);
  if (!env.ANTHROPIC_API_KEY) return R({ error: "Screenshot reading is not switched on yet. Upload a CSV instead, or add the ANTHROPIC_API_KEY secret (see README)." }, 501);
  if (env.OCR_PASSCODE) { const bad = passcodeError(rq, env.OCR_PASSCODE); if (bad) return bad; }
  if (+rq.headers.get("content-length") > 8e6) return R({ error: "Image is too large. Use one under 4 MB." }, 413);
  if (limited("ocr" + ip, env.OCR_PASSCODE ? 6 : 3)) return R({ error: "Too many uploads. Try again in a minute." }, 429);
  if (await dailyCap(+env.OCR_DAILY_CAP || 60)) return R({ error: "Daily screenshot limit reached. Upload a CSV instead, or try tomorrow." }, 429);
  const b = await rq.json().catch(() => null), m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec((b && b.image) || "");
  if (!m || m[2].length > 6e6) return R({ error: "Please upload a JPG, PNG or WebP image under 4 MB." }, 400);
  const r = await ft("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: "claude-sonnet-5-5", max_tokens: 2000, messages: [{ role: "user", content: [{ type: "image", source: { type: "base64", media_type: m[1], data: m[2] } }, { type: "text", text: OCR_PROMPT }] }] }),
  }, 40000);
  if (!r.ok) return R({ error: "Could not read the screenshot right now. Please try a CSV." }, 502);
  const j = await r.json().catch(() => ({})), txt = (j.content || []).map((x) => x.text || "").join(""), arr = /\[[\s\S]*\]/.exec(txt);
  let list = []; try { list = JSON.parse(arr ? arr[0] : "[]"); } catch (e) {}
  const holdings = (Array.isArray(list) ? list : []).slice(0, 100).map((x) => ({ symbol: String((x && x.symbol) || "").toUpperCase().replace(/\.(NS|BO)$/, "").trim(), qty: +x.qty || 0, avg: +x.avg || 0 })).filter((x) => SYM.test(x.symbol) && x.qty > 0);
  return R({ holdings });
}

// ---------- AI research (same ANTHROPIC_API_KEY secret as the screenshot reader; sends only the summary the user chose to share) ----------
const AI_SYSTEM = "You are a careful equity research assistant for an Indian retail investor (NSE). You receive a compact JSON summary of the user's portfolio, test positions, rule-based scores, chart readings, seasonal statistics and risk figures, all computed by the app. Use only the numbers in the JSON. Do not invent prices, news or figures, and say clearly when data is missing. Give: (1) an honest assessment of the portfolio; (2) concrete redesign suggestions (keep, add, trim or exit), each with its reason and the data it rests on; (3) what would change your view; (4) how reliable the seasonal and chart evidence is, given short samples and past patterns often failing. You cannot predict prices. Never promise returns. Write in plain English for a retail investor, under 700 words, with short headings. End with: Educational research only, not investment advice. Confirm with a SEBI-registered adviser before acting.";
async function dailyKey(name, max) {
  const c = caches.default, k = new Request("https://dalallens.cache/" + name + "-day-" + new Date().toISOString().slice(0, 10)), h = await c.match(k), n = h ? +(await h.text()) || 0 : 0;
  if (n >= max) return true;
  await c.put(k, new Response(String(n + 1), { headers: { "cache-control": "public, max-age=86400" } }));
  return false;
}
// Which AI service to use: AI_PROVIDER = "anthropic" (default) or "gemini". The matching key must be a secret.
const AI_KEY_NAME = { anthropic: "ANTHROPIC_API_KEY", gemini: "GEMINI_API_KEY" };
function aiProvider(env) { const p = String(env.AI_PROVIDER || "anthropic").toLowerCase(); return AI_KEY_NAME[p] ? p : "anthropic"; }
// One call for either provider. Returns { text, model } or { error, status }.
async function aiError(r) {
  const j = await r.json().catch(() => ({}));
  const why = String((j.error && j.error.message) || "no detail").slice(0, 200);
  return { error: "AI service error " + r.status + ": " + why, status: 502 };
}
async function callAI(env, system, userText) {
  const provider = aiProvider(env);
  if (provider === "gemini") {
    // Gemini model: set GEMINI_MODEL in Cloudflare to change it without a code change.
    const model = env.GEMINI_MODEL || "gemini-3.5-flash-lite";
    // The key goes in a header, not the URL, so it is not written into logs.
    const r = await ft("https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent", {
      method: "POST",
      headers: { "x-goog-api-key": env.GEMINI_API_KEY, "content-type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: userText }] }],
        generationConfig: { maxOutputTokens: 8000, temperature: 0.4 },
      }),
    }, 90000);
    if (!r.ok) return aiError(r);
    const j = await r.json().catch(() => ({}));
    const text = (((j.candidates || [])[0] || {}).content || {}).parts || [];
    return { text: text.map((p) => p.text || "").join("").trim(), model };
  }
  const model = env.AI_MODEL || "claude-sonnet-5-5";
  const r = await ft("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model, max_tokens: 8000, system, messages: [{ role: "user", content: userText }] }),
  }, 90000);
  if (!r.ok) return aiError(r);
  const j = await r.json().catch(() => ({}));
  return { text: (j.content || []).map((x) => x.text || "").join("").trim(), model };
}
// Missing passcode and wrong passcode get different messages, so the app can tell the user which it is.
// Both the typed value and the secret are trimmed, so stray spaces from copy-paste do not cause a mismatch.
function passcodeError(rq, want) {
  const got = String(rq.headers.get("x-passcode") || "").trim();
  if (!got) return R({ error: "Passcode required", need: "passcode" }, 401);
  if (!safeEq(got, String(want).trim())) return R({ error: "Wrong passcode", need: "passcode" }, 401);
  return null;
}
async function aiResearch(rq, env, ip) {
  if (rq.method !== "POST") return R({ error: "Method not allowed" }, 405);
  const provider = aiProvider(env), keyName = AI_KEY_NAME[provider];
  if (!env[keyName]) return R({ error: "AI research is not switched on yet. The owner must add the " + keyName + " secret (and set AI_PROVIDER to " + provider + ")." }, 501);
  const want = env.AI_PASSCODE || env.OCR_PASSCODE;
  if (want) { const bad = passcodeError(rq, want); if (bad) return bad; }
  if (+rq.headers.get("content-length") > 60000) return R({ error: "The summary is too large." }, 413);
  if (limited("ai" + ip, 4)) return R({ error: "Too many requests. Try again in a minute." }, 429);
  if (await dailyKey("ai", +env.AI_DAILY_CAP || 40)) return R({ error: "Daily AI limit reached. Try tomorrow." }, 429);
  const b = await rq.json().catch(() => null);
  const summary = b && b.summary;
  if (!summary || typeof summary !== "object" || Array.isArray(summary)) return R({ error: "No summary was sent." }, 400);
  const body = JSON.stringify(summary).slice(0, 40000), q = typeof b.question === "string" ? b.question.slice(0, 400) : "";
  let res;
  try { res = await callAI(env, AI_SYSTEM, "Portfolio summary (JSON):\n" + body + (q ? "\n\nUser question: " + q : "")); }
  catch (e) { return R({ error: "The AI service took too long or could not be reached. Try a shorter question." }, 504); }
  if (res.error) return R({ error: res.error }, res.status || 502);
  if (!res.text) return R({ error: "The AI service returned an empty answer. It may have declined this request; try rephrasing the question." }, 502);
  return R({ text: res.text.slice(0, 12000), provider, model: res.model, at: new Date().toISOString() });
}

// ---------- News (Google News RSS, keyword scoring) ----------
const POS = /\b(surges?|jumps?|rall(y|ies)|gains?|soars?|beats?|wins?|bags?|upgrades?|record|buyback|bonus|dividend|approval|rises?)\b/gi;
const NEG = /\b(falls?|drops?|plunges?|slumps?|crash(es)?|miss(es)?|downgrades?|probe|fraud|penalty|raid|loss|resigns?|default|ban|sinks?|tanks?)\b/gi;
const FEEDS = ["https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms", "https://economictimes.indiatimes.com/news/economy/rssfeeds/1373380680.cms", "https://www.livemint.com/rss/markets"];
async function rss(u) {
  const r = await ft(u, { headers: { "user-agent": YH.headers["user-agent"] } }, 8000);
  if (!r.ok) throw new Error("news " + r.status);
  const tag = (x, t) => ((new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`).exec(x) || [])[1] || "").replace(/<!\[CDATA\[|\]\]>/g, "").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&").trim();
  return (await r.text()).split("<item>").slice(1).map((x) => {
    const title = tag(x, "title"), link = tag(x, "link"), date = tag(x, "pubDate");
    return { title, link: link.startsWith("https://") ? link : "", date, score: (title.match(POS) || []).length - (title.match(NEG) || []).length };
  });
}
async function news(q) {
  const stock = / share$/.test(q), word = q.split(" ")[0].toLowerCase();
  const got = await Promise.allSettled(["https://news.google.com/rss/search?hl=en-IN&gl=IN&ceid=IN:en&q=" + encodeURIComponent(q + " when:7d"), ...FEEDS].map(rss));
  const seen = new Set(), all = got.flatMap((g, i) => (g.status !== "fulfilled" ? [] : i && stock ? g.value.filter((x) => x.title.toLowerCase().includes(word)) : g.value));
  if (!all.length) throw new Error("no news");
  return all.filter((x) => x.title && !seen.has(x.title) && seen.add(x.title) && !(Date.now() - new Date(x.date) > 7 * 864e5)).sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 40);
}

// ---------- Full history ----------
const IS = "TotalRevenue OperatingRevenue CostOfRevenue GrossProfit OperatingExpense OperatingIncome EBITDA EBIT InterestExpense InterestIncome OtherIncomeExpense PretaxIncome TaxProvision NetIncome BasicEPS DilutedEPS DilutedAverageShares ReconciledDepreciation".split(" ");
const BS = "TotalAssets CurrentAssets CashAndCashEquivalents AccountsReceivable Inventory NetPPE Goodwill TotalLiabilitiesNetMinorityInterest CurrentLiabilities AccountsPayable TotalDebt NetDebt StockholdersEquity RetainedEarnings WorkingCapital OperatingCashFlow InvestingCashFlow FinancingCashFlow CapitalExpenditure FreeCashFlow".split(" ");
async function history(sym) {
  const t = encodeURIComponent(tk(sym)), now = Math.floor(Date.now() / 1000);
  const get = async (p) => {
    const types = [...IS, ...BS].map((x) => p + x).join(",");
    const r = await yf(`https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/${t}?symbol=${t}&type=${types}&merge=false&period1=493590046&period2=${now}`);
    if (!r.ok) throw new Error("yahoo " + r.status);
    const o = {};
    for (const x of (await r.json())?.timeseries?.result || []) {
      const k = x.meta?.type?.[0];
      for (const e of (k && x[k]) || []) if (typeof e?.reportedValue?.raw === "number") (o[e.asOfDate] ||= {})[k.slice(p.length)] = e.reportedValue.raw;
    }
    return o;
  };
  const [quarterly, annual, r] = await Promise.all([get("quarterly"), get("annual"), yf(`https://query1.finance.yahoo.com/v8/finance/chart/${t}?range=max&interval=1mo&events=div,splits`)]);
  if (!r.ok) throw new Error("yahoo " + r.status);
  const res = (await r.json())?.chart?.result?.[0] || {}, ev = res.events || {};
  const px = res.indicators?.adjclose?.[0]?.adjclose || res.indicators?.quote?.[0]?.close || [];
  const monthly = (res.timestamp || []).map((x, i) => [x, px[i]]).filter((x) => x[1] > 0).slice(-133);
  const list = (o, f) => Object.values(o || {}).sort((a, b) => b.date - a.date).map((e) => [new Date((e.date + 19800) * 1000).toISOString().slice(0, 10), f(e)]);
  return { monthly, quarterly, annual, dividends: list(ev.dividends, (e) => e.amount), splits: list(ev.splits, (e) => e.splitRatio) };
}

// Last 63 closes, rebased to 100 at the start of the window and aligned to the end (null before the window begins).
function alignedSeries(c) {
  const k = Math.min(63, c.length), base = c[c.length - k], out = Array(63).fill(null);
  for (let i = 0; i < k; i++) out[63 - k + i] = +((c[c.length - k + i] / base) * 100).toFixed(2);
  return out;
}
async function idxOf(sym) {
  const r = await yf(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=3mo&interval=1d`);
  if (!r.ok) throw new Error("yahoo " + r.status);
  const c = ((await r.json())?.chart?.result?.[0]?.indicators?.quote?.[0]?.close || []).filter((x) => typeof x === "number" && x > 0);
  if (c.length < 44) throw new Error("not enough history");
  return alignedSeries(c);
}
// Sector momentum: percentage returns over 5, 10, 15, 21 and 42 trading days (about 1, 2, 3 weeks and 1, 2 months).
async function returnsOf(sym) {
  const r = await yf(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(tk(sym))}?range=3mo&interval=1d`);
  if (!r.ok) throw new Error("yahoo " + r.status);
  const closes = ((await r.json())?.chart?.result?.[0]?.indicators?.quote?.[0]?.close || []).filter((x) => typeof x === "number" && x > 0);
  const n = closes.length;
  if (n < 44) throw new Error("not enough history");
  const last = closes[n - 1], back = (k) => +((last / closes[n - 1 - k] - 1) * 100).toFixed(2);
  return { w1: back(5), w2: back(10), w3: back(15), m1: back(21), m2: back(42), series: alignedSeries(closes) };
}

// Splits and bonus issues from Yahoo's chart API (the same source as prices), so it does not depend on the fundamentals feed.
async function splitsOf(sym) {
  const r = await yf(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(tk(sym))}?range=max&interval=1mo&events=div,split`);
  if (!r.ok) throw new Error("yahoo " + r.status);
  const res = (await r.json())?.chart?.result?.[0] || {};
  const splits = Object.values(res.events?.splits || {}).sort((a, b) => a.date - b.date).map((e) => [new Date((e.date + 19800) * 1000).toISOString().slice(0, 10), e.splitRatio]);
  const dividends = Object.values(res.events?.dividends || {}).sort((a, b) => a.date - b.date).map((e) => [new Date((e.date + 19800) * 1000).toISOString().slice(0, 10), e.amount]);
  return { splits, dividends };
}

// ---------- Router ----------
// ---- Server-side alerts. Needs the KV binding named ALERTS (the old name DALALLENS_ALERTS is accepted too). Without it, alerts stay in the browser. ----
const kvOf = (env) => env.ALERTS || env.DALALLENS_ALERTS || null;
const SITE = (env) => String(env.SITE_URL || "https://dalallens.juinaturals.com");
const BRIEF_CRON = "30 3 * * 1-5";   // 09:00 IST on weekdays: the morning brief. Must match wrangler.jsonc exactly.
const NEWS_CRON = "2-59/5 3-10 * * 1-5";   // every 5 minutes (saves KV quota): the news watch only. Must match wrangler.jsonc exactly.
const DIGEST_CRON = "7 10 * * 1-5";   // 15:37 IST on weekdays, just after the close. Must match wrangler.jsonc exactly.
const withTimeout = (p, ms) => new Promise((res) => { const t = setTimeout(() => res(null), ms); p.then((v) => { clearTimeout(t); res(v); }, () => { clearTimeout(t); res(null); }); });

async function alertsApi(rq, env, ip) {
  const kv = kvOf(env);
  if (!kv) return R({ error: "Server alerts are not switched on. Alerts still work while the chart page is open." }, 503);
  if (limited("al" + ip, 40)) return R({ error: "Too many requests. Try again in a minute." }, 429);
  const url = new URL(rq.url);
  // With login on, alerts belong to the logged-in user, whatever "client" the request names.
  const uid = authOn(env) ? await sessionUser(rq, env) : "";
  if (authOn(env) && !uid) return R({ error: "Please log in", need: "login" }, 401);
  const owner = await ownerUid(env);
  if (rq.method === "POST" && owner && uid !== owner) return R({ error: "Server alerts go to the owner's Telegram, so only the owner can create them." }, 403);
  if (rq.method === "GET") {
    const client = uid || url.searchParams.get("client") || "";
    if (!clientOk(client)) return R({ error: "Bad client" }, 400);
    return R({ alerts: (await kv.get(keyFor(client), "json")) || [] });
  }
  if (rq.method === "POST") {
    let body;
    try { body = await rq.json(); } catch (e) { return R({ error: "Bad request" }, 400); }
    if (uid && body) body.client = uid;
    if (!clientOk(body && body.client)) return R({ error: "Bad client" }, 400);
    const v = validateAlert(body);
    if (v.error) return R({ error: v.error }, 400);
    const list = prune((await kv.get(keyFor(body.client), "json")) || []);
    if (activeCount(list) >= ALERT_LIMIT) return R({ error: "You can keep up to " + ALERT_LIMIT + " active alerts." }, 400);
    // Record the price now, so the first check can already tell which side of the level it started on.
    const price = await withTimeout(livePrice(v.sym), 4000);
    const alert = { id: crypto.randomUUID().slice(0, 12), sym: v.sym, op: v.op, value: v.value, created: Date.now(), lastPrice: price, fired: false, firedAt: null };
    list.push(alert);
    await kv.put(keyFor(body.client), JSON.stringify(list));
    return R({ ok: true, alert, nowPrice: price, note: alreadyPastNote(alert, price) });
  }
  if (rq.method === "DELETE") {
    const client = uid || url.searchParams.get("client") || "", id = url.searchParams.get("id") || "";
    if (!clientOk(client)) return R({ error: "Bad client" }, 400);
    const list = ((await kv.get(keyFor(client), "json")) || []).filter((a) => a.id !== id);
    await kv.put(keyFor(client), JSON.stringify(list));
    return R({ ok: true });
  }
  return R({ error: "Method not allowed" }, 405);
}

// Prices for many symbols with as few outside calls as possible: one NSE list, then Yahoo only for what NSE lacks.
async function yahooPrice(s) {
  try {
    const x = await chart(symFor(s), "5d"), p = x.meta && x.meta.regularMarketPrice;
    return typeof p === "number" ? p : x.c.length ? x.c[x.c.length - 1] : null;
  } catch (e) { return null; }
}
async function livePrices(syms) {
  const out = new Map(), want = [...new Set(syms)];
  if (!want.length) return out;
  const bulk = await nseBulk(want);
  for (const [s, r] of Object.entries(bulk)) if (Number(r.x.p) > 0) out.set(s, +r.x.p);
  const rest = want.filter((s) => !out.has(s)).slice(0, 40);
  for (let i = 0; i < rest.length; i += 6) await Promise.all(rest.slice(i, i + 6).map(async (s) => { const p = await yahooPrice(s); if (p != null) out.set(s, p); }));
  return out;
}
const livePrice = async (s) => (await livePrices([s])).get(s) ?? null;

// Sends one Telegram message. Never throws and never exposes the token; says which step failed.
async function tgSend(env, text) {
  if (!env.TG_TOKEN || !env.TG_CHAT) return { ok: false, step: "secrets", error: "TG_TOKEN or TG_CHAT is not set on this Worker." };
  try {
    const r = await ft(`https://api.telegram.org/bot${env.TG_TOKEN}/sendMessage`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chat_id: env.TG_CHAT, text, parse_mode: "HTML", disable_web_page_preview: true }) }, 10000);
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.ok !== false) return { ok: true };
    const d = String(j.description || "HTTP " + r.status).slice(0, 200);
    console.log("Telegram error", r.status, d);
    return { ok: false, status: r.status, error: d, step: r.status === 401 || r.status === 404 ? "token" : /chat not found|can't initiate|blocked|Forbidden/i.test(d) ? "chat" : "telegram" };
  } catch (e) {
    console.log("Telegram could not be reached", (e && e.name) || "error");
    return { ok: false, step: "network", error: "Could not reach Telegram." };
  }
}
const TG_HINT = { secrets: "Add the TG_TOKEN and TG_CHAT secrets in Cloudflare, then deploy.", token: "TG_TOKEN is wrong or was revoked. Copy it again from @BotFather.", chat: "Open your bot in Telegram and press Start, then check that TG_CHAT is the id shown by getUpdates.", network: "Telegram could not be reached. Try again.", telegram: "Telegram refused the message." };

async function alertKeys(kv) {
  const keys = [];
  let cursor;
  do {
    const r = await kv.list({ prefix: "a:", cursor });
    keys.push(...r.keys.map((k) => k.name));
    cursor = r.list_complete ? undefined : r.cursor;
  } while (cursor);
  return keys.slice(0, 200);
}

// The 5-minute check. opt.simulate: pretend every alert already sat on the other side of its level, change nothing,
// and send clearly marked test messages. That tests the whole chain while the market is closed.
// With login on and OWNER_PHONE set, only the owner's alerts may use the owner's Telegram chat.
async function ownerUid(env) {
  const phone = authOn(env) ? cleanPhone(env.OWNER_PHONE) : "";
  return phone ? userId(env, phone) : "";
}
async function runAlerts(env, opt = {}) {
  const kv = kvOf(env);
  if (!kv) return { skipped: "no ALERTS binding" };
  const owner = await ownerUid(env);
  const keys = (await alertKeys(kv)).filter((k) => !owner || k === "a:" + owner), snap = [];
  for (const key of keys) snap.push([key, (await kv.get(key, "json")) || []]);
  const syms = [...new Set(snap.flatMap(([, l]) => l.filter((a) => !a.fired).map((a) => a.sym)))].slice(0, 100);
  const prices = await livePrices(syms);
  const res = { clients: keys.length, symbols: syms.length, priced: prices.size, checked: 0, fired: 0, written: 0, sent: 0, failed: 0, detail: [] };
  for (const [key, first] of snap) {
    if (!first.some((a) => !a.fired)) continue;
    // Read again right before saving, so an alert added or removed while prices were loading is not lost.
    const raw = opt.simulate ? first : ((await kv.get(key, "json")) || []), before = opt.simulate ? raw : prune(raw);
    let list = before;
    const firedHere = [];
    for (const s of new Set(before.filter((a) => !a.fired).map((a) => a.sym))) {
      const p = prices.get(s);
      if (p == null) { if (opt.simulate) before.filter((a) => a.sym === s && !a.fired).forEach((a) => res.detail.push({ sym: s, op: a.op, value: a.value, price: null, wouldFire: false })); continue; }
      const base = opt.simulate ? list.map((a) => (a.sym === s && !a.fired ? { ...a, lastPrice: a.op === "above" ? 0 : 1e12 } : a)) : list;
      const r = evaluateAlerts(base, s, p, Date.now());
      res.checked++;
      if (opt.simulate) { list.filter((a) => a.sym === s && !a.fired).forEach((a) => res.detail.push({ sym: s, op: a.op, value: a.value, price: p, wouldFire: r.fired.some((f) => f.id === a.id) })); firedHere.push(...r.fired.map((f) => ({ ...f, _p: p }))); }
      else { list = r.alerts; firedHere.push(...r.fired.map((f) => ({ ...f, _p: p }))); }
    }
    if (!opt.simulate && (firedHere.length || needsSave(raw, list))) { await kv.put(key, JSON.stringify(list)); res.written++; }
    for (const a of firedHere.slice(0, opt.simulate ? 5 : 30)) {
      res.fired++;
      const t = await tgSend(env, alertMessage(a, a._p, SITE(env), !!opt.simulate));
      if (t.ok) res.sent++; else { res.failed++; res.tgError = t; }
    }
  }
  if (!opt.simulate) await kv.put("m:lastrun", JSON.stringify({ at: Date.now(), clients: res.clients, checked: res.checked, fired: res.fired, priced: res.priced, symbols: res.symbols })).catch(() => {});
  return res;
}

// ---- Telegram market feed ----
// Your stocks (morning brief list and alert symbols) first, then the whole market. Facts only, no buy or sell advice.
const SHARP_DAY_PCT = 5, SHARP_5MIN_PCT = 2, SHARP_MIN_VOLUME = 100000, SHARP_DAILY_CAP = 40;
const assetJson = async (env, name) => { try { const r = await env.ASSETS.fetch(new Request(SITE(env) + "/" + name)); return r.ok ? await r.json() : null; } catch (e) { return null; } };
async function myStocks(kv) {
  const mine = new Set(((await kv.get("briefprefs", "json")) || {}).syms || []);
  for (const key of await alertKeys(kv)) for (const a of ((await kv.get(key, "json")) || [])) if (a && a.sym) mine.add(a.sym);
  return mine;
}
// ---------- News watch: every minute in market hours ----------
// Outlets and the exchange announcements are checked each minute. Each new headline is stored once per day (gzip, one write
// per run, kept 120 days). Alerts go only to holdings, only for new headlines with a clear direction.
// The archive keeps public headlines, their category and the public stocks they name. Holdings are never stored in it.
// Feeds are listed in RSS_FEEDS in newswatch-core.mjs. Check any new one with /api/news/sources after deploy.
const NW_RSS = RSS_FEEDS.filter((f) => isFeedUrl(f.u));   // from newswatch-core.mjs, which holds the list

const NW_ANN = { id: "nse-announcements", u: "https://www.nseindia.in/api/corporate-announcements?index=equities", src: 3 };
const NW_TTL = 120 * 86400;
const NSE_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const GN = (q) => "https://news.google.com/rss/search?hl=en-IN&gl=IN&ceid=IN:en&q=" + encodeURIComponent(q + " when:1d");
const nwEsc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
let NW_STOCKS = null, NW_STOCKS_AT = 0, NW_COOKIE = "", NW_COOKIE_AT = 0;
async function stockIndex(env) {
  if (!NW_STOCKS || Date.now() - NW_STOCKS_AT > 6 * 3600000) {
    const d = await assetJson(env, "data-list.json");
    const stocks = (d && d.stocks) || [];
    NW_STOCKS = { index: buildIndex(stocks), nameOf: new Map(stocks.map((x) => [x.symbol, x.name])) };
    NW_STOCKS_AT = Date.now();
  }
  return NW_STOCKS;
}
// NSE needs the cookie from its homepage. Kept for ten minutes.
async function nseCookie() {
  if (NW_COOKIE && Date.now() - NW_COOKIE_AT < 10 * 60000) return NW_COOKIE;
  try {
    const r = await ft("https://www.nseindia.in/", { headers: { "user-agent": NSE_UA, accept: "text/html" } }, 8000);
    NW_COOKIE = (typeof r.headers.getSetCookie === "function" ? r.headers.getSetCookie() : []).map((c) => c.split(";")[0]).join("; ");
  } catch (e) { NW_COOKIE = ""; }
  NW_COOKIE_AT = Date.now();
  return NW_COOKIE;
}
// One source. Returns { ok, status, items }. Never throws.
async function nwGet(u, kind, src, withCookie = false) {
  try {
    const headers = { "user-agent": withCookie ? NSE_UA : YH.headers["user-agent"], accept: kind === "json" ? "application/json" : "application/rss+xml, application/xml, text/xml, */*" };
    if (withCookie) { headers.referer = "https://www.nseindia.in/"; const c = await nseCookie(); if (c) headers.cookie = c; }
    const r = await ft(u, { headers }, 8000);
    if (!r.ok) return { ok: false, status: r.status, items: [] };
    const body = await r.text();
    return { ok: true, status: r.status, items: kind === "json" ? parseAnnouncements(JSON.parse(body), src) : parseFeed(body, src) };
  } catch (e) { return { ok: false, status: 0, items: [] }; }
}
async function gzipBuf(text) {
  const s = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Response(s).arrayBuffer();
}
async function gunzipText(buf) {
  const s = new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(s).text();
}
async function runNewsWatch(env) {
  const kv = kvOf(env);
  if (!kv || !isOpen()) return { skipped: "market closed or no store" };
  const day = istDate(), key = "nw:" + day;
  const { index, nameOf } = await stockIndex(env);
  const stored = await kv.get(key, "arrayBuffer");
  const prev = stored ? decodeDay(await gunzipText(stored)) : { cursor: 0, items: [] };
  const mine = await myStocks(kv);
  // Rotate through holdings, five per run, so each run stays a small set of requests
  const held = [...mine].filter((s) => nameOf.has(s)).sort();
  const pick = held.length ? [...new Set([0, 1, 2, 3, 4].map((i) => held[(prev.cursor + i) % held.length]))] : [];
  const nextCursor = held.length ? (prev.cursor + pick.length) % held.length : 0;
  const jobs = [
    ...NW_RSS.map((f) => nwGet(f.u, "rss", f.src)),
    nwGet(NW_ANN.u, "json", NW_ANN.src, true),
    nwGet(GN("Indian stock market NSE today"), "rss", 2),
    ...pick.map((s) => nwGet(GN((nameOf.get(s) || s) + " share"), "rss", 2)),
  ];
  const results = await Promise.all(jobs);
  // Duplicate check: same fingerprint, or the same story with the same direction (outlets reword the same event)
  const seenFp = new Set(prev.items.map((x) => fingerprint(x.t)));
  const seenTok = prev.items.map((x) => ({ tok: storyTokens(x.t), dir: x.dir }));
  const fresh = [];
  for (const r of results) for (const it of r.items) {
    const fp = fingerprint(it.t);
    if (!fp || seenFp.has(fp)) continue;
    const im = impact(it.t), tok = storyTokens(it.t);
    if (seenTok.some((o) => o.dir === im.dir && sameStory(o.tok, tok))) continue;
    seenFp.add(fp); seenTok.push({ tok, dir: im.dir });
    fresh.push({ ts: it.ts, src: it.src, dir: im.dir, conf: im.conf, cat: im.cat, syms: it.syms || mentions(it.t, index), t: it.t.slice(0, 200), u: it.u });
  }
  if (fresh.length || nextCursor !== prev.cursor) {
    await kv.put(key, await gzipBuf(encodeDay(nextCursor, prev.items.concat(fresh))), { expirationTtl: NW_TTL });
  }
  const alerts = fresh.filter((f) => f.dir !== 0 && f.conf !== "None" && f.syms.some((s) => mine.has(s)));
  let sent = 0, failed = 0;
  for (const a of alerts.slice(0, 10)) {
    const s = a.syms.find((x) => mine.has(x));
    const text = `📰 <b>${nwEsc(s)}</b> ${nwEsc(nameOf.get(s) || "")} · ${a.conf} · ${a.dir > 0 ? "positive" : "negative"} · ${nwEsc(categoryLabel(a.cat))}\n${nwEsc(a.t)}${a.u ? "\n" + nwEsc(a.u) : ""}\n<i>Headline wording only. Not advice.</i>`;
    const r = await tgSend(env, text);
    if (r.ok) sent++; else failed++;
  }
  return { sources: jobs.length, ok: results.filter((r) => r.ok).length, fresh: fresh.length, alerts: alerts.length, sent, failed };
}

// Source health for the portal (no holdings, no personal data). Cached for five minutes.
async function newsSources(rq, env, ip) {
  if (limited("ns" + ip, 20)) return R({ error: "Too many requests. Try again in a minute." }, 429);
  const out = await cached("nwsrc", 300, async () => {
    const rows = [];
    for (const f of NW_RSS) {
      const r = await nwGet(f.u, "rss", f.src);
      rows.push({ id: f.id, ok: r.ok, status: r.status, items: r.items.length, newest: r.items.length ? new Date(Math.max(...r.items.map((x) => x.ts))).toISOString() : null });
    }
    const a = await nwGet(NW_ANN.u, "json", NW_ANN.src, true);
    let keys = [];
    try { const c = await nseCookie(); const r = await ft(NW_ANN.u, { headers: { "user-agent": NSE_UA, referer: "https://www.nseindia.in/", ...(c ? { cookie: c } : {}) } }, 8000); const j = await r.json(); const row = (Array.isArray(j) ? j : (j && (j.data || j.announcements)) || [])[0]; keys = row ? Object.keys(row).slice(0, 20) : []; } catch (e) { keys = []; }
    rows.push({ id: NW_ANN.id, ok: a.ok, status: a.status, items: a.items.length, fields: keys, note: a.ok && !a.items.length ? "Answered with no rows that match the expected fields. The fields list shows what NSE sends." : "" });
    const g = await nwGet(GN("Indian stock market NSE today"), "rss", 2);
    rows.push({ id: "google-news", ok: g.ok, status: g.status, items: g.items.length });
    return rows;
  });
  return R({ sources: out, at: new Date().toISOString() }, 200, "public, max-age=120");
}

// Archive for the weekly evidence script. Public headlines only: no holdings, no alert data.
async function newsArchive(rq, env, ip) {
  const kv = kvOf(env);
  if (!kv) return R({ error: "Archive is not switched on." }, 503);
  if (limited("na" + ip, 30)) return R({ error: "Too many requests. Try again in a minute." }, 429);
  const day = new URL(rq.url).searchParams.get("day") || "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return R({ error: "Give the day as YYYY-MM-DD" }, 400);
  const buf = await kv.get("nw:" + day, "arrayBuffer");
  if (!buf) return R({ error: "No archive for that day" }, 404);
  return new Response(await gunzipText(buf), { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } });
}

// Every 5 minutes in market hours: stocks that moved a lot today or in the last ~5 minutes. Each stock is sent at most once per hour per direction.
// Autopilot paper holdings: Telegram when a stop or target is near or crossed, once a day each. Needs KV so it can't repeat.
async function runAutopilotWatch(env) {
  const kv = kvOf(env);
  if (!kv || !isOpen()) return { skipped: "market closed" };
  const state = await assetJson(env, "autopilot.json"), held = (state && state.pos) || [];
  if (!held.length) return { skipped: "no holdings" };
  const prices = await livePrices(held.map((p) => p.sym)), key = "apwatch:" + istDate();
  const seen = new Set(JSON.parse((await kv.get(key)) || "[]")), lines = [], ids = [];
  const esc = (v) => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  for (const p of held) {
    const v = prices.get(p.sym);
    if (!v) continue;
    const hit = v <= p.stop ? "stop crossed" : p.target && v >= p.target ? "target reached" : v <= p.stop * 1.02 ? "within 2% of stop" : null;
    if (!hit || seen.has(p.sym + hit)) continue;
    ids.push(p.sym + hit);
    lines.push(`<b>${esc(p.sym)}</b> ${hit}: price ${v}, stop ${p.stop.toFixed(2)}`);
  }
  if (!lines.length) return { sent: 0 };
  const r = await tgSend(env, "Autopilot (paper), prices may be delayed\n" + lines.join("\n"));
  if (r.ok) await kv.put(key, JSON.stringify([...seen, ...ids]), { expirationTtl: 172800 });
  return { sent: r.ok ? lines.length : 0 };
}

async function runSharpMoves(env) {
  const kv = kvOf(env);
  if (!kv || !isOpen()) return { skipped: "market closed" };
  let all;
  try { all = await cached("nseall", 60, () => nseEquities({ limit: 5000 }), (v) => !!(v && v.stocks && v.stocks.length)); }
  catch (e) { return { skipped: "NSE not reachable" }; }
  const now = Date.now(), prev = await kv.get("m:snap", "json");
  const before = prev && now - prev.t < 12 * 60000 ? prev.p : null;
  const mine = await myStocks(kv), snap = {}, rows = [];
  for (const x of all.stocks) {
    if (x.ser !== "EQ" || !(Number(x.p) > 0)) continue;
    snap[x.s] = +x.p;
    const day = x.chp == null || !isFinite(+x.chp) ? null : +x.chp;
    const five = before && before[x.s] ? (+x.p / before[x.s] - 1) * 100 : null;
    const sharp = (day != null && Math.abs(day) >= SHARP_DAY_PCT) || (five != null && Math.abs(five) >= SHARP_5MIN_PCT);
    if (!sharp) continue;
    if (!mine.has(x.s) && (Number(x.v) || 0) < SHARP_MIN_VOLUME) continue;
    rows.push({ s: x.s, chp: day, five, price: +x.p, mine: mine.has(x.s), dir: (five != null ? five : day) >= 0 ? "up" : "down" });
  }
  await kv.put("m:snap", JSON.stringify({ t: now, p: snap })).catch(() => {});
  const hour = Math.floor(now / 3600000), fresh = [];
  for (const r of rows.sort((a, b) => Number(b.mine) - Number(a.mine) || Math.abs(b.chp || 0) - Math.abs(a.chp || 0))) {
    const k = "m:sent:" + hour + ":" + r.s + ":" + r.dir;
    if (await kv.get(k)) continue;
    fresh.push({ ...r, k });
    if (fresh.length >= 12) break;
  }
  if (!fresh.length) return { sent: 0 };
  // Daily cap so a very volatile day cannot flood the chat (sharp-move messages only).
  const dayKey = "m:count:" + new Date(now + 19800000).toISOString().slice(0, 10);
  const used = Number((await kv.get(dayKey)) || 0);
  if (used >= SHARP_DAILY_CAP) return { sent: 0, skipped: "daily cap reached" };
  const t = await tgSend(env, sharpMovesMessage({ at: now, moves: fresh, site: SITE(env) }));
  if (t.ok) {
    for (const r of fresh) await kv.put(r.k, "1", { expirationTtl: 7200 }).catch(() => {});
    await kv.put(dayKey, String(used + 1), { expirationTtl: 2 * 86400 }).catch(() => {});
  }
  return t.ok ? { sent: fresh.length } : { sent: 0, tgError: t };
}

// End of day table: your stocks, top movers in the market, and the nightly reversal signals.
async function runEndOfDay(env) {
  const kv = kvOf(env);
  let all = null;
  try { all = await cached("nseall", 900, () => nseEquities({ limit: 5000 }), (v) => !!(v && v.stocks && v.stocks.length)); } catch (e) { all = null; }
  const eq = all ? all.stocks.filter((x) => x.ser === "EQ" && Number(x.p) > 0 && x.chp != null && isFinite(+x.chp)) : [];
  const byChg = [...eq].sort((a, b) => +b.chp - +a.chp).map((x) => ({ s: x.s, chp: +x.chp, price: +x.p }));
  const mine = kv ? await myStocks(kv) : new Set();
  const holdings = byChg.filter((r) => mine.has(r.s));
  const rev = (await assetJson(env, "reversals.json"))?.rows || [];
  const reversals = rev.filter((r) => r && r.s && r.side && (Number(r.sc) || 0) > 0).sort((a, b) => (b.sc || 0) - (a.sc || 0)).slice(0, 5).map((r) => ({ s: r.s, side: r.side, sc: r.sc, price: r.p }));
  const ist = new Date(Date.now() + 19800000);
  const text = endOfDayMessage({ dateText: ist.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }), gainers: byChg.slice(0, 5), losers: byChg.slice(-5).reverse(), reversals, holdings, site: SITE(env) });
  return text ? tgSend(env, text) : { ok: true, skipped: "nothing to report" };
}

// Weekday summary after the close: pending alerts nearest to firing, and what fired today.
async function runDigest(env) {
  const kv = kvOf(env);
  if (!kv) return { skipped: "no ALERTS binding" };
  const lists = [];
  for (const key of await alertKeys(kv)) lists.push(...((await kv.get(key, "json")) || []));
  const pending = lists.filter((a) => !a.fired), prices = await livePrices(pending.map((a) => a.sym));
  const ist = new Date(Date.now() + 19800000), day0 = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - 19800000;
  const text = digestMessage(pending.map((a) => ({ ...a, price: prices.get(a.sym) ?? null })), lists.filter((a) => a.fired && a.firedAt >= day0), ist.toISOString().slice(0, 10), SITE(env));
  const sent = text ? await tgSend(env, text) : { ok: true, skipped: "nothing to report" };
  await runEndOfDay(env).catch(() => null);
  return sent;
}

// Morning brief to Telegram. The portal saves which stocks you hold (owner passcode needed); the 09:00 IST run reads the nightly scan and results calendar.
async function runBrief(env) {
  const kv = kvOf(env);
  if (!kv) return { skipped: "no ALERTS binding" };
  const prefs = await kv.get("briefprefs", "json");
  if (!prefs || !prefs.on || !(prefs.syms || []).length) return { skipped: "morning brief is not switched on" };
  const get = async (name) => { try { const r = await env.ASSETS.fetch(new Request(SITE(env) + "/" + name)); return r.ok ? await r.json() : null; } catch (e) { return null; } };
  const [patterns, calendar] = await Promise.all([get("patterns-daily.json"), get("calendar.json")]);
  const ist = new Date(Date.now() + 19800000), todayISO = ist.toISOString().slice(0, 10);
  const dateText = ist.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  const text = briefMessage({ syms: prefs.syms, patterns, calendar, todayISO, dateText, site: SITE(env) });
  const items = [];
  for (const s of (prefs.syms || []).slice(0, 6)) {
    try { for (const it of (await news(s + " share")).slice(0, 2)) { let src = ""; try { src = new URL(it.link).hostname.replace(/^www\./, ""); } catch (e) {} items.push({ s, title: it.title, src }); } } catch (e) { /* no news for this stock */ }
  }
  const news_ = newsMessage({ dateText, items, site: SITE(env) });
  if (news_) await tgSend(env, news_);
  return text ? tgSend(env, text) : { ok: true, skipped: "nothing to report" };
}
async function briefPrefs(rq, env, ip) {
  if (rq.method !== "POST") return R({ error: "Method not allowed" }, 405);
  const bad = adminError(rq, env); if (bad) return bad;
  const kv = kvOf(env); if (!kv) return R({ error: "Server alerts are not switched on (no ALERTS binding)." }, 503);
  if (limited("bp" + ip, 12)) return R({ error: "Too many requests. Try again in a minute." }, 429);
  const b = await rq.json().catch(() => ({}));
  const syms = [...new Set((Array.isArray(b.syms) ? b.syms : []).map((s) => String(s).toUpperCase()).filter((s) => /^[A-Z0-9&_.-]{1,20}$/.test(s)))].slice(0, 80);
  const on = b.on !== false;
  await kv.put("briefprefs", JSON.stringify({ syms, on, at: Date.now() }));
  return R({ ok: true, count: syms.length, on });
}
async function briefSend(rq, env, ip) {
  if (rq.method !== "POST") return R({ error: "Method not allowed" }, 405);
  const bad = adminError(rq, env); if (bad) return bad;
  if (limited("bs" + ip, 6)) return R({ error: "Too many requests. Try again in a minute." }, 429);
  const r = await runBrief(env);
  if (r.ok || r.skipped) return R({ ok: true, ...r });
  return R({ ok: false, step: r.step, error: r.error, hint: TG_HINT[r.step] }, 200);
}

// Owner-only tools. Off until the ADMIN_PASSCODE secret is added.
function adminError(rq, env) {
  if (!env.ADMIN_PASSCODE) return R({ error: "Add a secret named ADMIN_PASSCODE in Cloudflare (any password you choose), then try again.", need: "setup" }, 501);
  return passcodeError(rq, env.ADMIN_PASSCODE);
}
async function telegramTest(rq, env, ip) {
  if (rq.method !== "POST") return R({ error: "Method not allowed" }, 405);
  const bad = adminError(rq, env); if (bad) return bad;
  if (limited("tg" + ip, 6)) return R({ error: "Too many requests. Try again in a minute." }, 429);
  const t = await tgSend(env, "✅ DalalLens test message. Telegram alerts are connected.\n" + new Date(Date.now() + 19800000).toISOString().replace("T", " ").slice(0, 16) + " IST");
  return R(t.ok ? { ok: true } : { ok: false, step: t.step, error: t.error, hint: TG_HINT[t.step] }, 200);
}
async function alertsRun(rq, env, ip) {
  if (rq.method !== "POST") return R({ error: "Method not allowed" }, 405);
  const bad = adminError(rq, env); if (bad) return bad;
  if (!kvOf(env)) return R({ error: "Server alerts are not switched on (no ALERTS binding)." }, 503);
  if (limited("ar" + ip, 6)) return R({ error: "Too many requests. Try again in a minute." }, 429);
  const b = await rq.json().catch(() => ({}));
  const r = await runAlerts(env, { simulate: !!(b && b.simulate) });
  if (r.tgError) r.hint = TG_HINT[r.tgError.step];
  return R({ ok: true, simulate: !!(b && b.simulate), ...r });
}

// Cross-device sync: one JSON blob per secret code, stored in the same KV namespace as alerts. The code is the only key.
async function syncApi(rq, env, url) {
  const c = url.searchParams.get("c") || "", on = authOn(env);
  let uid = on ? await sessionUser(rq, env) : "";
  // The daily record-calls job cannot use WhatsApp. Its secret code reaches the owner's data and nobody else's.
  const phone = cleanPhone(env.OWNER_PHONE);
  if (on && !uid && phone && /^[a-z0-9]{20,40}$/.test(c) && c === String(env.DL_SYNC_CODE || "").trim().toLowerCase()) uid = await userId(env, phone);
  if (on && !uid) {
    // Says why the job's code was refused. Fixed texts only: no value of any secret is ever returned.
    const saved = String(env.DL_SYNC_CODE || "").trim().toLowerCase();
    const why = !c ? undefined : !phone ? "OWNER_PHONE is missing or not a full phone number on the Worker."
      : !saved ? "DL_SYNC_CODE is missing on the Worker."
      : !/^[a-z0-9]{20,40}$/.test(saved) ? "DL_SYNC_CODE on the Worker must be 20 to 40 letters and numbers only."
      : "The code sent does not match DL_SYNC_CODE on the Worker.";
    return R({ error: "Please log in", need: "login", why }, 401);
  }
  if ((!on && !/^[a-z0-9]{20,40}$/.test(c)) || !env.ALERTS) return R({ error: "Sync is not available" }, 400);
  const key = on ? "sync:u:" + uid : "sync:" + c;   // logged in: the key comes from the session, never from the request
  if (rq.method === "GET") return new Response((await env.ALERTS.get(key)) || "{}", { headers: { "content-type": "application/json", "cache-control": "no-store" } });
  if (rq.method === "PUT") {
    const t = await rq.text();
    if (t.length > 1000000) return R({ error: "Too much data to sync" }, 413);
    try { if (typeof JSON.parse(t).keys !== "object") throw 0; } catch (e) { return R({ error: "Bad data" }, 400); }
    await env.ALERTS.put(key, t);
    return R({ ok: true });
  }
  return R({ error: "Method not allowed" }, 405);
}

// ---------- NSE website access (cookie session) for the smart-money probe and price-band lookup ----------
let NSEC = "", NSECT = 0;
const NSEH = { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36", "accept-language": "en-US,en;q=0.9", referer: "https://www.nseindia.com/" };
async function nseWarm(force) {
  if (!force && NSEC && Date.now() - NSECT < 300000) return NSEC;
  try {
    const r = await ft("https://www.nseindia.com/", { headers: { ...NSEH, accept: "text/html" } }, 12000);
    const sc = typeof r.headers.getSetCookie === "function" ? r.headers.getSetCookie() : [];
    NSEC = sc.map((c) => c.split(";")[0]).join("; "); NSECT = Date.now();
  } catch (e) { NSEC = ""; }
  return NSEC;
}
async function nseGet(u, asText) {
  const go = async () => ft(u, { headers: { ...NSEH, accept: asText ? "text/csv,*/*" : "application/json,*/*", ...(NSEC ? { cookie: NSEC } : {}) } }, 12000);
  await nseWarm(false);
  let r = await go();
  if (r.status === 401 || r.status === 403) { await nseWarm(true); r = await go(); }
  return r;
}
async function nseBand(sym) {
  const r = await nseGet("https://www.nseindia.com/api/quote-equity?symbol=" + encodeURIComponent(sym));
  if (!r.ok) return null;
  const j = await r.json().catch(() => null), pi = j && j.priceInfo; if (!pi) return null;
  const b = String(pi.pPriceBand == null ? "" : pi.pPriceBand).trim(), band = /^\d+(\.\d+)?$/.test(b) ? +b : /no band/i.test(b) ? 0 : null;
  const n = (v) => { const x = parseFloat(String(v == null ? "" : v).replace(/,/g, "")); return Number.isFinite(x) ? x : null; };
  const sv = j.securityInfo && j.securityInfo.surveillance || {};
  return { band, upper: n(pi.upperCP), lower: n(pi.lowerCP), prev: n(pi.previousClose ?? pi.basePrice), last: n(pi.lastPrice), surv: sv.surv && sv.surv !== "-" ? String(sv.surv) : "", desc: sv.desc && sv.desc !== "-" ? String(sv.desc) : "" };
}
async function instProbe() {
  const now = new Date(Date.now() + 19800000), p2 = (n) => String(n).padStart(2, "0"), dmy = (d) => p2(d.getUTCDate()) + "-" + p2(d.getUTCMonth() + 1) + "-" + d.getUTCFullYear(), from = new Date(Date.now() + 19800000 - 14 * 864e5);
  const A = "https://nsearchives.nseindia.com/content/equities/", W = "https://www.nseindia.com/api/";
  const tests = [
    ["FII / DII flows", W + "fiidiiTradeReact", false, (b) => parseFiiDii(JSON.parse(b)).rows.length],
    ["Bulk deals (archive CSV)", A + "bulk.csv", true, (b) => parseDealsCsv(b, "bulk").rows.length],
    ["Block deals (archive CSV)", A + "block.csv", true, (b) => parseDealsCsv(b, "block").rows.length],
    ["Bulk and block deals (JSON)", W + "snapshot-capital-market-largedeal", false, (b) => parseDealsJson(JSON.parse(b)).rows.length],
    ["Insider trading disclosures", W + "corporates-pit?index=equities&from_date=" + dmy(from) + "&to_date=" + dmy(now), false, (b) => parsePit(JSON.parse(b)).rows.length],
    ["Promoter pledge", W + "corporate-pledgedata?index=equities", false, (b) => parsePledge(JSON.parse(b)).count],
    ["ASM list", W + "reportASM", false, (b) => parseSurvList(JSON.parse(b), "asm").count],
    ["GSM list", W + "reportGSM", false, (b) => parseSurvList(JSON.parse(b), "gsm").count],
    ["Price band and surveillance (one stock)", W + "quote-equity?symbol=RELIANCE", false, (b) => (JSON.parse(b).priceInfo ? 1 : 0)],
    ["AMFI mutual fund NAVs", "https://www.amfiindia.com/spages/NAVAll.txt", true, (b) => (b.match(/;/g) || []).length > 1000 ? 1 : 0],
  ];
  const out = [];
  for (const [name, u, text, read] of tests) {
    const t0 = Date.now();
    try {
      const r = u.includes("amfiindia") ? await ft(u, YH, 15000) : await nseGet(u, text);
      const body = await r.text(); let rows = 0, error = "";
      if (r.ok) { try { rows = read(body); if (!rows) error = "reachable, but no rows could be read from the answer"; } catch (e) { error = "reachable, but the answer was not in the expected format"; } } else error = "HTTP " + r.status;
      out.push({ name, url: u.replace(/\?.*$/, ""), ok: r.ok && rows > 0, status: r.status, rows, error, ms: Date.now() - t0 });
    } catch (e) { out.push({ name, url: u.replace(/\?.*$/, ""), ok: false, status: 0, rows: 0, error: String((e && e.message) || e).slice(0, 100), ms: Date.now() - t0 }); }
  }
  return { at: new Date().toISOString(), note: "From this Worker's own network. A source that fails here may still work from GitHub Actions, and the other way round.", results: out };
}

// ---------- F&O option chain ----------
// NSE blocks cloud servers (GitHub and Cloudflare get "Access Denied"), so the data is fetched by a small script
// on the owner's phone or PC (public/fo_push.py) and pushed here. This Worker stores one snapshot per symbol and serves it.
//   POST /api/fo/push        owner only (x-passcode). Body {items:[{symbol, raw}]}, raw = the NSE option chain JSON
//   GET  /api/fo/chain       ?symbol=NIFTY&expiry=30-Dec-2026&width=15
//   GET  /api/fo/symbols     which symbols have data, and how old it is
//   GET  /api/fo/probe       can this Worker itself reach NSE? (diagnostic)
//   GET  /api/fo/pusher.py   the phone script (no secrets in it)
const FO_KEY = "fo:snap";
async function foRead(kv) { try { return (await kv.get(FO_KEY, "json")) || {}; } catch (e) { return {}; } }
async function foPush(rq, env, ip) {
  if (rq.method !== "POST") return R({ error: "Method not allowed" }, 405);
  const bad = adminError(rq, env); if (bad) return bad;
  const kv = kvOf(env); if (!kv) return R({ error: "Storage is not switched on. Add the KV binding named ALERTS." }, 503);
  if (limited("fp" + ip, 30)) return R({ error: "Too many requests. Try again in a minute." }, 429);
  const txt = await rq.text();
  if (txt.length > 4000000) return R({ error: "Payload too large" }, 413);
  let b; try { b = JSON.parse(txt); } catch (e) { return R({ error: "Bad JSON" }, 400); }
  const items = Array.isArray(b && b.items) ? b.items.slice(0, 40) : [];
  if (!items.length) return R({ error: "No items. Send {\"items\":[{\"symbol\":\"NIFTY\",\"raw\":{...}}]}" }, 400);
  const fresh = {}, rejected = [];
  for (const it of items) {
    const sym = String((it && it.symbol) || "").toUpperCase();
    if (!FO_SYM.test(sym)) { rejected.push({ symbol: sym.slice(0, 20), error: "Bad symbol" }); continue; }
    const c = normalizeChain(it.raw);
    if (c.err) { rejected.push({ symbol: sym, error: c.err }); continue; }
    fresh[sym] = fresh[sym] ? combine(fresh[sym], c) : c;
  }
  const saved = Object.keys(fresh);
  if (!saved.length) return R({ error: "Nothing could be read from the data sent", rejected }, 400);
  const now = Date.now(), snap = await foRead(kv);
  for (const s of saved) snap[s] = finishSnap(s, fresh[s], now);
  const keep = Object.entries(snap).sort((a, b) => b[1].pushedAt - a[1].pushedAt).slice(0, 15);   // at most 15 symbols
  await kv.put(FO_KEY, JSON.stringify(Object.fromEntries(keep)), { expirationTtl: 4 * 86400 });
  return R({ ok: true, saved, rejected });
}
async function foChain(rq, env, ip, url) {
  if (rq.method !== "GET") return R({ error: "Method not allowed" }, 405);
  if (limited("fc" + ip, 120)) return R({ error: "Too many requests. Try again in a minute." }, 429);
  const sym = (url.searchParams.get("symbol") || "NIFTY").toUpperCase();
  if (!FO_SYM.test(sym)) return R({ error: "Bad symbol" }, 400);
  const kv = kvOf(env); if (!kv) return R({ error: "Storage is not switched on. Add the KV binding named ALERTS." }, 503);
  const snap = (await foRead(kv))[sym];
  if (!snap) return R({ error: "No option chain for " + sym + " yet.", hint: "Start the phone script (see FO-SETUP.md). It must push " + sym + " at least once." }, 404);
  const width = Math.min(Math.max(parseInt(url.searchParams.get("width"), 10) || 15, 3), 60);
  return R(chainView(snap, url.searchParams.get("expiry") || "", width, Date.now(), isOpen()), 200, "public, max-age=5");
}
async function foSymbols(rq, env, ip) {
  if (rq.method !== "GET") return R({ error: "Method not allowed" }, 405);
  if (limited("fs" + ip, 60)) return R({ error: "Too many requests. Try again in a minute." }, 429);
  const kv = kvOf(env); if (!kv) return R({ error: "Storage is not switched on. Add the KV binding named ALERTS." }, 503);
  const snap = await foRead(kv), now = Date.now();
  return R({ marketOpen: isOpen(), symbols: Object.values(snap).map((x) => ({ symbol: x.symbol, spot: x.spot, ageSec: Math.round((now - x.pushedAt) / 1000), expiries: x.expiries })).sort((a, b) => a.symbol.localeCompare(b.symbol)) });
}
async function foProbe(rq, env, ip) {
  if (rq.method !== "GET") return R({ error: "Method not allowed" }, 405);
  if (limited("fq" + ip, 6)) return R({ error: "Too many requests. Try again in a minute." }, 429);
  const tests = [["NSE homepage", "https://www.nseindia.com/", true], ["NSE option chain (NIFTY)", "https://www.nseindia.com/api/option-chain-indices?symbol=NIFTY", false]];
  const results = [];
  for (const [name, u, home] of tests) {
    const t0 = Date.now();
    try {
      const r = home ? await ft(u, { headers: { ...NSEH, accept: "text/html" } }, 10000) : await nseGet(u);
      const body = (await r.text()).slice(0, 300), denied = /Access Denied/i.test(body);
      results.push({ name, status: r.status, ok: r.ok && !denied, ms: Date.now() - t0, note: denied ? "NSE blocked this Worker (Access Denied). Use the phone script." : r.ok ? "" : "HTTP " + r.status });
    } catch (e) { results.push({ name, status: 0, ok: false, ms: Date.now() - t0, note: String((e && e.message) || e).slice(0, 100) }); }
  }
  return R({ at: new Date().toISOString(), note: "This tests the Cloudflare Worker's own network. The phone script uses your phone's connection instead.", results });
}
async function foPusher(env) {
  try {
    const r = await env.ASSETS.fetch(new Request(SITE(env) + "/fo_push.py"));
    if (r.ok) return new Response(await r.text(), { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
  } catch (e) { /* fall through */ }
  return R({ error: "fo_push.py is not part of the deployed site. Upload public/fo_push.py and redeploy." }, 404);
}

export default {
  async scheduled(event, env, ctx) {
    await loadHolidays(env);
    const holiday = HOL.has(istDate());   // weekday NSE holiday: no session, so no brief, digest or sharp-move alerts built on the last session's numbers
    if (event && event.cron === BRIEF_CRON) { if (!holiday) await runBrief(env); return; }
    if (event && event.cron === DIGEST_CRON) { if (!holiday) await runDigest(env); return; }
    if (event && event.cron === NEWS_CRON) { if (!holiday) await runNewsWatch(env).catch((e) => console.log("news watch", (e && e.message) || "error")); return; }
    await runAlerts(env);   // still runs on holidays so the "last checked" heartbeat stays fresh; nothing new can cross
    if (!holiday) await runAutopilotWatch(env).catch((e) => console.log("autopilot watch", (e && e.message) || "error"));
    if (!holiday) await runSharpMoves(env).catch((e) => console.log("sharp moves", (e && e.message) || "error"));
  },
  async fetch(rq, env) {
    await loadHolidays(env);
    const url = new URL(rq.url), p = url.pathname;
    if (!p.startsWith("/api/")) return env.ASSETS.fetch(rq);
    const ip = rq.headers.get("cf-connecting-ip") || "x";
    if (p.startsWith("/api/auth/")) return authApi(rq, env, ip, p);
    if (p === "/api/portfolio-image") return ocr(rq, env, ip);
    if (p === "/api/ai/research") return aiResearch(rq, env, ip);
    if (p === "/api/alerts") return alertsApi(rq, env, ip);
    if (p === "/api/sync") return syncApi(rq, env, url);
    if (p === "/api/alerts/run") return alertsRun(rq, env, ip);
    if (p === "/api/telegram/test") return telegramTest(rq, env, ip);
    if (p === "/api/brief/prefs") return briefPrefs(rq, env, ip);
    if (p === "/api/brief/send") return briefSend(rq, env, ip);
    if (p === "/api/fo/push") return foPush(rq, env, ip);
    if (p === "/api/fo/chain") return foChain(rq, env, ip, url);
    if (p === "/api/fo/symbols") return foSymbols(rq, env, ip);
    if (p === "/api/fo/probe") return foProbe(rq, env, ip);
    if (p === "/api/fo/pusher.py") return foPusher(env);
    if (rq.method !== "GET") return R({ error: "Method not allowed" }, 405);

    if (p === "/api/health") {
      const kv = kvOf(env);
      const lastRun = kv ? await kv.get("m:lastrun", "json").catch(() => null) : null;
      return R({ ok: true, marketOpen: isOpen(), holidays: { today: HOL.has(istDate()), completeThrough: HOL_THROUGH, stale: istDate() > HOL_THROUGH }, v: "b3", ocr: !!env.ANTHROPIC_API_KEY, ocrProtected: !!env.OCR_PASSCODE, alerts: !!kv, telegram: !!(env.TG_TOKEN && env.TG_CHAT), adminSet: !!env.ADMIN_PASSCODE, lastRun });
    }

    if (p === "/api/quotes") {
      const syms = (url.searchParams.get("symbols") || "").split(",").map((s) => s.trim().toUpperCase()).filter((s) => SYM.test(s)).slice(0, 200);
      const tks = [...syms.map(tk), ...Object.keys(IDX)];
      try {
        const q = await cached("q:" + [...tks].sort().join(","), 15, async () => {
          const chunks = [];
          for (let i = 0; i < tks.length; i += 20) chunks.push(tks.slice(i, i + 20));
          return Object.assign({}, ...(await Promise.all(chunks.map((c) => spark(c).catch(() => ({}))))));
        });
        return R({
          asOf: new Date().toISOString(), marketOpen: isOpen(),
          quotes: {
            ...Object.fromEntries(syms.filter((s) => q[tk(s)]).map((s) => [s, { price: num(q[tk(s)][0]), chg: num(q[tk(s)][1]), t: q[tk(s)][2], src: "yahoo" }])),
            ...Object.fromEntries(Object.entries(await nseBulk(syms)).map(([s, r]) => [s, nseQuote(r)])),
          },
          indices: Object.entries(IDX).filter(([t]) => q[t]).map(([t, n]) => ({ name: n, price: num(q[t][0]), chg: num(q[t][1]) })),
        }, 200, "public, max-age=10");
      } catch (e) { return R({ error: "Quotes unavailable" }, 502); }
    }

    // Accurate last price for a portfolio: Yahoo chart meta (spark can return the previous close)
    if (p === "/api/ltp") {
      const syms = [...new Set((url.searchParams.get("symbols") || "").split(",").map((s) => s.trim().toUpperCase()).filter((s) => SYM.test(s)))].slice(0, 40);
      if (limited("l" + ip, 120)) return R({ error: "Too many requests. Try again in a minute." }, 429);
      try {
        const q = await cached("ltp2:" + [...syms].sort().join(","), 15, async () => {
          const out = {};
          for (const [s, r] of Object.entries(await nseBulk(syms))) out[s] = { ...nseQuote(r), v: r.x.v ?? null, prev: r.x.pc > 0 ? num(+r.x.pc) : null };
          const rest = syms.filter((s) => !out[s]);
          for (let i = 0; i < rest.length; i += 8) await Promise.all(rest.slice(i, i + 8).map(async (s) => {
            try {
              const h = await chart(tk(s), "5d"), m = h.meta || {}, last = h.c.at(-1), price = typeof m.regularMarketPrice === "number" ? m.regularMarketPrice : last;
              const prev = Math.abs(last - price) < 0.01 ? h.c.at(-2) : last;
              const dchg = typeof m.regularMarketChangePercent === "number" ? num(m.regularMarketChangePercent) : (prev ? num((price / prev - 1) * 100) : null);
              out[s] = { price: num(price), v: m.regularMarketVolume ?? null, chg: dchg, prev: prev ? num(prev) : null, t: m.regularMarketTime ?? h.t.at(-1) ?? null, src: "yahoo" };
            } catch (e) {}
          }));
          return out;
        });
        const bh = await bhav().catch(() => ({ date: null, px: {} }));
        const quotes = Object.fromEntries(Object.entries(q).map(([s, x]) => [s, { ...x, c: bh.px[s] ?? null, cd: bh.date }]));
        // Last resort: NSE's official closing price.
        for (const s of syms) if (!quotes[s] && bh.px[s] > 0) quotes[s] = { price: bh.px[s], chg: null, prev: null, v: null, t: null, c: bh.px[s], cd: bh.date, src: "nse-close" };
        return R({ asOf: new Date().toISOString(), quotes }, 200, "public, max-age=10");
      } catch (e) { return R({ error: "Quotes unavailable" }, 502); }
    }

    if (p.startsWith("/api/stock/")) {
      let sym = ""; try { sym = decodeURIComponent(p.slice(11)).toUpperCase().trim(); } catch (e) {}
      if (!SYM.test(sym)) return R({ error: "Bad symbol" }, 400);
      if (limited("s" + ip, 400)) return R({ error: "Too many requests. Try again in a minute." }, 429);
      try { return R(await cached("s4:" + sym, 1800, () => analyse(sym), (v) => !v.partial), 200, "public, max-age=300, stale-while-revalidate=900"); }
      catch (e) { return R({ error: "No data for " + sym }, /404|not enough|no data/.test(e.message) ? 404 : 503); }
    }

    // Long daily history for the proof check (split and dividend adjusted)
    if (p === "/api/candles") {
      const s = (url.searchParams.get("s") || "").toUpperCase(), i = url.searchParams.get("i") || "1d";
      const range = { "1m": "5d", "5m": "1mo", "15m": "1mo", "60m": "6mo", "1d": "10y", "1wk": "10y", "1mo": "max" }[i];
      if (!SYM.test(s) || !range) return R({ error: "Bad request" }, 400);
      // recent=1: one year of daily bars only (the chart page joins this to the packed 10-year file)
      const rec = url.searchParams.get("recent") === "1" && i === "1d", rng = rec ? "1y" : range;
      if (limited("k" + ip, 150)) return R({ error: "Too many requests" }, 429);
      try {
        const bars = await cached("k:" + s + i + (rec ? "r" : ""), i.endsWith("m") ? 60 : 900, async () => {
          const r = await yf(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symFor(s))}?range=${rng}&interval=${i}`);
          const x = (await r.json())?.chart?.result?.[0], q = x?.indicators?.quote?.[0];
          if (!x?.timestamp) throw new Error("no data");
          return x.timestamp.map((t, n) => ({ time: t + 19800, open: q.open[n], high: q.high[n], low: q.low[n], close: q.close[n], volume: q.volume[n] || 0 }))
            .filter((b) => [b.open, b.high, b.low, b.close].every((v) => typeof v === "number"));
        });
        return R({ bars: await withNseDay(s, i, bars), src: "yahoo+nse-eod" }, 200, "public, max-age=30");
      } catch (e) {
        // Yahoo failed: for daily charts, NSE's own end-of-day file still gives the latest bar (the page joins it to packed history).
        const only = await withNseDay(s, i, []);
        return only.length ? R({ bars: only, src: "nse-eod" }, 200, "public, max-age=30") : R({ error: "No data" }, 404);
      }
    }

    if (p.startsWith("/api/series/")) {
      let sym = ""; try { sym = decodeURIComponent(p.slice(12)).toUpperCase().trim(); } catch (e) {}
      if (!SYM.test(sym)) return R({ error: "Bad symbol" }, 400);
      if (limited("y" + ip, 150)) return R({ error: "Too many requests. Try again in a minute." }, 429);
      try { return R(await cached("series1:" + sym, 21600, () => series(tk(sym))), 200, "public, max-age=3600"); }
      catch (e) { return R({ error: "No history for " + sym }, /404|no data/.test(e.message) ? 404 : 503); }
    }

    // Multi-timeframe deep analysis (daily + weekly + monthly): patterns, divergences, reversal scores, trade plan
    if (p.startsWith("/api/deep/")) {
      let sym = ""; try { sym = decodeURIComponent(p.slice(10)).toUpperCase().trim(); } catch (e) {}
      if (!SYM.test(sym)) return R({ error: "Bad symbol" }, 400);
      if (limited("d" + ip, 120)) return R({ error: "Too many requests. Try again in a minute." }, 429);
      try {
        return R(await cached("deep1:" + sym, 1800, async () => {
          const [h, bench] = await Promise.all([chart(tk(sym), "10y"), cached("bench1", 3600, async () => { const x = await chart("^NSEI", "2y"), c = x.c; return { ret6m: c.length > 126 ? (c.at(-1) / c.at(-127) - 1) * 100 : 0, ret12m: c.length > 252 ? (c.at(-1) / c.at(-253) - 1) * 100 : null }; })]);
          const a = globalThis.Engine.analyse({ t: h.t, o: h.o, h: h.h, l: h.l, c: h.c, v: h.v }, { series: true, bench });
          if (!a) throw new Error("not enough history");
          a.symbol = sym; a.name = h.meta.longName || h.meta.shortName || sym;
          return a;
        }), 200, "public, max-age=300, stale-while-revalidate=900");
      } catch (e) { return R({ error: "No data for " + sym }, /404|not enough|no data/.test(e.message) ? 404 : 503); }
    }

    if (p === "/api/news/archive") return newsArchive(rq, env, ip);
    if (p === "/api/news/sources") return newsSources(rq, env, ip);
    if (p === "/api/news") {
      const q = (url.searchParams.get("q") || "").replace(/[<>]/g, "").slice(0, 80);
      if (limited("n" + ip, 80)) return R({ error: "Too many requests" }, 429);
      try { return R({ items: await cached("n:" + q, 900, () => news(q)) }, 200, "public, max-age=300"); }
      catch (e) { return R({ error: "News unavailable" }, 502); }
    }

    if (p === "/api/nifty") {
      try { return R(await cached("nifty10y", 21600, async () => { const x = await chart("^NSEI", "10y"); return { t: x.t, c: x.c }; }), 200, "public, max-age=3600"); }
      catch (e) { return R({ error: "Index history unavailable" }, 503); }
    }

    if (p === "/api/idx-series") {
      const list = (new URL(rq.url).searchParams.get("symbols") || "").split(",").map((x) => x.trim().toUpperCase()).filter((x) => /^\^[A-Z&]{2,20}$/.test(x)).slice(0, 12);
      if (!list.length) return R({ error: "No indices" }, 400);
      if (limited("ix" + ip, 200)) return R({ error: "Too many requests" }, 429);
      const out = {};
      await Promise.all(list.map(async (sym) => { try { out[sym] = await cached("ix:" + sym, 3600, () => idxOf(sym)); } catch (e) { out[sym] = null; } }));
      return R({ series: out }, 200, "public, max-age=900");
    }
    if (p === "/api/returns") {
      const list = (new URL(rq.url).searchParams.get("symbols") || "").split(",").map((x) => x.trim().toUpperCase()).filter((x) => SYM.test(x)).slice(0, 40);
      if (!list.length) return R({ error: "No symbols" }, 400);
      if (limited("rt" + ip, 200)) return R({ error: "Too many requests" }, 429);
      const out = {};
      await Promise.all(list.map(async (sym) => { try { out[sym] = await cached("rt2:" + sym, 3600, () => returnsOf(sym)); } catch (e) { out[sym] = null; } }));
      return R({ returns: out }, 200, "public, max-age=900");
    }
    if (p.startsWith("/api/splits/")) {
      let sym = ""; try { sym = decodeURIComponent(p.slice(12)).toUpperCase(); } catch (e) {}
      if (!SYM.test(sym)) return R({ error: "Bad symbol" }, 400);
      if (limited("sp" + ip, 300)) return R({ error: "Too many requests" }, 429);
      try { return R(await cached("sp2:" + sym, 21600, () => splitsOf(sym)), 200, "public, max-age=3600"); }
      catch (e) { return R({ error: "Splits unavailable" }, 503); }
    }
    if (p.startsWith("/api/history/")) {
      let sym = ""; try { sym = decodeURIComponent(p.slice(13)).toUpperCase(); } catch (e) {}
      if (!SYM.test(sym)) return R({ error: "Bad symbol" }, 400);
      if (limited("h" + ip, 60)) return R({ error: "Too many requests" }, 429);
      try { return R(await cached("h2:" + sym, 21600, () => history(sym)), 200, "public, max-age=3600"); }
      catch (e) { return R({ error: "History unavailable" }, 503); }
    }

    // Official NSE MCP servers (free, no key). Called from here because they only allow NSE web origins.
    // Market depth: asks NSE's free live server for a depth tool. Answers plainly if there is none.
    if (p === "/api/depth") {
      if (limited("d" + ip, 40)) return R({ error: "Too many requests" }, 429);
      const sym = (url.searchParams.get("symbol") || "").toUpperCase();
      if (!/^[A-Z0-9&-]{1,20}$/.test(sym)) return R({ error: "Bad symbol" }, 400);
      try {
        const tools = await cached("nsetools", 3600, async () => (await mcpCall(NSE_LIVE_URL, [{ method: "tools/list", params: {} }]))[1]?.result?.tools || [], (v) => v.length);
        const t = tools.find((x) => /depth|order.?book/i.test(x.name + " " + (x.description || "")));
        if (!t) return R({ error: "NSE's free feed does not offer market depth." }, 200, "public, max-age=300");
        const [, res] = await mcpCall(NSE_LIVE_URL, [{ method: "tools/call", params: { name: t.name, arguments: { symbol: sym } } }]);
        const j = JSON.parse(res?.result?.content?.map((c) => c.text).join("") || "{}"), lv = [];
        (function walk(o, k) { if (Array.isArray(o) && o.length && typeof o[0] === "object") lv.push([k, o]); else if (o && typeof o === "object") for (const [kk, v] of Object.entries(o)) walk(v, kk); })(j, "");
        const rows = (a) => a.map((r) => ({ price: +(r.price ?? r.p), qty: +(r.quantity ?? r.qty ?? r.q) })).filter((r) => r.price > 0 && r.qty >= 0).slice(0, 5);
        const bids = lv.find(([k]) => /bid|buy/i.test(k)), asks = lv.find(([k]) => /ask|offer|sell/i.test(k));
        if (!bids || !asks) return R({ error: "NSE answered, but the depth format was not recognised." }, 200);
        return R({ bids: rows(bids[1]), asks: rows(asks[1]) }, 200, "public, max-age=3");
      } catch (e) { return R({ error: "Market depth is not available right now." }, 200); }
    }
    if (p === "/api/nse/probe" || p === "/api/nse/call") {
      if (limited("n" + ip, 30)) return R({ error: "Too many requests" }, 429);
      const srv = { bhavcopy: "https://mcp.nseindia.in/bhavcopy/cm/mcp", live: "https://mcp.nseindia.in/cmmkt/mcp" };
      try {
        if (p === "/api/nse/probe") {
          const out = await cached("nseprobe", 3600, async () => {
            const o = {};
            for (const [k, u] of Object.entries(srv)) {
              try { const [, l] = await mcpCall(u, [{ method: "tools/list", params: {} }]); o[k] = (l?.result?.tools || []).map((t) => ({ name: t.name, about: String(t.description || "").slice(0, 160), args: t.inputSchema?.properties ? Object.keys(t.inputSchema.properties) : [] })); }
              catch (e) { o[k] = { error: String(e.message || e).slice(0, 160) }; }
            }
            return o;
          }, (v) => Object.values(v).some((x) => Array.isArray(x) && x.length));
          return R(out, 200, "public, max-age=300");
        }
        const server = url.searchParams.get("server") || "", tool = (url.searchParams.get("tool") || "").trim();
        if (!srv[server]) return R({ error: "Choose a server: live or bhavcopy." }, 400);
        if (!tool) return R({ error: "No tool selected. Tap Check NSE connection, then choose a tool from the list." }, 400);
        if (!/^[a-z0-9_]{2,60}$/.test(tool)) return R({ error: "\"" + tool.slice(0, 60) + "\" is not a valid tool name. Names look like cm_get_stock_quote." }, 400);
        let args = {}; try { args = JSON.parse(url.searchParams.get("args") || "{}"); } catch (e) { return R({ error: "Inputs must be valid JSON, for example {\"symbol\":\"RELIANCE\"}." }, 400); }
        if (!args || typeof args !== "object" || Array.isArray(args)) return R({ error: "Inputs must be a JSON object, for example {\"symbol\":\"RELIANCE\"}." }, 400);
        const [, res] = await mcpCall(srv[server], [{ method: "tools/call", params: { name: tool, arguments: args } }]);
        const text = res?.result?.content?.map((c) => c.text).join("") || "";
        let data = text; try { data = JSON.parse(text); } catch (e) {}
        return R({ ok: !res?.result?.isError, data, error: res?.error?.message }, 200, "no-store");
      } catch (e) { return R({ error: String(e.message || e).slice(0, 200) }, 502); }
    }

    if (p.startsWith("/api/nse/equity/")) {
      let sym = ""; try { sym = decodeURIComponent(p.slice(16)).toUpperCase().trim(); } catch (e) {}
      if (!SYM.test(sym)) return R({ error: "Bad symbol" }, 400);
      if (limited("e" + ip, 240)) return R({ error: "Too many requests. Try again in a minute." }, 429);
      try {
        const out = await cached("nseq:" + sym, isOpen() ? 60 : 900, async () => {
          const r = await nseEquities({ symbolFilter: sym, limit: 5 });
          const hit = r.stocks.find((x) => x.s === sym);
          return hit ? { at: r.at, q: hit } : { notFound: true, at: r.at };
        }, (v) => !!v);
        if (out.notFound) return R({ error: sym + " is not in NSE's equity list. It may be a bond, another series, or delisted." }, 404, "public, max-age=300");
        return R(out, 200, "public, max-age=30");
      } catch (e) { return R({ error: String(e.message || e).slice(0, 200) }, 502); }
    }

    // NSE near-live prices (1 to 3 minutes delayed) for a list of symbols, from one cached market list.
    if (p === "/api/nse/ltp") {
      const want = new Set((url.searchParams.get("symbols") || "").split(",").map((s) => s.trim().toUpperCase()).filter((s) => SYM.test(s)).slice(0, 100));
      if (limited("n" + ip, 60)) return R({ error: "Too many requests. Try again in a minute." }, 429);
      try {
        const all = await cached("nseall", isOpen() ? 60 : 900, () => nseEquities({ limit: 5000 }), (v) => !!(v && v.stocks && v.stocks.length));
        const quotes = {};
        for (const x of all.stocks) if (want.has(x.s) && x.p > 0 && (!quotes[x.s] || x.ser === "EQ")) quotes[x.s] = x.p;
        // NSE's bulk list stops at about 500 rows, so fill the gaps one symbol at a time (same lookup as /api/nse/equity).
        // Capped to keep the number of NSE calls per request within Cloudflare's limit.
        const gaps = [...want].filter((x) => !quotes[x]).slice(0, 25);
        await Promise.allSettled(gaps.map(async (sym) => {
          try {
            const hit = await cached("nseq:" + sym, isOpen() ? 60 : 900, async () => {
              const r = await nseEquities({ symbolFilter: sym, limit: 5 });
              const row = r.stocks.find((x) => x.s === sym);
              return row ? { at: r.at, q: row } : { notFound: true, at: r.at };
            }, (v) => !!v);
            if (hit.q && hit.q.p > 0) quotes[sym] = hit.q.p;
          } catch (e) { /* left out; reported in missing */ }
        }));
        // missing: requested symbols still without a positive price (reported, not hidden)
        const missing = [...want].filter((x) => !quotes[x]);
        return R({ at: all.at, quotes, missing, rows: all.stocks.length, filled: gaps.length - missing.filter((x) => gaps.includes(x)).length }, 200, "public, max-age=30");
      } catch (e) { return R({ error: String(e.message || e).slice(0, 200) }, 502); }
    }

    if (p === "/api/nse/equities") {
      if (limited("E" + ip, 20)) return R({ error: "Too many requests. Try again in a minute." }, 429);
      try { return R(await cached("nseall", isOpen() ? 300 : 3600, () => nseEquities({ limit: 5000 }), (v) => !!(v && v.stocks && v.stocks.length)), 200, "public, max-age=60"); }
      catch (e) { return R({ error: String(e.message || e).slice(0, 200) }, 502); }
    }

    // Smart money, surveillance and funds. Each is read-only, rate-limited and cached.
    //   /api/inst/probe      can this Worker reach each NSE source, and can its answer be read? (status codes only, nothing guessed)
    //   /api/surv?symbols=   price band, circuit limits and NSE's surveillance field for up to 20 stocks (holdings)
    //   /api/mfnav?q= | ?codes=   mutual fund NAVs from AMFI's daily file
    if (p === "/api/inst/probe") {
      if (limited("ip" + ip, 4)) return R({ error: "Too many requests. Try again in a minute." }, 429);
      try { return R(await cached("instprobe", 600, () => instProbe(), (v) => !!v), 200, "public, max-age=60"); } catch (e) { return R({ error: String((e && e.message) || e).slice(0, 200) }, 502); }
    }
    if (p === "/api/surv") {
      const want = [...new Set((url.searchParams.get("symbols") || "").split(",").map((x) => x.trim().toUpperCase()).filter((x) => SYM.test(x)))].slice(0, 20);
      if (!want.length) return R({ error: "No symbols" }, 400);
      if (limited("sv" + ip, 20)) return R({ error: "Too many requests. Try again in a minute." }, 429);
      const quotes = {}, missing = [];
      await Promise.allSettled(want.map(async (sym) => {
        try { const q = await cached("survq:" + sym, 900, () => nseBand(sym), (v) => !!v); if (q) quotes[sym] = q; else missing.push(sym); } catch (e) { missing.push(sym); }
      }));
      return R({ quotes, missing }, 200, "public, max-age=300");
    }
    if (p === "/api/mfnav") {
      if (limited("mf" + ip, 40)) return R({ error: "Too many requests. Try again in a minute." }, 429);
      try {
        const all = await cached("amfi", 21600, async () => { const r = await ft("https://www.amfiindia.com/spages/NAVAll.txt", YH, 25000); if (!r.ok) throw new Error("AMFI answered " + r.status); return parseAmfi(await r.text()); }, (v) => v && v.length > 1000);
        const codes = (url.searchParams.get("codes") || "").split(",").map((x) => x.trim()).filter((x) => /^\d{4,7}$/.test(x)).slice(0, 60);
        if (codes.length) { const set = new Set(codes); return R({ navs: all.filter((x) => set.has(x.code)).map(({ code, nav, date, name }) => ({ code, nav, date, name })) }, 200, "public, max-age=1800"); }
        const isins = (url.searchParams.get("isins") || "").split(",").map((x) => x.trim().toUpperCase()).filter((x) => /^INF[A-Z0-9]{9}$/.test(x)).slice(0, 80);
        if (isins.length) { const set = new Set(isins); return R({ navs: all.filter((x) => set.has(x.isin) || set.has(x.isin2)).map(({ code, isin, isin2, nav, date, name }) => ({ code, isin, isin2, nav, date, name })) }, 200, "public, max-age=1800"); }
        const q = (url.searchParams.get("q") || "").trim();
        if (q.length < 3) return R({ error: "Type at least 3 letters of the fund name." }, 400);
        return R({ results: searchAmfi(all, q, 25).map(({ code, isin, name, nav, date, cat }) => ({ code, isin, name, nav, date, cat })) }, 200, "public, max-age=1800");
      } catch (e) { return R({ error: "Fund prices are not available right now: " + String((e && e.message) || e).slice(0, 120) }, 502); }
    }

    // Batch G: dollar index, US 10-year yield, Brent, gold and USD/INR, about 3 months of daily closes.
    if (p === "/api/macro") {
      const list = [["DX-Y.NYB", "dollar"], ["^TNX", "yield"], ["BZ=F", "brent"], ["GC=F", "gold"], ["INR=X", "inr"]];
      const series = await cached("macro3m", 3600, async () => {
        const out = {};
        await Promise.allSettled(list.map(async ([t, k]) => { const x = await chart(t, "3mo"); out[k] = { c: x.c.slice(-70), t: x.t.slice(-70) }; }));
        return out;
      });
      return R(series, 200, "public, max-age=1800");
    }
    if (p === "/api/global") {
      const list = [["^NSEI", "Nifty 50"], ["^INDIAVIX", "India VIX"], ["ES=F", "US futures"], ["^GSPC", "S&P 500"], ["^IXIC", "Nasdaq"], ["^DJI", "Dow"], ["^N225", "Nikkei"], ["^HSI", "Hang Seng"], ["000001.SS", "Shanghai"], ["^FTSE", "FTSE 100"], ["^GDAXI", "DAX"], ["BZ=F", "Brent crude"], ["GC=F", "Gold"], ["INR=X", "USD/INR"]];
      const items = await cached("glob2", 300, async () => (await Promise.allSettled(list.map(async ([t, n]) => { const x = await chart(t, "5d"), i = x.c.length - 1; return { n, at: x.meta.regularMarketTime, p: x.c[i], c: (x.c[i] / x.c[i - 1] - 1) * 100, d: new Date(x.t[i] * 1000).toISOString().slice(5, 10) }; }))).filter((x) => x.status === "fulfilled").map((x) => x.value), (v) => v.length > 0);
      return R({ items }, 200, "public, max-age=120");
    }

    if (p === "/api/indices") {
      const list = [["^NSEI", "Nifty 50"], ["^CRSLDX", "Nifty 500"], ["^BSESN", "Sensex"], ["^NSMIDCP", "Nifty Next 50"], ["^NSEBANK", "Bank Nifty"]];
      const got = await cached("idx", 3600, async () => (await Promise.allSettled(list.map(async ([t, name]) => ({ name, c: (await chart(t, "1y")).c })))).filter((x) => x.status === "fulfilled").map((x) => x.value), (v) => v.length > 0);
      return R({ indices: got }, 200, "public, max-age=600");
    }

    // Company name -> NSE symbol (used when a broker CSV has names instead of tickers)
    if (p === "/api/resolve") {
      const q = (url.searchParams.get("q") || "").replace(/[<>]/g, "").trim().slice(0, 60);
      if (q.length < 2) return R({ error: "Bad query" }, 400);
      if (limited("r" + ip, 80)) return R({ error: "Too many requests" }, 429);
      try {
        const sym = await cached("r:" + q.toLowerCase(), 86400, async () => {
          const r = await ft("https://query1.finance.yahoo.com/v1/finance/search?quotesCount=8&newsCount=0&q=" + encodeURIComponent(q), YH, 8000);
          const x = ((await r.json()).quotes || []).find((y) => y.symbol && y.symbol.endsWith(".NS") && (!y.quoteType || y.quoteType === "EQUITY"));
          return x ? x.symbol.slice(0, -3) : "";
        });
        return sym ? R({ symbol: sym }, 200, "public, max-age=86400") : R({ error: "No match" }, 404);
      } catch (e) { return R({ error: "Lookup failed" }, 502); }
    }

    return R({ error: "Not found" }, 404);
  },
};
