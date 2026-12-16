// Forward test: once a week, record what the backtested rules call today. Nothing is filled in after the fact.
import "../public/engine.js";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fetchOne } from "./fetch_history.mjs";
import { decide, tradable, marketOk, steadiness, DEFAULTS as O } from "./portfolio-backtest.mjs";

const day = (t) => new Date((t + 19800) * 1000).toISOString().slice(0, 10);
const COST = 0.5; // per cent for a buy and a sell together

// Second list: the same rules, limited to companies whose score is at least MIN_SCORE today.
export const MIN_SCORE = 60;
export const qualityOnly = (symbols, fs) => { const i = fs.cols.indexOf("sc"); return symbols.filter((s) => (fs.rows[s]?.[i] ?? 0) >= MIN_SCORE); };

export async function step(state, { nifty, candidates, getBars }) {
  const date = day(nifty.t.at(-1));
  if (state.lastRun && (Date.parse(date) - Date.parse(state.lastRun)) / 864e5 < 5) return state;
  const niftyOn = (d) => { let i = nifty.t.length - 1; while (i > 0 && day(nifty.t[i]) > d) i--; return nifty.c[i]; };
  const read = (b) => globalThis.Engine.analyse(b);
  const open = [], closed = [...(state.closed || [])];
  let unchecked = 0;
  for (const p of state.open || []) {
    const b = await getBars(p.sym), a = b && read(b);
    if (!a || !a.ctx) { open.push(p); unchecked++; continue; }
    // entry price is looked up again so that later splits and bonuses do not look like gains or losses
    let i = b.t.findIndex((t) => day(t) >= p.date); if (i < 0) i = b.t.length - 1;
    const buy = b.c[i], price = b.c.at(-1), peak = Math.max(...b.c.slice(i));
    const k = decide({ held: true, dirs: a.ctx.dirs, bear: (a.rev?.bear?.grade) || "", offPeak: 1 - price / peak, stopPct: O.stopPct });
    const row = { sym: p.sym, date: p.date, buy, price, ret: +((price / buy - 1) * 100 - COST).toFixed(2), nifty: +((niftyOn(date) / niftyOn(p.date) - 1) * 100).toFixed(2) };
    if (k === "SELL_ALL") closed.push({ ...row, sold: date }); else open.push(row);
  }
  const buyingAllowed = marketOk(nifty.c, nifty.c.length - 1);
  if (buyingAllowed && open.length < O.maxPositions) {
    const have = new Set(open.map((p) => p.sym)), found = [];
    for (const sym of candidates) {
      if (have.has(sym) || closed.some((c) => c.sym === sym && c.sold === date)) continue;
      const b = await getBars(sym);
      if (!b || day(b.t.at(-1)) !== date || !tradable(b, b.t.length - 1, O)) continue;
      const a = read(b);
      if (!a || !a.ctx || a.ret6m == null) continue;
      if (decide({ held: false, dirs: a.ctx.dirs, bear: (a.rev?.bear?.grade) || "" }) !== "BUY") continue;
      found.push({ sym, price: b.c.at(-1), score: a.ret6m / steadiness(b.c, b.c.length - 1) });
    }
    found.sort((x, y) => y.score - x.score);
    for (const f of found.slice(0, O.maxPositions - open.length))
      open.push({ sym: f.sym, date, buy: f.price, price: f.price, ret: -COST, nifty: 0, isNew: true });
  }
  for (const p of open) if (p.date !== date) delete p.isNew;
  return { started: state.started || date, lastRun: date, buyingAllowed, unchecked, open, closed };
}

async function main() {
  const file = "public/tracker.json";
  const state = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  const dd = JSON.parse(gunzipSync(readFileSync("public/dd.bin")).toString());
  const iTov = dd.cols.indexOf("tov"), iPx = dd.cols.indexOf("px");
  const candidates = Object.entries(dd.rows).filter(([, r]) => r[iTov] >= 3 && (iPx < 0 || r[iPx] >= O.minPrice)).map(([s]) => s);
  let asked = 0, failed = 0;
  const cache = new Map();
  const getBars = async (sym) => {
    if (cache.has(sym)) return cache.get(sym);
    let r = await fetchOne(sym, fetch, O.warmup);
    for (let n = 0; n < 2 && (r.status === "ratelimit" || r.status === "error"); n++) { await new Promise((z) => setTimeout(z, 60000)); r = await fetchOne(sym, fetch, O.warmup); }
    asked++; if (r.status === "ratelimit" || r.status === "error") failed++;
    await new Promise((z) => setTimeout(z, 400));
    cache.set(sym, r.bars || null);
    return r.bars || null;
  };
  const nifty = await getBars("^NSEI");
  if (!nifty) throw new Error("No Nifty data; nothing recorded.");
  const next = await step(state, { nifty, candidates, getBars });
  const fs = JSON.parse(gunzipSync(readFileSync("public/fs.bin")).toString());
  next.quality = await step(state.quality || {}, { nifty, candidates: qualityOnly(candidates, fs), getBars });
  if (failed > asked * 0.05) throw new Error(`${failed} of ${asked} fetches failed; nothing recorded. Run it again.`);
  writeFileSync(file, JSON.stringify(next, null, 1));
  console.log(`${next.lastRun}: ${next.open.length} open, ${next.closed.length} closed`);
}
if (process.argv[1] && process.argv[1].endsWith("call-tracker.mjs")) main().catch((e) => { console.error(e.message); process.exit(1); });
