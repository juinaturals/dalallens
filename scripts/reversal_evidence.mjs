// Track record of the reversal signals (the nightly reversal scan), split into a training period and a test period.
// For each stock, at sampled dates in the past, it asks the same engine whether a bullish or bearish reversal was flagged,
// then measures what the price did over the next 63 trading days in the direction of the signal.
// Runs offline on packed/prices (no internet). Writes public/reversal-evidence.json.
// Settings: STOCKS (most traded first, default 3000), STEP (default 10), BARS (default 1000), HOLD (default 63).
import { readdir, readFile, writeFile } from "node:fs/promises";
import vm from "node:vm";
import { loadDays, makeTail, extend, unsafe } from "./lib/tail.mjs";
// Sessions saved since the packed history ends (history/daily, written by fetch_bhav_daily.mjs). An empty folder means packed history only, as before.
const TAIL = makeTail(loadDays(new URL("../history/daily/", import.meta.url)));
import "../public/engine.js";
import { afterCostAndTax, describeModel } from "../public/cost-core.mjs";

const E = process.env, STOCKS = +E.STOCKS || 3000, STEP = +E.STEP || 10, BARS = +E.BARS || 2500, HOLD = +E.HOLD || 63;
const BAD_MOVE = 0.5; // a single-day move over 50% is treated as bad data, as in the pattern record
const TEST_FROM = "2023-01-01", MIN_WARM = 260;
const iso = (t) => new Date((t + 19800) * 1000).toISOString().slice(0, 10);

const codecSrc = await readFile(new URL("../public/history-codec.js", import.meta.url), "utf8");
const sandbox = { module: { exports: {} }, Blob, Response, DecompressionStream, Uint8Array, console };
sandbox.globalThis = sandbox; vm.runInNewContext(codecSrc, sandbox);
const { decodeHistory } = sandbox.module.exports;

const root = new URL("../packed/prices/", import.meta.url);
const files = [];
for (const dir of await readdir(root)) for (const f of await readdir(new URL(dir + "/", root))) if (f.endsWith(".bin") && !f.startsWith("IDX_")) files.push([dir, f]);
const loaded = [];
for (const [dir, f] of files) {
  try {
    const b = await readFile(new URL(dir + "/" + f, root));
    const h = extend(unsafe(f.slice(0, -4)), await decodeHistory(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), TAIL);
    if (h.length < MIN_WARM + HOLD + 50) continue;
    const tov = h.slice(-60).reduce((t, x) => t + x.c * (x.v || 0), 0) / 60 / 1e7; // ₹ crore per day
    loaded.push({ h, tov });
  } catch {}
}
loaded.sort((a, b) => b.tov - a.tov);

// Survivorship: add the stocks later delisted (history/bhav_index.json), using their raw daily bars in packed/bhav.
// Left out if the index flags a possible corporate action or any day moves more than 30% (raw prices are not adjusted for splits).
const SURV = process.env.SURVIVORSHIP !== "0";
const survivorship = { listed: 0, withData: 0, included: 0, excludedCorporateAction: 0, excludedBigMove: 0, noData: 0 };
const delistedLoaded = [];
if (SURV) {
  const idx = JSON.parse(await readFile(new URL("../history/bhav_index.json", import.meta.url), "utf8")).index || {};
  for (const [sym, info] of Object.entries(idx)) {
    if (!info || info.delisted !== true) continue;
    survivorship.listed++;
    let h;
    try {
      const b = await readFile(new URL("../packed/bhav/" + sym.charAt(0).toUpperCase() + "/" + sym + ".bin", import.meta.url));
      h = await decodeHistory(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
      survivorship.withData++;
    } catch { survivorship.noData++; continue; }
    if (h.length < MIN_WARM + HOLD + 50) continue;
    if ((info.possibleCorporateAction || []).length) { survivorship.excludedCorporateAction++; continue; }
    let big = false;
    for (let k = 1; k < h.length && !big; k++) if (Math.abs(h[k].c / h[k - 1].c - 1) > 0.3) big = true;
    if (big) { survivorship.excludedBigMove++; continue; }
    const tov = h.slice(-60).reduce((t, x) => t + x.c * (x.v || 0), 0) / 60 / 1e7;
    delistedLoaded.push({ h, tov });
  }
}
survivorship.included = delistedLoaded.length;

const cells = new Map();
const cell = (k, base) => { let c = cells.get(k); if (!c) cells.set(k, c = { ...base, n: 0, win: 0, rets: [], nets: [], worst: 0 }); return c; };
let signals = 0, skipped = 0;
for (const { h, tov } of [...loaded.slice(0, STOCKS), ...delistedLoaded]) {
  const t = h.map((x) => x.d), o = h.map((x) => x.o), hi = h.map((x) => x.h), lo = h.map((x) => x.l), c = h.map((x) => x.c), v = h.map((x) => x.v || 0);
  const bad = [];
  // a bad bar: the close, high or low jumps more than BAD_MOVE away from the previous close
  for (let k = 1; k < c.length; k++) if (Math.abs(c[k] / c[k - 1] - 1) > BAD_MOVE || Math.abs(hi[k] / c[k - 1] - 1) > BAD_MOVE || Math.abs(lo[k] / c[k - 1] - 1) > BAD_MOVE) bad.push(k);
  let bi = 0;
  for (let i = Math.max(MIN_WARM, h.length - BARS); i < h.length - HOLD; i += STEP) {
    while (bi < bad.length && bad[bi] <= i) bi++;
    if (bi < bad.length && bad[bi] <= i + HOLD) { skipped++; continue; }
    const a = globalThis.Engine.analyse({ t: t.slice(0, i + 1), o: o.slice(0, i + 1), h: hi.slice(0, i + 1), l: lo.slice(0, i + 1), c: c.slice(0, i + 1), v: v.slice(0, i + 1) });
    if (!a || !a.rev) continue;
    for (const side of ["bull", "bear"]) {
      const sig = a.rev[side];
      if (!sig || !sig.grade) continue;
      const up = side === "bull", px = c[i];
      let worst = 0;
      for (let k = i + 1; k <= i + HOLD; k++) {
        const adverse = ((up ? lo[k] : hi[k]) / px - 1) * (up ? 100 : -100);
        if (adverse < worst) worst = Math.max(adverse, -100);   // capped at -100%: a short can lose more in theory, but a move past -100% is shown as -100%
      }
      const gross = ((c[i + HOLD] / px) - 1) * (up ? 100 : -100);
      const period = iso(t[i]) < TEST_FROM ? "train" : "test";
      const cc = cell(side + "|" + sig.grade + "|" + period, { side, grade: sig.grade, period });
      cc.n++; if (gross > 0) cc.win++; cc.rets.push(gross); cc.nets.push(afterCostAndTax(gross, tov)); if (worst < cc.worst) cc.worst = worst;
      signals++;
    }
  }
}
const med = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const rows = [...cells.values()].filter((x) => x.n >= 30).map((x) => ({
  side: x.side, grade: x.grade, period: x.period, n: x.n,
  winPct: +(x.win / x.n * 100).toFixed(1), medianRetPct: +med(x.rets).toFixed(2),
  medianRetAfterCostPct: +med(x.nets).toFixed(2), worstAdversePct: +x.worst.toFixed(1),
})).sort((a, b) => a.side.localeCompare(b.side) || a.grade.localeCompare(b.grade) || a.period.localeCompare(b.period));

const out = {
  at: new Date().toISOString().slice(0, 10), stocks: Math.min(STOCKS, loaded.length), step: STEP, hold: HOLD, testFrom: TEST_FROM,
  signals, skippedForBadBars: skipped, survivorship: SURV ? survivorship : null, rows, costModel: describeModel(),
  definitions: {
    winPct: "share of signals where the price was higher (bull) or lower (bear) after the hold period",
    medianRetPct: "median return over the hold period in the direction of the signal, before costs",
    medianRetAfterCostPct: "the same after trading costs and short-term tax (see costModel). The grades use this",
    worstAdversePct: "the largest move against the signal inside the hold period, capped at -100%. Negative = against the trade. Signals whose hold period has a bad bar (a move over 50%) are left out",
  },
  limits: [
    "Survivorship: delisted stocks are included where their raw history is clean. Stocks with a possible corporate action or a 30% daily move are left out.",
    "Signals on the same stock overlap in time; counts overstate independent evidence.",
    "Costs and tax are planning assumptions, not broker quotes.",
    "Past results are not a forecast. A split by period is a check, not proof.",
  ],
};
await writeFile(new URL("../public/reversal-evidence.json", import.meta.url), JSON.stringify(out, null, 1) + "\n");
console.log("stocks:", out.stocks, "signals:", signals, "rows:", rows.length);
