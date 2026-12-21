// "Can I get out?" checks for a stock or a position (pure). Educational only.
// Inputs it can use: ASM / GSM lists, the trading series (BE and BZ are trade-for-trade), the price band, recent closes
// (to see circuit hits), the 20-day average traded value, and the size of the position.
// Nothing here is a forecast: it names the conditions that make a sale slow, capped, or impossible on a given day.
(function (root) {
  "use strict";
  const BANDS = [2, 5, 10, 20], LV = { unknown: 0, low: 1, medium: 2, high: 3 };
  const PART = 0.10;   // sell no more than 10% of a day's traded value, so the sale does not move the price much
  const num = (v) => (typeof v === "number" && isFinite(v) ? v : null);
  const ROMAN = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6 };
  const stageNum = (s) => { const t = String(s == null ? "" : s).trim().toUpperCase(); if (ROMAN[t]) return ROMAN[t]; const n = parseInt(t, 10); return Number.isFinite(n) ? n : null; };

  // Close-to-close moves that land exactly on a circuit limit (2, 5, 10 or 20 percent) say what band the stock trades in
  // and whether it is stuck at a limit now. Needs closes only; a limit day with a different open or high is still caught.
  function circuitStats(closes, days = 60) {
    const c = (closes || []).filter((v) => num(v) > 0).slice(-(days + 1));
    if (c.length < 10) return { ok: false, band: null, lowerStreak: 0, upperStreak: 0, hits: 0 };
    const mv = []; for (let i = 1; i < c.length; i++) mv.push((c[i] / c[i - 1] - 1) * 100);
    const at = (m, b) => Math.abs(Math.abs(m) - b) <= 0.12;
    let band = null, hits = 0;
    for (const b of BANDS) { const h = mv.filter((m) => at(m, b)).length; if (h >= 2) { band = b; hits = h; break; } }
    let lower = 0, upper = 0;
    if (band) {
      for (let i = mv.length - 1; i >= 0 && at(mv[i], band) && mv[i] < 0; i--) lower++;
      for (let i = mv.length - 1; i >= 0 && at(mv[i], band) && mv[i] > 0; i--) upper++;
    }
    return { ok: true, band, hits, lowerStreak: lower, upperStreak: upper };
  }
  const daysToExit = (valueRs, tovCr, part = PART) => (num(valueRs) > 0 && num(tovCr) > 0 ? valueRs / (tovCr * 1e7 * part) : null);

  // in: { sym, value (Rs), tov (Rs crore a day), surv: {asm,gsm,series}, band (percent, from NSE or inferred), circuit }
  function assess(i) {
    const flags = [], add = (level, text, kind) => flags.push({ level, text, kind });
    const s = i.surv || {}, sym = i.sym;
    const gsm = s.gsm && s.gsm[sym], asm = s.asm && s.asm[sym], ser = s.series && s.series[sym];
    if (gsm) add("high", "Graded Surveillance (GSM)" + (gsm.stage ? ", stage " + gsm.stage : "") + ": trade-for-trade with a tight price band, so selling is slow and capped each day.", "gsm");
    if (asm) { const n = stageNum(asm.stage); add(n != null && n >= 3 ? "high" : "medium", "Additional Surveillance (ASM)" + (asm.list ? " " + asm.list + "-term" : "") + (asm.stage ? ", stage " + asm.stage : "") + ": higher margin or trade-for-trade rules apply.", "asm"); }
    if (ser === "BZ") add("high", "Trades in the BZ series (trade-for-trade, surveillance or non-compliance): no intraday, delivery only.", "series");
    else if (ser === "BE") add("medium", "Trades in the BE series (trade-for-trade): every sale must settle as a delivery, and the price moves slowly.", "series");
    else if (ser === "SM" || ser === "ST") add("medium", "SME-segment stock: thin trading and large lot sizes.", "series");
    const band = num(i.band) != null ? i.band : (i.circuit && i.circuit.band) || null;
    if (band != null && band <= 2) add("high", "Price band is " + band + "%: the stock can move only " + band + "% a day, so an exit can take many days.", "band");
    else if (band != null && band <= 5) add("medium", "Price band is " + band + "%: an exit can take several days if sellers queue up.", "band");
    const c = i.circuit;
    if (c && c.lowerStreak >= 1) add("high", "Closed at its lower circuit limit on the last " + (c.lowerStreak > 1 ? c.lowerStreak + " sessions" : "session") + ": sell orders may not fill at all.", "lock");
    if (c && c.upperStreak >= 1) add("medium", "Closed at its upper circuit limit on the last " + (c.upperStreak > 1 ? c.upperStreak + " sessions" : "session") + ": buy orders may not fill.", "lock-up");
    const dte = daysToExit(i.value, i.tov);
    if (dte != null) {
      const d = dte < 1 ? "under a day" : dte < 10 ? "about " + dte.toFixed(1) + " days" : "about " + Math.round(dte) + " days";
      if (dte > 10) add("high", "At 10% of a day's traded value, selling this position would take " + d + ".", "liquidity");
      else if (dte > 3) add("medium", "At 10% of a day's traded value, selling this position would take " + d + ".", "liquidity");
      else if (dte > 1) add("low", "Selling this position would take " + d + " at 10% of a day's traded value.", "liquidity");
    } else if (num(i.tov) == null) add("unknown", "No traded-value data, so the time to exit cannot be worked out.", "liquidity");
    else if (num(i.tov) < 1 && !(num(i.value) > 0)) add("medium", "Trades under ₹1 crore a day: even small orders can move the price.", "liquidity");
    let level = "low";
    for (const f of flags) if (LV[f.level] > LV[level] && f.level !== "unknown") level = f.level;
    if (!flags.length) level = "low";
    if (flags.length && flags.every((f) => f.level === "unknown")) level = "unknown";
    return { sym, level, flags: flags.sort((a, b) => LV[b.level] - LV[a.level]), daysToExit: dte, band };
  }
  // Reason to hold back a NEW buy (or flag a basket order), or "".
  function buyWarning(a) {
    const h = (a && a.flags || []).filter((f) => f.level === "high");
    return h.length ? h[0].text : "";
  }
  // Order price against the day's circuit limits: { ok, note }
  function priceBandCheck(price, lastClose, bandPct) {
    if (!(price > 0) || !(lastClose > 0) || !(bandPct > 0)) return { ok: true, note: "" };
    const lo = lastClose * (1 - bandPct / 100), hi = lastClose * (1 + bandPct / 100);
    return price < lo - 0.005 || price > hi + 0.005 ? { ok: false, note: "Price " + price + " is outside today's " + bandPct + "% band (" + lo.toFixed(2) + " to " + hi.toFixed(2) + "); the exchange will reject it." } : { ok: true, note: "" };
  }
  const api = { PART, circuitStats, daysToExit, assess, buyWarning, priceBandCheck, stageNum, LV };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.DLSurv = api;
})(typeof window !== "undefined" ? window : globalThis);
