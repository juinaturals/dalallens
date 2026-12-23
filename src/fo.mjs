// F&O option chain helpers. Pure functions (no network), so they are easy to test.
// Input is the JSON that the NSE website returns for an option chain (older and newer shapes both work).

const EXP = /^\d{1,2}-[A-Za-z]{3}-\d{4}$/;           // e.g. 30-Dec-2026
const MON = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
export const FO_SYM = /^[A-Z0-9&-]{1,20}$/;
export const MAX_EXPIRIES = 3;

const n = (v) => { const x = typeof v === "number" ? v : parseFloat(String(v ?? "").replace(/,/g, "")); return Number.isFinite(x) ? x : 0; };
const nz = (v) => n(v) || null;                      // price / IV: 0 means "no value"

export function expTime(s) {
  const m = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(String(s || ""));
  return m && MON[m[2].toLowerCase()] != null ? Date.UTC(+m[3], MON[m[2].toLowerCase()], +m[1]) : NaN;
}

// One side (call or put) of one strike, kept small.
const leg = (o) => (o ? { oi: n(o.openInterest), coi: n(o.changeinOpenInterest), vol: n(o.totalTradedVolume), iv: nz(o.impliedVolatility), ltp: nz(o.lastPrice), chg: n(o.change) } : null);

// Turns one NSE answer into { spot, nseTime, expiries, byExpiry: { "30-Dec-2026": [ {k, ce, pe}, ... ] } }
export function normalizeChain(raw) {
  const rec = raw && typeof raw === "object" ? raw.records || raw : null;
  const data = rec && Array.isArray(rec.data) ? rec.data : null;
  if (!data || !data.length) return { err: "No option chain rows were found in the NSE answer" };
  const byExpiry = {};
  let spot = n(rec.underlyingValue);
  for (const d of data) {
    if (!d || typeof d !== "object") continue;
    const k = n(d.strikePrice);
    const exp = String(d.expiryDate || d.expiryDates || (d.CE && d.CE.expiryDate) || (d.PE && d.PE.expiryDate) || "").trim();
    if (!(k > 0) || !EXP.test(exp) || (!d.CE && !d.PE)) continue;
    if (!spot) spot = n((d.CE && d.CE.underlyingValue) || (d.PE && d.PE.underlyingValue));
    (byExpiry[exp] || (byExpiry[exp] = [])).push({ k, ce: leg(d.CE), pe: leg(d.PE) });
  }
  const expiries = Object.keys(byExpiry).sort((a, b) => expTime(a) - expTime(b));
  if (!expiries.length) return { err: "The NSE answer had no readable strikes" };
  if (!(spot > 0)) return { err: "The NSE answer had no underlying price" };
  for (const e of expiries) byExpiry[e].sort((a, b) => a.k - b.k);
  return { spot, nseTime: String(rec.timestamp || "").slice(0, 40), expiries, byExpiry };
}

// Two answers for the same symbol (for example one per expiry in the same push) become one.
export function combine(a, b) {
  const byExpiry = { ...a.byExpiry, ...b.byExpiry };
  const expiries = Object.keys(byExpiry).sort((x, y) => expTime(x) - expTime(y));
  return { spot: b.spot || a.spot, nseTime: b.nseTime || a.nseTime, expiries, byExpiry };
}

// What is stored: expired expiries dropped, nearest MAX_EXPIRIES kept.
export function finishSnap(symbol, c, now) {
  const t = new Date(now + 19800000), today = Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate());
  let expiries = c.expiries.filter((e) => expTime(e) >= today);
  if (!expiries.length) expiries = c.expiries.slice(-1);
  expiries = expiries.slice(0, MAX_EXPIRIES);
  const byExpiry = {};
  for (const e of expiries) byExpiry[e] = c.byExpiry[e];
  return { symbol, spot: c.spot, nseTime: c.nseTime, pushedAt: now, expiries, byExpiry };
}

// Totals, PCR, ATM, max pain, and the strikes with the most open interest.
export function summarize(rows, spot) {
  let ceOI = 0, peOI = 0, ceVol = 0, peVol = 0, ceCOI = 0, peCOI = 0, atm = null;
  for (const r of rows) {
    if (r.ce) { ceOI += r.ce.oi; ceVol += r.ce.vol; ceCOI += r.ce.coi; }
    if (r.pe) { peOI += r.pe.oi; peVol += r.pe.vol; peCOI += r.pe.coi; }
    if (atm === null || Math.abs(r.k - spot) < Math.abs(atm - spot)) atm = r.k;
  }
  let maxPain = null, best = Infinity;
  for (const s of rows) {
    let pain = 0;
    for (const r of rows) pain += (r.ce ? r.ce.oi : 0) * Math.max(0, s.k - r.k) + (r.pe ? r.pe.oi : 0) * Math.max(0, r.k - s.k);
    if (pain < best) { best = pain; maxPain = s.k; }
  }
  const top = (side) => rows.filter((r) => r[side] && r[side].oi > 0).sort((a, b) => b[side].oi - a[side].oi).slice(0, 3).map((r) => ({ k: r.k, oi: r[side].oi }));
  const a = rows.find((r) => r.k === atm);
  const straddle = a && a.ce && a.pe && a.ce.ltp && a.pe.ltp ? +(a.ce.ltp + a.pe.ltp).toFixed(2) : null;
  return { ceOI, peOI, ceVol, peVol, ceCOI, peCOI, pcr: ceOI ? +(peOI / ceOI).toFixed(2) : null, atm, maxPain, resistance: top("ce"), support: top("pe"), straddle };
}

// What the portal receives: one expiry, a window of strikes around the ATM, and a summary of the whole expiry.
export function chainView(snap, expiry, width, now, marketOpen) {
  const exps = snap.expiries || [];
  const exp = exps.includes(expiry) ? expiry : exps[0];
  const rows = (snap.byExpiry && snap.byExpiry[exp]) || [];
  const summary = summarize(rows, snap.spot);
  const i = rows.findIndex((r) => r.k === summary.atm);
  const win = i < 0 ? rows : rows.slice(Math.max(0, i - width), i + width + 1);
  const ageSec = Math.max(0, Math.round((now - snap.pushedAt) / 1000));
  return { symbol: snap.symbol, spot: snap.spot, nseTime: snap.nseTime, pushedAt: snap.pushedAt, ageSec, marketOpen: !!marketOpen, stale: !!marketOpen && ageSec > 300, expiries: exps, expiry: exp, strikes: rows.length, rows: win, summary };
}
