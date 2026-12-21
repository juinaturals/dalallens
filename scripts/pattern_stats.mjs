// How have these patterns actually worked? Walks back through packed daily history, runs the chart's detector at sampled past days,
// then checks whether price reached the target before the stop within HOLD bars. Writes public/pattern-stats.json.
// Settings by environment: STOCKS (default 400, most traded first), STEP (days between checks, default 7), BARS (history length, default 1500), HOLD (default 30).
import { readdir, readFile, writeFile } from "node:fs/promises";
import { loadDays, makeTail, extend, unsafe } from "./lib/tail.mjs";
// Sessions saved since the packed history ends (history/daily, written by fetch_bhav_daily.mjs). An empty folder means packed history only, as before.
const TAIL = makeTail(loadDays(new URL("../history/daily/", import.meta.url)));
globalThis.window = globalThis;
await import("../public/patterns.js"); await import("../public/detect.js"); await import("../public/history-codec.js");
const E = process.env, STOCKS = +E.STOCKS || 400, STEP = +E.STEP || 7, BARS = +E.BARS || 1500, HOLD = +E.HOLD || 30, WIN = 260;
const root = new URL("../packed/prices/", import.meta.url), all = [];
for (const sh of await readdir(root)) for (const f of await readdir(new URL(sh + "/", root))) if (f.endsWith(".bin") && !f.startsWith("IDX_")) all.push([sh, f]);
const loaded = [];
for (const [sh, f] of all) {
  try {
    const b = await readFile(new URL(sh + "/" + f, root)), h0 = await DLHistory.decodeHistory(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), h = extend(unsafe(f.slice(0, -4)), h0, TAIL);
    if (h.length < 400) continue;
    const B = h.map((x) => ({ time: x.d, open: x.o, high: x.h, low: x.l, close: x.c, volume: x.v }));
    loaded.push({ f, B, tov: B.slice(-60).reduce((s, x) => s + x.close * x.volume, 0) / 60 });
  } catch {}
}
loaded.sort((a, b) => b.tov - a.tov);
const stats = new Map(); let calls = 0; const t0 = Date.now();
for (const { f, B } of loaded.slice(0, STOCKS)) {
  const lastSeen = new Map();
  for (let i = Math.max(WIN, B.length - BARS); i < B.length - HOLD; i += STEP) {
    const r = DLDetect.analyse(B.slice(Math.max(0, i - WIN), i + 1)); calls++;
    if (!r) continue;
    for (const x of r.list) {
      if (!(x.target > 0 && x.stop > 0 && x.dir)) continue;
      const key = x.name + (x.confirmed ? "1" : "0");
      if (i - (lastSeen.get(key) ?? -99) < 15) continue; lastSeen.set(key, i);   // count one pattern once, not on every nearby day
      const px = B[i].close, up = x.dir > 0; let out = "timeout", end = B[Math.min(i + HOLD, B.length - 1)].close;
      for (let k = i + 1; k <= Math.min(i + HOLD, B.length - 1); k++) {
        const hit = up ? B[k].high >= x.target : B[k].low <= x.target, stop = up ? B[k].low <= x.stop : B[k].high >= x.stop;
        if (stop) { out = "loss"; break; } if (hit) { out = "win"; break; }          // a bar touching both counts as a loss
      }
      const ret = ((out === "win" ? x.target : out === "loss" ? x.stop : end) / px - 1) * (up ? 1 : -1) * 100;
      const k2 = x.name + "|" + (up ? "bull" : "bear") + "|" + (x.confirmed ? "c" : "f"), s = stats.get(k2) || { n: x.name, d: up ? 1 : -1, c: !!x.confirmed, count: 0, win: 0, loss: 0, to: 0, ret: 0 };
      s.count++; s[out === "win" ? "win" : out === "loss" ? "loss" : "to"]++; s.ret += ret; stats.set(k2, s);
    }
  }
}
const rows = [...stats.values()].filter((s) => s.count >= 15).map((s) => ({ n: s.n, d: s.d, c: s.c, count: s.count, win: Math.round(1000 * s.win / s.count) / 10, loss: Math.round(1000 * s.loss / s.count) / 10, to: Math.round(1000 * s.to / s.count) / 10, ret: Math.round(100 * s.ret / s.count) / 100 })).sort((a, b) => b.count - a.count);
await writeFile(new URL("../public/pattern-stats.json", import.meta.url), JSON.stringify({ at: Date.now(), stocks: Math.min(STOCKS, loaded.length), step: STEP, hold: HOLD, checks: calls, rows }));
console.log(`${calls} detector runs in ${Math.round((Date.now() - t0) / 1000)}s, ${rows.length} pattern groups`);
