// Nightly: pick 20 stocks, run the rules, keep one forward-only paper account in public/autopilot.json.
import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";
import { STRATEGIES, indicators, runStrategy, splitTrades, statsOf } from "./strategy_core.mjs";

export const DEFAULTS = { capital: 1000000, maxPositions: 10, riskPct: 1, maxStockPct: 10, minTrades: 8, requireLaterProfit: true, targetR: 0, trailAtr: 0, minBreadthPct: 0, rules: [], maxGapPct: 0, maxPerSector: 0, maxOpenRiskPct: 0, pauseDrawdownPct: 0 };
// Opt-in: used only when selected in the settings. Found by scripts/research_winrate.mjs.
const QUICK_DIP = { id: "quick_dip", name: "Quick dip in uptrend", entry: (x, i) => x.rsi2[i] < 5 && x.c[i] > x.sma200[i], exit: (x, i) => x.c[i] > x.bbMid[i], maxHold: 20, stopAtr: 5, optIn: true };
const RULES = [...STRATEGIES.filter((s) => !s.benchmark), QUICK_DIP];
const SIDE = 0.0015;
export const day = (t) => new Date((t + 19800) * 1000).toISOString().slice(0, 10);

export function pick(data, meta, asOf, n = 20) {
  const rows = [];
  for (const [sym, b] of data) {
    const m = meta.get(sym), L = b.c.length - 1;
    if (!m || L < 500 || day(b.t[L]) !== asOf || b.c[L] < 50 || !(m.mcap >= 5e10)) continue;
    const tv = b.c.slice(-60).map((c, i) => c * b.v[L - 59 + i]).sort((p, q) => p - q)[30];
    if (tv < 2e8) continue;
    rows.push({ sym, mcap: m.mcap, tv, mom: b.c[L] / b.c[L - 126] - 1, quality: m.scores?.total ?? 0 });
  }
  const W = { mcap: 0.25, tv: 0.25, mom: 0.3, quality: 0.2 };
  for (const [k, w] of Object.entries(W)) [...rows].sort((p, q) => p[k] - q[k]).forEach((r, i) => (r.score = (r.score || 0) + (w * 100 * i) / Math.max(1, rows.length - 1)));
  return rows.sort((p, q) => q.score - p.score).slice(0, n);
}

// Why a rule fired, using only bars up to the signal date.
function explain(full, S, at) {
  const b = Object.fromEntries(Object.entries(full).map(([k, a]) => [k, a.slice(0, at + 1)])), x = indicators(b), i = at, c = b.c[i];
  const f = (v) => (v == null ? "–" : v.toFixed(2)), t = splitTrades(runStrategy(b, S, 0.3, x), b);
  const why = {
    golden_cross: `50-day average ${f(x.sma50[i])} crossed above 200-day ${f(x.sma200[i])}`,
    pullback_uptrend: `Close ${f(c)} is above 200-day average ${f(x.sma200[i])} and RSI(2) is ${f(x.rsi2[i])}, under 10`,
    rsi_reversion: `RSI(14) is ${f(x.rsi14[i])}, under 30`,
    breakout_20: `Close ${f(c)} broke above the prior 20-day high ${f(x.hh20[i])}`,
    bollinger_reversion: `Close ${f(c)} is below the lower Bollinger band ${f(x.bbLo[i])}`,
    quick_dip: `Close ${f(c)} is above 200-day average ${f(x.sma200[i])} and RSI(2) is ${f(x.rsi2[i])}, under 5`,
    macd_turn: `MACD histogram turned positive with price above the 200-day average`,
  }[S.id];
  const avgVol = b.v.slice(-21, -1).reduce((a, v) => a + v, 0) / 20;
  const off = Math.max(0, b.c.length - 250);
  const marks = runStrategy(b, S, 0.3, x).filter((m) => m.reason !== "end" && m.entryI >= off).map((m) => [m.entryI - off, m.exitI - off, +m.net.toFixed(1), day(m.entryT), day(m.exitT)]);
  return { marks, stopAtr: S.stopAtr, atr: x.atr14[i], date: day(b.t[i]), rule: S.name, why, close: c, sma50: x.sma50[i], sma200: x.sma200[i], rsi14: x.rsi14[i], atrPct: (x.atr14[i] / c) * 100, vol: avgVol ? b.v[i] / avgVol : null, past: statsOf(t.is), later: statsOf(t.oos), chart: b.c.slice(-250).map((v) => +v.toFixed(2)) };
}

const mean = (a) => (a.length ? a.reduce((x, v) => x + v, 0) / a.length : null);
const regimeOf = (pct) => (pct == null ? null : pct > 60 ? "Rising" : pct < 40 ? "Falling" : "Sideways");
function summary(rows) {
  const win = rows.filter((t) => t.net > 0), loss = rows.filter((t) => t.net <= 0);
  let run = 0, streak = 0;
  for (const t of [...rows].sort((a, b) => (a.exit < b.exit ? -1 : 1))) { run = t.net <= 0 ? run + 1 : 0; streak = Math.max(streak, run); }
  return { n: rows.length, win: rows.length ? win.length / rows.length : null, avgWin: mean(win.map((t) => t.net)), avgLoss: mean(loss.map((t) => t.net)), expR: mean(rows.map((t) => t.R)), streak };
}
// The same rules pooled over every stock, split by how broad the market was at entry.
function marketEvidence(data) {
  const br = new Map();
  for (const b of data.values()) {
    let sum = 0;
    b.c.forEach((v, i) => {
      sum += v - (i >= 200 ? b.c[i - 200] : 0);
      if (i < 199) return;
      const d = day(b.t[i]), e = br.get(d) || [0, 0];
      br.set(d, [e[0] + (v > sum / 200), e[1] + 1]);
    });
  }
  const regime = (d) => { const e = br.get(d); return e ? regimeOf((e[0] / e[1]) * 100) : null; };
  const rows = Object.fromEntries(RULES.map((S) => [S.id, []]));
  for (const b of data.values()) {
    if (b.c.length < 260) continue;
    const x = indicators(b);
    for (const S of RULES) for (const t of runStrategy(b, S, 0.3, x)) {
      const i = t.entryI - 1, risk = (S.stopAtr * x.atr14[i]) / b.o[t.entryI] * 100;
      if (t.reason !== "end" && risk > 0) rows[S.id].push({ net: t.net, R: t.net / risk, exit: day(t.exitT), g: regime(day(b.t[i])) });
    }
  }
  return Object.fromEntries(Object.entries(rows).map(([id, a]) => [id, Object.fromEntries(["All", "Rising", "Sideways", "Falling"].map((g) => [g, summary(g === "All" ? a : a.filter((t) => t.g === g))]))]));
}
function context(sym, data, meta, asOf, breadth, extra) {
  const ret = (b, n) => (b.c.length > n ? (b.c.at(-1) / b.c.at(-1 - n) - 1) * 100 : null);
  const median = (a) => { const v = a.filter((x) => x != null).sort((p, q) => p - q); return v.length ? v[v.length >> 1] : null; };
  const b = data.get(sym), sector = meta.get(sym)?.sector, all = [...data.values()];
  const peers = [...data].filter(([k]) => sector && meta.get(k)?.sector === sector).map(([, v]) => v);
  const gap = (n) => { const own = ret(b, n), m = median(all.map((v) => ret(v, n))); return own == null || m == null ? null : own - m; };
  const deliv = (extra.deliv?.rows?.[sym] || []).filter((v) => v != null);
  return { date: asOf, regime: regimeOf(breadth), sector, rs1m: gap(21), rs3m: gap(63), sector3m: median(peers.map((v) => ret(v, 63))), market3m: median(all.map((v) => ret(v, 63))),
    tradedCr: mean(b.c.slice(-20).map((c, k) => c * b.v.slice(-20)[k])) / 1e7, deliv: deliv.at(-1) ?? null, delivAvg: mean(deliv),
    results: (extra.calendar || []).find((e) => e.s === sym && e.d >= asOf)?.d ?? null };
}
function review(t, b) {
  const i = b.t.findIndex((v) => day(v) === t.entryDate), j = b.t.findIndex((v) => day(v) === t.exitDate);
  if (i < 0 || j < i) return t.review;
  const k = Math.min(10, b.c.length - 1 - j);
  return { up: (Math.max(...b.h.slice(i, j + 1)) / b.o[i] - 1) * 100, down: (Math.min(...b.l.slice(i, j + 1)) / b.o[i] - 1) * 100, days: k, after: k ? (b.c[j + k] / b.c[j] - 1) * 100 : null };
}

function addResearch(s, data, meta, asOf, extra) {
  for (const p of [...s.pos, ...s.orders, ...(s.top || [])]) {
    const b = data.get(p.sym);
    if (!b) continue;
    if (!p.research) {
      let S = RULES.find((e) => e.id === p.rule), at = b.t.findIndex((t) => day(t) === p.refDate), fired = true;
      if (!S) { // top 20 row: the rule firing today, else the one with the best record
        const x = indicators(b);
        at = b.c.length - 1;
        const rank = RULES.filter((e) => !e.optIn).map((e) => ({ e, on: x.ok[at] && e.entry(x, at), avg: statsOf(runStrategy(b, e, 0.3, x)).avgPct ?? -1e9 })).sort((p, q) => q.on - p.on || q.avg - p.avg)[0];
        S = rank.e; fired = !!rank.on;
      }
      if (at < 200) continue;
      p.research = { ...explain(b, S, at), ruleId: S.id, fired, ...(day(b.t[at]) === asOf && { score: s.top?.find((e) => e.sym === p.sym)?.score, breadth: s.breadth }) };
      if (p.research.score != null) p.research.score = Math.round(p.research.score);
    }
    p.research.ctx ??= context(p.sym, data, meta, asOf, s.breadth, extra);
  }
}

export function step(state, data, meta, asOf, fresh, config = {}, extra = {}) {
  const C = { ...DEFAULTS, ...config };
  const s = state || { since: asOf, date: "", startCash: C.capital, cash: C.capital, pos: [], orders: [], closed: [], curve: [] };
  if (asOf <= s.date) {
    // same day rerun: no trading, but fill in any missing research
    s.newEvents = []; addResearch(s, data, meta, s.date, extra); s.evidence ??= marketEvidence(data); return s;
  }
  s.newEvents = [];
  const note = (type, sym, d, text) => s.newEvents.push({ id: `${d}:${type}:${sym}`, type, sym, d, text });
  const rs = (v) => "₹" + v.toFixed(2);
  const sell = (p, px, date, reason) => {
    note("SOLD", p.sym, date, `Sold ${p.qty} at ${rs(px)} (${reason})`);
    s.cash += p.qty * px * (1 - SIDE);
    s.closed.push({ sym: p.sym, rule: p.rule, qty: p.qty, entry: p.entry, entryDate: p.entryDate, exit: px, exitDate: date, reason, research: p.research, pl: p.qty * (px * (1 - SIDE) - p.entry * (1 + SIDE)) });
  };
  // 1. replay every new bar for pending buys and open positions
  const items = [...s.pos, ...s.orders];
  s.pos = []; s.orders = [];
  for (let p of items) {
    const b = data.get(p.sym), S = RULES.find((r) => r.id === p.rule);
    const at = b ? b.t.findIndex((t) => day(t) === p.refDate) : -1;
    if (at < 0) { (p.entry ? s.pos : s.orders).push(p); continue; }
    // splits and bonuses: history is re-adjusted, so rescale stored prices
    const f = b.c[at] / p.refClose;
    if (Math.abs(f - 1) > 0.02) p = { ...p, refClose: b.c[at], atr: p.atr * f, ...(p.entry && { entry: p.entry * f, stop: p.stop * f, target: p.target && p.target * f, hi: p.hi && p.hi * f, qty: Math.round(p.qty / f) }) };
    const x = indicators(b);
    let gone = false;
    for (let i = at + 1; i < b.c.length && !gone; i++) {
      const d = day(b.t[i]);
      if (d <= s.date) continue;
      if (!p.entry) {
        const jump = (b.o[i] / p.refClose - 1) * 100;
        if (C.maxGapPct > 0 && jump > C.maxGapPct) { note("SKIPPED", p.sym, d, `Not bought: opened ${jump.toFixed(1)}% above the signal price`); gone = true; break; }
        const stop = b.o[i] - S.stopAtr * p.atr;
        const qty = Math.floor(Math.min((p.equity * C.riskPct / 100) / (b.o[i] - stop), (p.equity * C.maxStockPct / 100) / b.o[i], s.cash / (b.o[i] * (1 + SIDE))));
        if (qty < 1) { gone = true; break; }
        s.cash -= qty * b.o[i] * (1 + SIDE);
        p = { ...p, qty, entry: b.o[i], entryDate: d, stop, hi: b.o[i], target: C.targetR > 0 ? b.o[i] + C.targetR * (b.o[i] - stop) : null };
        note("BOUGHT", p.sym, d, `Bought ${qty} at ${rs(b.o[i])}, stop ${rs(stop)}`);
      } else if (p.sellNext) { sell(p, b.o[i], d, p.sellNext); gone = true; break; }
      if (b.l[i] <= p.stop) { sell(p, Math.min(b.o[i], p.stop), d, "stop"); gone = true; break; }
      if (p.target && b.h[i] >= p.target) { sell(p, Math.max(b.o[i], p.target), d, "target"); gone = true; break; }
      // trailing stop moves after today's low is checked, so it applies from the next bar
      p.hi = Math.max(p.hi ?? p.entry, b.h[i]);
      if (C.trailAtr > 0) p.stop = Math.max(p.stop, p.hi - C.trailAtr * p.atr);
      const held = i - b.t.findIndex((t) => day(t) === p.entryDate) + 1;
      if (S.maxHold && held >= S.maxHold) p.sellNext = "time";
      else if (S.exit(x, i)) p.sellNext = "signal";
      if (p.sellNext) note("SELL", p.sym, d, `Sell at next open (${p.sellNext})`);
    }
    if (!gone) { p.last = b.c.at(-1); (p.entry ? s.pos : s.orders).push(p); }
  }
  // 2. today's list and new orders
  const equity = s.cash + s.pos.reduce((a, p) => a + p.qty * (p.last ?? p.entry), 0);
  let above = 0, total = 0;
  for (const b of data.values()) if (b.c.length >= 200 && day(b.t.at(-1)) === asOf) { total++; if (b.c.at(-1) > b.c.slice(-200).reduce((a, v) => a + v, 0) / 200) above++; }
  s.breadth = total ? Math.round((above / total) * 100) : null;
  let marketOk = !C.minBreadthPct || s.breadth >= C.minBreadthPct;
  // Quick dip on its own runs as tested: scan every stock, buy only while Nifty 50 is above its 200-day average
  const dipOnly = C.rules.length === 1 && C.rules[0] === "quick_dip";
  if (dipOnly) {
    const n = (extra.nifty || []).filter(([t]) => day(t) <= asOf).slice(-200);
    s.niftyUp = n.length === 200 && day(n.at(-1)[0]) === asOf ? n.at(-1)[1] > n.reduce((a, v) => a + v[1], 0) / 200 : null;
    marketOk = marketOk && s.niftyUp === true;
  } else delete s.niftyUp;
  // portfolio limits (0 = off)
  const now = s.pos.reduce((a, p) => a + p.qty * p.last, s.cash), high = Math.max(s.startCash, now, ...s.curve.map((c) => c.v));
  s.paused = C.pauseDrawdownPct > 0 && (1 - now / high) * 100 >= C.pauseDrawdownPct;
  const sectorFull = (sym) => { const sec = meta.get(sym)?.sector; return C.maxPerSector > 0 && !!sec && [...s.pos, ...s.orders].filter((p) => meta.get(p.sym)?.sector === sec).length >= C.maxPerSector; };
  const openRisk = () => s.pos.reduce((a, p) => a + Math.max(0, p.qty * (p.last - p.stop)), 0) + s.orders.length * now * C.riskPct / 100;
  const riskFull = () => C.maxOpenRiskPct > 0 && openRisk() + now * C.riskPct / 100 > now * C.maxOpenRiskPct / 100 + 1e-6;
  const dips = () => [...data].flatMap(([sym, b]) => {
    const L = b.c.length - 1;
    if (L < 200 || day(b.t[L]) !== asOf || b.c[L] < 20 || b.c.slice(-20).reduce((a, c, k) => a + c * b.v[L - 19 + k], 0) / 20 < 1e7) return [];
    const x = indicators(b);
    return QUICK_DIP.entry(x, L) ? [{ sym, rsi: x.rsi2[L], score: 100 - x.rsi2[L], mom: b.c[L] / b.c[L - 126] - 1 }] : [];
  }).sort((p, q) => p.rsi - q.rsi).slice(0, 20);
  const rules = RULES.filter((S) => (C.rules.length ? C.rules.includes(S.id) : !S.optIn));
  s.top = (dipOnly ? dips() : pick(data, meta, asOf)).map((r) => {
    const b = data.get(r.sym), x = indicators(b), L = b.c.length - 1;
    const rec = rules.map((S) => { const t = splitTrades(runStrategy(b, S, 0.3, x), b); return { S, st: statsOf(t.is), oos: statsOf(t.oos) }; });
    const armed = rec.filter((e) => x.ok[L] && e.S.entry(x, L) && (dipOnly || (e.st.n >= C.minTrades && e.st.avgPct > 0 && (!C.requireLaterProfit || e.oos.avgPct > 0)))).sort((p, q) => q.st.avgPct - p.st.avgPct)[0];
    const held = [...s.pos, ...s.orders].some((p) => p.sym === r.sym);
    if (armed && fresh && !held && marketOk && !s.paused && !sectorFull(r.sym) && !riskFull() && s.pos.length + s.orders.length < C.maxPositions) {
      s.orders.push({ sym: r.sym, rule: armed.S.id, refDate: asOf, refClose: b.c[L], atr: x.atr14[L], equity });
      note("BUY", r.sym, asOf, `Buy at next open (${armed.S.name}), last close ${rs(b.c[L])}, approx stop ${rs(b.c[L] - armed.S.stopAtr * x.atr14[L])}`);
    }
    return { ...r, close: b.c[L], signal: armed?.S.name ?? null, oosAvg: armed?.oos.avgPct ?? null, oosN: armed?.oos.n ?? null };
  });
  addResearch(s, data, meta, asOf, extra);
  for (const t of s.closed) if (data.has(t.sym) && (t.review?.days ?? 0) < 10) t.review = review(t, data.get(t.sym));
  s.evidence = marketEvidence(data);
  s.date = asOf; s.equity = equity; s.fresh = fresh; s.config = C;
  s.events = [...(s.events || []), ...s.newEvents].slice(-100);
  s.curve.push({ d: asOf, v: Math.round(equity) });
  return s;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = new URL("../", import.meta.url), out = new URL("public/autopilot.json", root), cfg = new URL("public/autopilot-config.json", root);
  const meta = new Map(JSON.parse(readFileSync(new URL("public/data-list.json", root))).stocks.map((m) => [m.symbol, m]));
  const data = new Map();
  const walk = (dir) => { for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) { if (!/^(bhav|daily)$/i.test(e.name)) walk(new URL(e.name + "/", dir)); continue; }
    if (!e.name.endsWith(".json.gz")) continue;
    try {
      const j = JSON.parse(gunzipSync(readFileSync(new URL(e.name, dir))));
      if (!meta.has(j.sym) || !j.bars) continue;
      const B = Array.isArray(j.bars) ? Object.fromEntries(["t", "o", "h", "l", "c", "v"].map((k, i) => [k, j.bars.map((r) => r[i])])) : j.bars;
      const keep = B.c.map((_, i) => i).filter((i) => B.o[i] > 0 && B.h[i] > 0 && B.l[i] > 0 && B.c[i] > 0);
      data.set(j.sym, Object.fromEntries(["t", "o", "h", "l", "c", "v"].map((k) => [k, keep.map((i) => (B[k] || B.c)[i])])));
    } catch (err) { console.log("skipped", e.name, err.message); }
  } };
  walk(new URL("history/", root));
  let nifty = [];
  try {
    const bars = JSON.parse(gunzipSync(readFileSync(new URL("history/I/IDX_NSEI.json.gz", root)))).bars;
    nifty = Array.isArray(bars) ? bars.map((r) => [r[0], r[4]]) : bars.t.map((t, i) => [t, bars.c[i]]);
  } catch { /* no stored index */ }
  try {
    const r = await fetch("https://query1.finance.yahoo.com/v8/finance/chart/%5ENSEI?range=2y&interval=1d", { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(15000) });
    const x = (await r.json()).chart.result[0];
    nifty = x.timestamp.map((t, i) => [t, x.indicators.quote[0].close[i]]);
  } catch { /* stored index is the fallback */ }
  nifty = nifty.filter(([, c]) => c > 0);
  // refresh large companies from Yahoo (same source as the portal); stored history is the fallback
  const now = new Date(Date.now() + 19800000);
  let got = 0;
  for (const [sym, m] of meta) {
    if (!(m.mcap >= 5e10)) continue;
    try {
      const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}.NS?range=10y&interval=1d`, { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(15000) });
      const x = (await r.json()).chart.result[0], q = x.indicators.quote[0];
      let rows = x.timestamp.map((t, i) => [t, q.open[i], q.high[i], q.low[i], q.close[i], q.volume[i] || 0]).filter((v) => v.slice(1, 5).every((n) => n > 0));
      if (rows.length && day(rows.at(-1)[0]) === now.toISOString().slice(0, 10) && now.getUTCHours() < 16) rows = rows.slice(0, -1);
      if (rows.length) { data.set(sym, Object.fromEntries(["t", "o", "h", "l", "c", "v"].map((k, i) => [k, rows.map((v) => v[i])]))); got++; }
    } catch (err) { /* keep stored history */ }
    await new Promise((res) => setTimeout(res, 250));
  }
  console.log("refreshed from Yahoo:", got);
  // market date = the latest date that at least 100 stocks share
  const count = {};
  for (const b of data.values()) { const d = day(b.t.at(-1)); count[d] = (count[d] || 0) + 1; }
  const asOf = Object.keys(count).filter((d) => count[d] >= 100).sort().at(-1);
  if (!asOf) throw new Error("No usable price history");
  const fresh = (Date.now() - Date.parse(asOf)) / 864e5 <= 4;
  const s = step(existsSync(out) ? JSON.parse(readFileSync(out)) : null, data, meta, asOf, fresh, existsSync(cfg) ? JSON.parse(readFileSync(cfg)) : {},
    { nifty, ...Object.fromEntries(["calendar", "deliv"].map((k) => { try { return [k, JSON.parse(readFileSync(new URL(`public/${k}.json`, root)))]; } catch { return [k, null]; } })) });
  writeFileSync(out, JSON.stringify(s));
  console.log("autopilot", asOf, "fresh", fresh, "top", s.top?.length, "orders", s.orders.length, "positions", s.pos.length);
  const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_CHAT_ID: chat } = process.env;
  if (token && chat && s.newEvents.length) {
    const text = "Autopilot (paper)\n" + s.newEvents.map((e) => `${e.type} ${e.sym} ${e.d}: ${e.text}`).join("\n");
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chat_id: chat, text: text.slice(0, 4000) }) }).catch(() => null);
    console.log("telegram", res?.ok ? "sent" : "failed");
  }
}
