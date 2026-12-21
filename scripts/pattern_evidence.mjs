// Market-wide track record of the chart patterns, split into a training period and a test period.
// Same detector and same rules as scripts/pattern_stats.mjs (one count per pattern per 15 bars, win = target reached before stop,
// loss = stop first, timeout = neither within HOLD bars), plus two things pattern_stats does not give:
//   - the period each breakout falls in (before TEST_FROM = training, after = test)
//   - the worst adverse move inside the holding period (the largest drop against the trade), a drawdown measure per signal.
// Runs offline on packed/prices (no internet). Writes public/pattern-evidence.json.
// Settings: STOCKS (most traded first, default 400), STEP (default 7), BARS (default 1500), HOLD (default 30).
import { readdir, readFile, writeFile } from "node:fs/promises";
import vm from "node:vm";
import { loadDays, makeTail, extend, unsafe } from "./lib/tail.mjs";
// Sessions saved since the packed history ends (history/daily, written by fetch_bhav_daily.mjs). An empty folder means packed history only, as before.
const TAIL = makeTail(loadDays(new URL("../history/daily/", import.meta.url)));
globalThis.window = globalThis;
await import("../public/patterns.js"); await import("../public/detect.js");
const codecSrc = await readFile(new URL("../public/history-codec.js", import.meta.url), "utf8");
const sandbox = { module: { exports: {} }, Blob, Response, DecompressionStream, Uint8Array, console };
sandbox.globalThis = sandbox; vm.runInNewContext(codecSrc, sandbox);
const { decodeHistory } = sandbox.module.exports;

import { afterCostAndTax, describeModel } from "../public/cost-core.mjs";
const SURV = process.env.SURVIVORSHIP !== "0";
const E = process.env, STOCKS = +E.STOCKS || 400, STEP = +E.STEP || 7, BARS = +E.BARS || 1500, HOLD = +E.HOLD || 30, WIN = 260;
const TEST_FROM = "2023-01-01";
// Bad price bars: a single-day move beyond this is treated as a data error (for example a bad print), not a real move.
const BAD_MOVE = 0.5;
const iso = (t) => new Date((t + 19800) * 1000).toISOString().slice(0, 10);
const root = new URL("../packed/prices/", import.meta.url);
const all = [];
for (const sh of await readdir(root)) for (const f of await readdir(new URL(sh + "/", root))) if (f.endsWith(".bin") && !f.startsWith("IDX_")) all.push([sh, f]);

const loaded = [];
for (const [sh, f] of all) {
  try {
    const b = await readFile(new URL(sh + "/" + f, root));
    const h = extend(unsafe(f.slice(0, -4)), await decodeHistory(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), TAIL);
    if (h.length < 400) continue;
    const B = h.map((x) => ({ time: x.d, open: x.o, high: x.h, low: x.l, close: x.c, volume: x.v }));
    loaded.push({ B, tov: B.slice(-60).reduce((s, x) => s + x.close * x.volume, 0) / 60 });
  } catch {}
}
loaded.sort((a, b) => b.tov - a.tov);

// Survivorship: add the stocks later delisted (history/bhav_index.json), using their raw daily bars in packed/bhav.
// Left out if the index flags a possible corporate action or any day moves more than 30% (raw prices are not adjusted for splits).
const survivorship = { listed: 0, withData: 0, included: 0, excludedCorporateAction: 0, excludedBigMove: 0, noData: 0 };
const delistedLoaded = [];
if (SURV) {
  const idx = JSON.parse(await readFile(new URL("../history/bhav_index.json", import.meta.url), "utf8")).index || {};
  for (const [sym, info] of Object.entries(idx)) {
    if (!info || info.delisted !== true) continue;
    survivorship.listed++;
    let B;
    try {
      const b = await readFile(new URL("../packed/bhav/" + sym.charAt(0).toUpperCase() + "/" + sym + ".bin", import.meta.url));
      const h = await decodeHistory(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
      B = h.map((x) => ({ time: x.d, open: x.o, high: x.h, low: x.l, close: x.c, volume: x.v }));
      survivorship.withData++;
    } catch { survivorship.noData++; continue; }
    if (B.length < 400) continue;
    if ((info.possibleCorporateAction || []).length) { survivorship.excludedCorporateAction++; continue; }
    let big = false;
    for (let k = 1; k < B.length && !big; k++) if (Math.abs(B[k].close / B[k - 1].close - 1) > 0.3) big = true;
    if (big) { survivorship.excludedBigMove++; continue; }
    const tov = B.slice(-60).reduce((t, x) => t + x.close * x.volume, 0) / 60;
    delistedLoaded.push({ B, tov, delisted: true });
  }
}
survivorship.included = delistedLoaded.length;

// per key: name|bias|c|period -> { n, win, loss, to, rets[], worstAdverse (most negative adverse move, %) }
const cells = new Map();
const cell = (k, base) => { let c = cells.get(k); if (!c) cells.set(k, c = { ...base, n: 0, win: 0, loss: 0, to: 0, rets: [], nets: [], worst: 0 }); return c; };
let breakouts = 0, skippedBad = 0;
for (const { B, tov } of [...loaded.slice(0, STOCKS), ...delistedLoaded]) {
  const tovCr = tov / 1e7;   // average daily traded value in ₹ crore (last 60 bars), for slippage
  const lastSeen = new Map();
  // indices of bars whose close moved more than BAD_MOVE from the previous close
  const bad = [];
  // a bad bar: the close, high or low jumps more than BAD_MOVE away from the previous close
  for (let k = 1; k < B.length; k++) if (Math.abs(B[k].close / B[k - 1].close - 1) > BAD_MOVE || Math.abs(B[k].high / B[k - 1].close - 1) > BAD_MOVE || Math.abs(B[k].low / B[k - 1].close - 1) > BAD_MOVE) bad.push(k);
  let bi = 0;
  for (let i = Math.max(WIN, B.length - BARS); i < B.length - HOLD; i += STEP) {
    // skip a breakout whose holding window contains a bad bar: its result and worst move would be wrong
    while (bi < bad.length && bad[bi] <= i) bi++;
    if (bi < bad.length && bad[bi] <= i + HOLD) { skippedBad++; continue; }
    const r = globalThis.DLDetect.analyse(B.slice(Math.max(0, i - WIN), i + 1));
    if (!r) continue;
    for (const x of r.list) {
      if (!(x.target > 0 && x.stop > 0 && x.dir)) continue;
      const key0 = x.name + (x.confirmed ? "1" : "0");
      if (i - (lastSeen.get(key0) ?? -99) < 15) continue; lastSeen.set(key0, i);
      const up = x.dir > 0, px = B[i].close, date = iso(B[i].time);
      const period = date < TEST_FROM ? "train" : "test";
      let out = "timeout", end = B[Math.min(i + HOLD, B.length - 1)].close, worst = 0;
      // a move against the trade cannot be worse than the price falling to zero for a buy, so a worst move beyond -100% is capped for longs
      for (let k = i + 1; k <= Math.min(i + HOLD, B.length - 1); k++) {
        const adverse = Math.max(((up ? B[k].low : B[k].high) / px - 1) * (up ? 100 : -100), -100);   // negative = moved against the trade, capped at -100%
        if (adverse < worst) worst = adverse;
        const hit = up ? B[k].high >= x.target : B[k].low <= x.target, stop = up ? B[k].low <= x.stop : B[k].high >= x.stop;
        if (stop) { out = "loss"; break; } if (hit) { out = "win"; break; }
      }
      const ret = ((out === "win" ? x.target : out === "loss" ? x.stop : end) / px - 1) * (up ? 100 : -100);
      const base = { name: x.name, bias: up ? "bull" : "bear", confirmed: !!x.confirmed, period };
      const c = cell(x.name + "|" + base.bias + "|" + (x.confirmed ? "c" : "f") + "|" + period, base);
      c.n++; c[out === "timeout" ? "to" : out]++; c.rets.push(ret); c.nets.push(afterCostAndTax(ret, tovCr)); if (worst < c.worst) c.worst = worst;
      breakouts++;
    }
  }
}
const med = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const rows = [...cells.values()].filter((c) => c.n >= 10).map((c) => ({
  name: c.name, bias: c.bias, confirmed: c.confirmed, period: c.period, n: c.n,
  hitPct: +(c.win / c.n * 100).toFixed(1), lossPct: +(c.loss / c.n * 100).toFixed(1), timeoutPct: +(c.to / c.n * 100).toFixed(1),
  medianRetPct: +med(c.rets).toFixed(2), medianRetAfterCostPct: +med(c.nets).toFixed(2), worstAdversePct: +c.worst.toFixed(1),
})).sort((a, b) => a.name.localeCompare(b.name) || a.bias.localeCompare(b.bias) || a.period.localeCompare(b.period));

const out = {
  at: new Date().toISOString().slice(0, 10), stocks: Math.min(STOCKS, loaded.length), step: STEP, hold: HOLD, testFrom: TEST_FROM,
  breakouts, rows, badBarMove: BAD_MOVE, skippedForBadBars: skippedBad,
  survivorship: SURV ? survivorship : null,
  costModel: describeModel(),
  definitions: {
    hitPct: "share of breakouts where the target was reached before the stop within the hold period",
    lossPct: "share where the stop was reached first",
    timeoutPct: "share where neither was reached within the hold period",
    medianRetAfterCostPct: "median return after trading costs (liquidity-based slippage and charges) and short-term tax on gains (see costModel). This is the figure the grades use",
    medianRetPct: "median return from the breakout price to the exit (target, stop or last close in the hold period), in the direction of the pattern",
    worstAdversePct: "the largest move against the pattern at any point in the hold period (a drawdown measure). Negative = against the trade. Breakouts whose hold period has a single-day move over 50% are left out as bad data",
  },
  limits: [
    "Survivorship: delisted stocks are included where their raw history is clean. Stocks with a possible corporate action or a 30% daily move are left out, so some delisted stocks are missing.",
    "Breakouts from the same stock overlap in time; counts overstate independent evidence.",
    "Costs and tax use planning assumptions (costModel), not broker quotes. Actual slippage varies by day and order size.",
    "Past results are not a forecast. A split by period is a check, not proof.",
  ],
};
await writeFile(new URL("../public/pattern-evidence.json", import.meta.url), JSON.stringify(out, null, 1) + "\n");
console.log("stocks:", out.stocks, "breakouts:", breakouts, "rows:", rows.length);
