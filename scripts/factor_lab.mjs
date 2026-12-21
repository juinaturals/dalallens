// Runs the factor lab (scripts/factor_core.mjs) on the packed price history plus the daily files in history/daily. Offline.
//   node scripts/factor_lab.mjs            all stocks, writes public/factor-lab.json
//   STOCKS=300 node scripts/factor_lab.mjs quick run on the most traded 300
// Educational only. Past results, not a forecast.
import { readdir, readFile, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import vm from "node:vm";
import { runLab, snapshotLab, SNAP_COLS } from "./factor_core.mjs";
import { loadDays, makeTail, extend, extendIndex, unsafe } from "./lib/tail.mjs";

const E = process.env, STOCKS = +E.STOCKS || 5000;
const root = new URL("../packed/prices/", import.meta.url);
const sb = { module: { exports: {} }, Blob, Response, DecompressionStream, Uint8Array, console }; sb.globalThis = sb;
vm.runInNewContext(await readFile(new URL("../public/history-codec.js", import.meta.url), "utf8"), sb);
const { decodeHistory } = sb.module.exports;
const days = loadDays(new URL("../history/daily/", import.meta.url)), TAIL = makeTail(days);
const dec = async (u) => { const b = await readFile(u); return decodeHistory(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };

const idx = extendIndex(await dec(new URL("I/IDX_NSEI.bin", root)), TAIL);
const bench = { t: idx.map((x) => x.d), c: idx.map((x) => x.c) };
const loaded = [];
for (const sh of await readdir(root)) for (const f of await readdir(new URL(sh + "/", root))) {
  if (!f.endsWith(".bin") || f.startsWith("IDX_")) continue;
  try {
    const h = extend(unsafe(f.slice(0, -4)), await dec(new URL(sh + "/" + f, root)), TAIL);
    if (h.length < 300) continue;
    const tov = h.slice(-60).reduce((s, x) => s + x.c * (x.v || 0), 0) / 60;
    loaded.push({ sym: unsafe(f.slice(0, -4)), t: h.map((x) => x.d), c: h.map((x) => x.c), v: h.map((x) => x.v || 0), tov });
  } catch { /* an unreadable file is skipped */ }
}
loaded.sort((a, b) => b.tov - a.tov);
const use = loaded.slice(0, STOCKS);
const res = runLab(use, bench, {});
const iso = (t) => new Date(t * 1000).toISOString().slice(0, 10);
res.at = new Date().toISOString();
res.dataThrough = iso(bench.t[bench.t.length - 1]);
res.stocksLoaded = use.length;
res.tailSessions = days.length;
res.delivery = { sessionsSaved: days.length, sessionsNeeded: 250, testable: days.length >= 250,
  note: days.length >= 250 ? "Enough sessions saved to test delivery % as a factor." : "Delivery % is saved every night. It can be tested as a factor once about 250 sessions (a year) are saved: " + days.length + " so far." };
res.caveats = [
  "Only stocks listed today have history here, so stocks that failed or were delisted are missing. Every result is flattered, momentum and low-volatility most of all.",
  "Equal weight, month-end trading and a flat round-trip cost on what changed are simplifications. Real trading has gaps, spreads and taxes.",
  "A factor is rated supported only if its excess return after costs is positive, its monthly t-statistic is at least 2, and it beat the universe in at least 60% of years.",
  "Walk-forward means each year's factor is chosen using only months that had ended before that year began.",
];

// Point-in-time scores from the monthly snapshots (public/valuation). Needs about a year of months before it can say anything.
{
  const dir = new URL("../public/valuation/", import.meta.url), byDate = new Map();
  let names = []; try { names = await readdir(dir); } catch { /* no snapshots yet */ }
  for (const n of names.filter((x) => /^(quality-)?\d{4}-\d{2}\.bin$/.test(x))) {
    try {
      const j = JSON.parse(gunzipSync(await readFile(new URL(n, dir))).toString("utf8")), date = String(j.asOf || "").slice(0, 10), cols = j.cols || [];
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      // the valuation and quality files of one month can carry slightly different as-of dates: they are one snapshot
      const key = date.slice(0, 7), rec = byDate.get(key) || { date, rows: {} };
      if (date > rec.date) rec.date = date;
      for (const [sym, arr] of Object.entries(j.rows || {})) { const o = rec.rows[sym] || (rec.rows[sym] = {}); cols.forEach((c, i) => { if (SNAP_COLS.some((x) => x.id === c) && typeof arr[i] === "number") o[c] = arr[i]; }); }
      byDate.set(key, rec);
    } catch { /* an unreadable snapshot is skipped */ }
  }
  const snaps = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  const px = new Map(use.map((u) => [u.sym, u]));
  const priceAt = (sym, date) => { const u = px.get(sym); if (!u) return null; const lim = Date.parse(date + "T23:59:59Z") / 1000; let lo = 0, hi = u.t.length - 1, ans = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (u.t[m] <= lim) { ans = m; lo = m + 1; } else hi = m - 1; } return ans >= 0 ? u.c[ans] : null; };
  res.scores = snapshotLab(snaps, priceAt);
  res.scores.note = res.scores.ready ? "Scores are rated on what each month's snapshot held, against the price change to the next snapshot." : "Collecting: the portal saves one snapshot of every stock's scores and valuation each month. " + res.scores.snapshots + " saved so far; about " + res.scores.needed + " months are needed before a score can be rated. Until then the business score and valuation are not validated.";
}
await writeFile(new URL("../public/factor-lab.json", import.meta.url), JSON.stringify(res));
console.log("stocks", use.length, "| months", res.universe.months, "|", res.universe.from, "to", res.universe.to);
for (const f of res.factors) console.log(f.id.padEnd(9), "top", String(f.topCagrPct).padStart(6) + "%", "universe", String(f.universeCagrPct).padStart(6) + "%", "nifty", String(f.niftyCagrPct).padStart(6) + "%", "t", String(f.tStat).padStart(5), f.status);
if (res.walkForward) console.log("walk-forward", res.walkForward.cagrPct + "%", "vs universe", res.walkForward.universeCagrPct + "%", "vs Nifty", res.walkForward.niftyCagrPct + "%", res.walkForward.picks.map((p) => p.year + ":" + (p.factor || "market")).join(" "));
