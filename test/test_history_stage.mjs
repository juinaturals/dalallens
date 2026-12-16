// Stage 1 tests: batch planning, adjusted bars, no-data and rate-limit handling, and resuming. Offline, with fake responses.
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { existsSync } from "node:fs";
import { planBatch, barsFromChart, fetchOne, run, fileFor, DEFAULTS } from "../scripts/fetch_history.mjs";
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };

// fake Yahoo response
const chart = (n, opts = {}) => {
  const t = Array.from({ length: n }, (_, i) => 1600000000 + i * 86400);
  const close = Array.from({ length: n }, () => 100);
  const adj = opts.adj ?? close;
  return { chart: { result: [{ timestamp: t, indicators: { quote: [{ open: close, high: close, low: close, close, volume: Array(n).fill(1000) }], adjclose: [{ adjclose: adj }] } }] } };
};
const resp = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body });

// 1. Batch planning: the next n stocks not done, in list order.
ok(JSON.stringify(planBatch(["A", "B", "C", "D"], new Set(["A", "C"]), 1)) === '["B"]', "planBatch skips done stocks and takes the next n");
ok(planBatch(["A"], new Set(["A"]), 5).length === 0, "nothing left to plan when all are done");

// 2. Adjusted bars: a 2-for-1 split (adjusted close half the raw close) is scaled, so there is no crash.
const split = barsFromChart({ timestamp: [1, 2], indicators: { quote: [{ open: [200, 100], high: [200, 100], low: [200, 100], close: [200, 100], volume: [5, 5] }], adjclose: [{ adjclose: [100, 100] }] } });
ok(split.c[0] === 100 && split.c[1] === 100 && split.o[0] === 100, "adjusted close and open are scaled together: the split does not look like a crash");
ok(barsFromChart({ timestamp: [1, 2], indicators: { quote: [{ open: [null, 1], high: [1, 1], low: [1, 1], close: [null, 1], volume: [1, 1] }] } }).t.length === 1, "bad bars are dropped");

// 3. One stock: ok, no data, too few bars, rate limited, error.
const noFetchOk = async () => resp(200, chart(400));
ok((await fetchOne("GOOD", noFetchOk)).status === "ok", "a stock with enough bars is ok");
ok((await fetchOne("NONE", async () => resp(404, {}))).status === "nodata", "HTTP 404 is no data (not retried)");
ok((await fetchOne("SHORT", async () => resp(200, chart(50)))).status === "nodata", "too few bars is no data");
ok((await fetchOne("BUSY", async () => resp(429, {}))).status === "ratelimit", "HTTP 429 is a rate limit");
ok((await fetchOne("DOWN", async () => { throw new Error("network down"); })).status === "error", "a network error is an error, left queued");

// 4. A run: saves good stocks, records no data, keeps errors queued, and resumes next time.
const dir = await mkdtemp(join(tmpdir(), "hist-"));
const symbols = ["^NSEI", "GOOD", "NONE", "DOWN", "LATER"];
const script = { "^NSEI": async () => resp(200, chart(400)), GOOD: async () => resp(200, chart(400)), NONE: async () => resp(404, {}), DOWN: async () => { throw new Error("x"); }, LATER: async () => resp(200, chart(400)) };
const fakeFetch = (url) => {
  const key = decodeURIComponent(url.split("/chart/")[1].split("?")[0]).replace(".NS", "");
  return (script[key] || script[key.replace(".NS", "")])(url);
};
const sum1 = await run({ symbols, batch: 4, fetchFn: fakeFetch, dir, sleep: async () => {}, pauseMs: 0, log: () => {} });
ok(sum1.saved === 2 && sum1.nodata === 1 && sum1.errors === 1, "run 1: two saved, one no data, one error");
ok(existsSync(fileFor("GOOD", dir)) && existsSync(fileFor("^NSEI", dir)), "saved stocks and the Nifty are written as .json.gz");
const saved = JSON.parse(gunzipSync(await readFile(fileFor("GOOD", dir))).toString());
ok(saved.sym === "GOOD" && saved.bars.t.length === 400, "the saved file holds the bars");
const sum2 = await run({ symbols, batch: 4, fetchFn: fakeFetch, dir, sleep: async () => {}, pauseMs: 0, log: () => {} });
ok(sum2.attempted === 2 && sum2.remaining === 1, "run 2 resumes: only the error and the stock after it are tried, one is still left");
const prog = JSON.parse(await readFile(join(dir, "progress.json"), "utf8"));
ok(prog.nodata.NONE && prog.done.includes("GOOD") && !prog.done.includes("DOWN"), "progress records no-data reasons and keeps errors out of done");

// 5. Rate limits: a run stops after repeated rate limits, and the rest stays queued.
const dir2 = await mkdtemp(join(tmpdir(), "hist2-"));
const sum3 = await run({ symbols: ["R1", "R2", "R3", "R4"], batch: 4, fetchFn: async () => resp(429, {}), dir: dir2, sleep: async () => {}, pauseMs: 0, maxRateLimits: 2, log: () => {} });
ok(sum3.stoppedBy === "rate limits" && sum3.saved === 0 && sum3.remaining === 4, "repeated rate limits stop the run and leave the stocks queued");
ok(DEFAULTS.batch === 150 && DEFAULTS.minBars === 300, "defaults match the plan");

// 6. Folders by first letter, and the old flat files are still found until they are moved.
{
  const { fileFor: ff, existingFileFor: eff, legacyFileFor: lff } = await import("../scripts/fetch_history.mjs");
  ok(ff("ITC", "history") === "history/I/ITC.json.gz", "ITC is written to folder I");
  ok(ff("3MINDIA", "history") === "history/0-9/3MINDIA.json.gz", "digits are written to folder 0-9");
  ok(ff("^NSEI", "history") === "history/I/IDX_NSEI.json.gz", "the Nifty index is written to folder I under its safe name");
  const flatDir = await mkdtemp(join(tmpdir(), "flat-"));
  await writeFile(lff("OLDONE", flatDir), gzipSync("{}"));
  ok(eff("OLDONE", flatDir) === lff("OLDONE", flatDir), "an older flat file is still found");
  ok(eff("NOTTHERE", flatDir) === null, "a missing stock gives null");
}

// 7. A file in the wrong folder is still found (this is what broke the portfolio backtest: the Nifty was in 0-9, not I).
{
  const { existingFileFor: eff, findMisplaced: fm } = await import("../scripts/fetch_history.mjs");
  const d = await mkdtemp(join(tmpdir(), "misplaced-"));
  const { mkdir } = await import("node:fs/promises");
  await mkdir(join(d, "0-9"), { recursive: true });
  await mkdir(join(d, "bhav", "I"), { recursive: true });
  await writeFile(join(d, "bhav", "I", "IDX_NSEI.json.gz"), gzipSync("{}"));        // another dataset must not be picked up
  ok(eff("^NSEI", d) === null && fm("^NSEI", d) === null, "the bhav folder is never searched as a price folder");
  await writeFile(join(d, "0-9", "IDX_NSEI.json.gz"), gzipSync("{}"));
  ok(eff("^NSEI", d) === `${d}/0-9/IDX_NSEI.json.gz`, "the Nifty saved in the wrong folder (0-9) is still found");
  await mkdir(join(d, "I"), { recursive: true });
  await writeFile(join(d, "I", "IDX_NSEI.json.gz"), gzipSync("{}"));
  ok(eff("^NSEI", d) === `${d}/I/IDX_NSEI.json.gz`, "the correct folder wins over a stray copy");
}

console.log(fails ? `${fails} FAILED` : "All history stage checks passed.");
process.exit(fails ? 1 : 0);
