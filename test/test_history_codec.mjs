// Checks that public/history-codec.js reads files written by scripts/pack_history.py, and matches the original JSON.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
// The module is a classic script; load it into a sandbox to get the API.
import vm from "node:vm";
const sb = { module: { exports: {} }, console, Blob, Response, DecompressionStream, Uint8Array, Error, Array, Math, Number };
vm.createContext(sb);
vm.runInContext(readFileSync(join(root, "public/history-codec.js"), "utf8"), sb);
const dec = sb.module.exports.decodeHistory;

let fails = 0;
const check = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
check(typeof dec === "function", "decodeHistory is exported");

const files = [];
for (const sub of ["prices", "bhav"]) {
  const base = join(root, "packed", sub);
  let letters = [];
  try { letters = readdirSync(base); } catch { continue; }
  for (const L of letters.slice(0, 3)) for (const f of readdirSync(join(base, L)).slice(0, 4)) files.push([sub, L, f]);
}
check(files.length > 0, `found ${files.length} packed files to check`);

let mism = 0, skipped = 0;
for (const [sub, L, f] of files) {
  const sym = f.slice(0, -4);
  const bin = readFileSync(join(root, "packed", sub, L, f));
  const bars = await dec(new Uint8Array(bin));
  const src = join(root, "history", sub === "bhav" ? `bhav/${L}` : L, `${sym}.json.gz`);
  if (!existsSync(src)) { skipped++; continue; } // raw files are not in the repo; CI restores them only when needed
  const json = JSON.parse(gunzipSync(readFileSync(src)).toString("utf8"));
  const rows = json.bars;
  // exact timestamps for price files, midnight UTC for bhav dates; prices must match to 1e-9
  const orig = Array.isArray(rows)
    ? rows.map((r) => ({ d: Date.parse(r[0] + "T00:00:00Z") / 1000, o: r[1], h: r[2], l: r[3], c: r[4], v: r[5] }))
    : rows.t.map((t, i) => ({ d: t, o: rows.o[i], h: rows.h[i], l: rows.l[i], c: rows.c[i], v: rows.v[i] }));
  const px = (a, b) => Math.abs(a - b) < 1e-9;
  const ok = bars.length === orig.length && bars.every((b, i) => b.d === orig[i].d && px(b.o, orig[i].o) && px(b.h, orig[i].h) && px(b.l, orig[i].l) && px(b.c, orig[i].c) && b.v === Math.round(orig[i].v || 0));
  if (!ok) { mism++; console.log("mismatch", sub, L, f); }
}
check(mism === 0, `decoded files match their originals (${files.length - mism - skipped} compared, ${skipped} skipped because raw files are absent)`);
let bad = false;
try { await dec(new Uint8Array([1, 2, 3, 4, 5])); } catch (e) { bad = /not a DLH1/.test(e.message); }
check(bad, "a file with the wrong header is rejected");
console.log(fails ? `\n${fails} FAILED` : "\nAll history codec checks passed.");
process.exit(fails ? 1 : 0);
