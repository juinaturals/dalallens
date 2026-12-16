// Stage 1: 10 years of daily prices for every listed NSE stock, fetched in resumable batches.
// Each run takes the next BATCH stocks not yet done, saves each one as soon as it arrives, and stops at the time budget.
// Files:
//   history/<name>.json.gz   { sym, bars: { t, o, h, l, c, v } }. c is the ADJUSTED close (the same series the app uses),
//                            and o, h, l are scaled by the same factor, so splits and bonus issues do not look like crashes.
//   history/progress.json    done list, no-data reasons, last run summary. Stocks that fail with an error stay queued.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync, readdirSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";

export const DIR = "history";
export const DEFAULTS = { batch: 150, timeBudgetMin: 240, pauseMs: 1500, maxRateLimits: 3, minBars: 300 };

// Stocks not yet done, in list order, up to n.
export function planBatch(symbols, done, n) {
  return symbols.filter((s) => !done.has(s)).slice(0, n);
}

// Yahoo symbol: NSE stocks take the .NS suffix. Indices such as ^NSEI are used as they are.
export const yahooOf = (sym) => (sym.startsWith("^") ? sym : sym + ".NS");

// File name for a symbol, safe on every file system (^ and & and other characters are escaped).
export function safeName(sym) {
  return sym.replace(/\^/g, "IDX_").replace(/[^A-Za-z0-9_-]/g, (c) => "_" + c.charCodeAt(0).toString(16));
}

// Folder for a file: its first letter, "0-9" for digits, "_" for anything else. Same rule as the company files (dq).
// Keeps every folder under GitHub's 1,000-entry listing limit.
export function shardOf(name) {
  const c = name[0].toUpperCase();
  return /[A-Z]/.test(c) ? c : /[0-9]/.test(c) ? "0-9" : "_";
}

// Where a symbol's file is written: history/<shard>/<name>.json.gz
export function fileFor(sym, dir = DIR) {
  const name = safeName(sym);
  return `${dir}/${shardOf(name)}/${name}.json.gz`;
}

// Where older flat files were written: history/<name>.json.gz (read only, until shard_history.py moves them)
export function legacyFileFor(sym, dir = DIR) {
  return `${dir}/${safeName(sym)}.json.gz`;
}

// The file that exists for a symbol, or null. Looks in the right folder first, then the older flat location, and
// finally in every other letter folder, so a file that was put in the wrong folder (for example the Nifty index,
// once saved under 0-9 instead of I) is still found instead of silently going missing.
export function existingFileFor(sym, dir = DIR) {
  const a = fileFor(sym, dir);
  if (existsSync(a)) return a;
  const b = legacyFileFor(sym, dir);
  if (existsSync(b)) return b;
  return findMisplaced(sym, dir);
}

// Any other folder directly inside `dir` that holds this symbol's file. Returns its path, or null.
export function findMisplaced(sym, dir = DIR) {
  const file = `${safeName(sym)}.json.gz`;
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return null; }
  for (const e of entries.sort((x, y) => (x.name < y.name ? -1 : 1))) {
    if (!e.isDirectory() || e.name === "bhav") continue;
    const f = `${dir}/${e.name}/${file}`;
    if (existsSync(f)) return f;
  }
  return null;
}

// Yahoo chart response -> bars, with the adjusted close and the open, high and low scaled by the same factor.
export function barsFromChart(x) {
  const q = x.indicators.quote[0];
  const adj = x.indicators.adjclose?.[0]?.adjclose || q.close;
  const out = { t: [], o: [], h: [], l: [], c: [], v: [] };
  x.timestamp.forEach((ts, i) => {
    const raw = q.close[i], a = adj[i] ?? raw;
    if (!(raw > 0) || !(a > 0)) return;
    const f = a / raw;
    out.t.push(ts);
    out.o.push(+((q.open[i] ?? raw) * f).toFixed(4));
    out.h.push(+((q.high[i] ?? raw) * f).toFixed(4));
    out.l.push(+((q.low[i] ?? raw) * f).toFixed(4));
    out.c.push(+a.toFixed(4));
    out.v.push(q.volume[i] || 0);
  });
  return out;
}

// One stock. Returns { status: "ok" | "nodata" | "ratelimit" | "error", bars?, why? }.
export async function fetchOne(sym, fetchFn = fetch, minBars = DEFAULTS.minBars) {
  const url = `https://query${1 + (sym.length % 2)}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooOf(sym))}?range=10y&interval=1d&events=div,splits`;
  let res;
  try {
    res = await fetchFn(url, { headers: { "user-agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(25000) });
  } catch (e) {
    return { status: "error", why: String(e.message || e).slice(0, 80) };
  }
  if (res.status === 429) return { status: "ratelimit", why: "HTTP 429" };
  if (!res.ok) return { status: "nodata", why: `HTTP ${res.status}` };
  let x;
  try { x = (await res.json()).chart?.result?.[0]; } catch { return { status: "error", why: "bad response" }; }
  if (!x || !x.timestamp) return { status: "nodata", why: "no data" };
  const bars = barsFromChart(x);
  if (bars.t.length < minBars) return { status: "nodata", why: `only ${bars.t.length} bars` };
  return { status: "ok", bars };
}

export async function loadProgress(dir = DIR) {
  const f = `${dir}/progress.json`;
  if (!existsSync(f)) return { done: [], nodata: {}, runs: [] };
  return JSON.parse(await readFile(f, "utf8"));
}

async function saveProgress(dir, prog, done) {
  prog.done = [...done];
  prog.updated = new Date().toISOString();
  await writeFile(`${dir}/progress.json`, JSON.stringify(prog, null, 1));
}

// One resumable run. Returns a summary. `fetchFn`, `sleep` and `log` can be replaced in tests.
export async function run({ symbols, batch = DEFAULTS.batch, timeBudgetMin = DEFAULTS.timeBudgetMin,
  pauseMs = DEFAULTS.pauseMs, maxRateLimits = DEFAULTS.maxRateLimits, minBars = DEFAULTS.minBars,
  fetchFn = fetch, dir = DIR, log = console.log, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  await mkdir(dir, { recursive: true });
  const prog = await loadProgress(dir);
  prog.nodata ||= {};
  const done = new Set(prog.done || []);
  const todo = planBatch(symbols, done, batch);
  const started = Date.now();
  const summary = { attempted: 0, saved: 0, nodata: 0, errors: 0, rateLimited: 0, stoppedBy: "queue empty" };
  let consecutiveRL = 0;
  for (const sym of todo) {
    if (Date.now() - started > timeBudgetMin * 60e3) { summary.stoppedBy = "time budget"; break; }
    const r = await fetchOne(sym, fetchFn, minBars);
    summary.attempted++;
    if (r.status === "ratelimit") {
      summary.rateLimited++; consecutiveRL++;
      log(`${sym}: rate limited (${consecutiveRL} in a row)`);
      if (consecutiveRL >= maxRateLimits) { summary.stoppedBy = "rate limits"; break; }
      await sleep(60000);
      continue;
    }
    consecutiveRL = 0;
    if (r.status === "ok") {
      const f = fileFor(sym, dir);
      await mkdir(f.slice(0, f.lastIndexOf("/")), { recursive: true });
      await writeFile(f, gzipSync(JSON.stringify({ sym, bars: r.bars })));
      done.add(sym); summary.saved++;
    } else if (r.status === "nodata") {
      prog.nodata[sym] = r.why; done.add(sym); summary.nodata++;
    } else {
      summary.errors++;              // left queued for the next run
    }
    if (summary.attempted % 10 === 0) await saveProgress(dir, prog, done);
    await sleep(pauseMs);
  }
  summary.remaining = symbols.filter((s) => !done.has(s)).length;
  prog.runs = [...(prog.runs || []).slice(-19), { at: new Date().toISOString(), ...summary }];
  await saveProgress(dir, prog, done);
  return summary;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const all = JSON.parse(await readFile("public/all.json", "utf8"));
  const symbols = [...new Set(["^NSEI", ...all.filter((x) => x && x[0] && !x[0].endsWith(".BO")).map((x) => x[0])])];
  const summary = await run({
    symbols,
    batch: +process.env.BATCH || DEFAULTS.batch,
    timeBudgetMin: +process.env.TIME_BUDGET_MIN || DEFAULTS.timeBudgetMin,
    fetchFn: fetch,
  });
  console.log("History batch:", JSON.stringify(summary));
  console.log(`Listed symbols: ${symbols.length}, still to fetch: ${summary.remaining}`);
}
