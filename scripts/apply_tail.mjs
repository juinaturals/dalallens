// The stored 10-year history ends where it was first downloaded. history/daily/ holds NSE's end-of-day file for every
// session since (bhav-daily.yml). This joins the two, using scripts/lib/tail.mjs, for the readers that did not already:
//   extendPacked(dir)   rewrites .bin files in a build folder (the site's /ph/ files)
//   extendHistory(dir)  rewrites the unpacked raw files the analytics and backtest jobs read
// packed/ in the repository is never changed.
import { readFileSync, writeFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { gzipSync, gunzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";
import vm from "node:vm";
import { loadDays, makeTail, extend, extendIndex, unsafe } from "./lib/tail.mjs";

const ROOT = new URL("../", import.meta.url);
const box = { module: { exports: {} }, Blob, Response, DecompressionStream, Uint8Array };
vm.runInNewContext(readFileSync(new URL("public/history-codec.js", ROOT), "utf8"), box);
export const decode = (buf) => box.module.exports.decodeHistory(new Uint8Array(buf));

// Same DLH1 layout as scripts/pack_history.py.
export function encode(bars) {
  const out = [];
  const put = (n) => { do { const b = n % 128; n = Math.floor(n / 128); out.push(n ? b + 128 : b); } while (n); };
  const zz = (n) => (n >= 0 ? 2 * n : -2 * n - 1);
  let day = 0, tod = 0, c = 0;
  put(bars.length);
  for (const b of bars) {
    const d = Math.floor(b.d / 86400), t = b.d - d * 86400, cp = Math.round(b.c * 10000);
    put(zz(d - day)); put(zz(t - tod)); put(zz(cp - c));
    for (const k of ["o", "h", "l"]) put(zz(Math.round(b[k] * 10000) - cp));
    put(Math.max(0, Math.round(b.v)));
    day = d; tod = t; c = cp;
  }
  return Buffer.concat([Buffer.from("DLH1"), gzipSync(Buffer.from(out))]);
}

const join = (sym, bars, tail) => (sym === "^NSEI" ? extendIndex(bars, tail) : extend(sym, bars, tail));
const tailOf = (dailyDir) => makeTail(loadDays(dailyDir));
const filesIn = (dir, ext) => readdirSync(dir)
  .filter((s) => statSync(new URL(s, dir)).isDirectory() && s !== "bhav" && s !== "daily")
  .flatMap((s) => readdirSync(new URL(s + "/", dir)).filter((f) => f.endsWith(ext)).map((f) => [new URL(s + "/" + f, dir), f.slice(0, -ext.length)]));

export async function extendPacked(dir, dailyDir = new URL("history/daily/", ROOT)) {
  const tail = tailOf(dailyDir);
  let n = 0;
  if (!tail.days.length) return { changed: 0, last: "" };
  for (const [file, name] of filesIn(dir, ".bin")) {
    const bars = await decode(readFileSync(file)), next = join(unsafe(name), bars, tail);
    if (next !== bars) { writeFileSync(file, encode(next)); n++; }
  }
  return { changed: n, last: tail.lastDate };
}

export function extendHistory(dir, dailyDir = new URL("history/daily/", ROOT)) {
  const tail = tailOf(dailyDir);
  let n = 0;
  if (!tail.days.length) return { changed: 0, last: "" };
  for (const [file, name] of filesIn(dir, ".json.gz")) {
    const j = JSON.parse(gunzipSync(readFileSync(file)));
    const bars = j.bars.t.map((d, i) => ({ d, o: j.bars.o[i], h: j.bars.h[i], l: j.bars.l[i], c: j.bars.c[i], v: j.bars.v[i] }));
    const next = join(j.sym || unsafe(name), bars, tail);
    if (next === bars) continue;
    const col = (k) => next.map((b) => (k === "t" ? b.d : Math.round(b[k] * 10000) / 10000));
    writeFileSync(file, gzipSync(JSON.stringify({ sym: j.sym, bars: { t: col("t"), o: col("o"), h: col("h"), l: col("l"), c: col("c"), v: col("v") } })));
    n++;
  }
  return { changed: n, last: tail.lastDate };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href && process.argv.includes("--history")) {
  const r = extendHistory(new URL("history/", ROOT));
  console.log(`daily prices joined to ${r.changed} stocks${r.last ? ", up to " + r.last : " (no daily files yet)"}`);
}
