// Daily pattern scan of every stock in the packed 10-year price files -> public/patterns-daily.json
// Runs the same detector the chart uses (public/detect.js): 17 chart patterns and 16 candle patterns. No network needed.
import { readdir, readFile, writeFile } from "node:fs/promises";
import { loadDays, makeTail, extend } from "./lib/tail.mjs";
// Sessions saved since the packed history ends (history/daily, written by fetch_bhav_daily.mjs). An empty folder means packed history only, as before.
const TAIL = makeTail(loadDays(new URL("../history/daily/", import.meta.url)));
globalThis.window = globalThis;
await import("../public/patterns.js"); await import("../public/detect.js"); await import("../public/history-codec.js");
const root = new URL("../packed/prices/", import.meta.url);
let names = {};
try { for (const x of JSON.parse(await readFile(new URL("../public/all.json", import.meta.url), "utf8"))) names[x[0]] = x[1]; } catch {}
const unsafe = (n) => n.replace(/^IDX_/, "^").replace(/_([0-9a-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
const r2 = (n) => (n == null ? null : Math.round(n * 100) / 100);
const rows = []; let seen = 0, newest = 0;
for (const shard of await readdir(root)) {
  for (const f of await readdir(new URL(shard + "/", root))) {
    if (!f.endsWith(".bin")) continue;
    const sym = unsafe(f.slice(0, -4)); if (sym.startsWith("^")) continue;
    try {
      const b = await readFile(new URL(shard + "/" + f, root));
      const h = extend(sym, await DLHistory.decodeHistory(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), TAIL);
      if (h.length < 120) continue; seen++;
      const B = h.map((x) => ({ time: x.d, open: x.o, high: x.h, low: x.l, close: x.c, volume: x.v }));
      const last = B.at(-1); newest = Math.max(newest, last.time);
      const tov = B.slice(-20).reduce((s, x) => s + x.close * x.volume, 0) / 20;
      if (tov < 2e6) continue;                                   // skip very thinly traded stocks
      const r = DLDetect.analyse(B); if (!r || (!r.list.length && !r.candles.length)) continue;
      const v20 = B.slice(-21, -1).reduce((s, x) => s + x.volume, 0) / 20;
      rows.push({ s: sym, n: names[sym] || sym, px: r2(last.close), t: last.time, vr: v20 ? r2(last.volume / v20) : null, tr: r.trend, tv: Math.round(tov),
        l: r.list.map((x) => ({ n: x.name, d: x.dir, c: !!x.confirmed, tr: r2(x.trigger), tg: r2(x.target), st: r2(x.stop) })), c: r.candles });
    } catch {}
  }
}
const stale = Date.now() / 1000 - newest > 10 * 86400;
await writeFile(new URL("../public/patterns-daily.json", import.meta.url), JSON.stringify({ asof: newest, scanned: seen, stale, rows }));
console.log(`scanned ${seen} stocks, ${rows.length} with live patterns, latest bar ${new Date(newest * 1000).toISOString().slice(0, 10)}${stale ? " (STALE)" : ""}`);
