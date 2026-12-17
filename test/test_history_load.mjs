// Offline checks for public/history-load.js: file names, folder mapping, joining packed history to the live feed,
// and loading a real packed file through the browser decoder.
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");

let fails = 0;
const check = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };

const sb = { console, Math, Date, Promise, Map, Array, Number, String, Object, Error, Uint8Array, module: { exports: {} }, window: {} };
sb.window = sb;
sb.Blob = Blob; sb.Response = Response; sb.DecompressionStream = DecompressionStream;
vm.createContext(sb);
vm.runInContext(readFileSync(join(root, "public/history-codec.js"), "utf8"), sb);
vm.runInContext(readFileSync(join(root, "public/history-load.js"), "utf8"), sb);
const H = sb.window.DLHist;

check(H.safeName("GMRP&UI") === "GMRP_26UI", "GMRP&UI becomes GMRP_26UI (same as the fetch script)");
check(H.safeName("^NSEI") === "IDX_NSEI", "^NSEI becomes IDX_NSEI");
check(H.urlFor("AAATECH") === "/ph/A/AAATECH.bin", "AAATECH maps to /ph/A/AAATECH.bin");
check(H.urlFor("3IINFOLTD") === "/ph/0-9/3IINFOLTD.bin", "digit names go in the 0-9 folder");
check(H.urlFor("^NSEI") === "/ph/I/IDX_NSEI.bin", "index names go in the folder of their first letter");

// merge: packed bars before the live start, then live bars
const day = (d) => Date.UTC(2026, 0, d) / 1000 - 19800 + 13500; // 09:15 IST on that day
const long = { t: [day(1), day(2), day(3), day(4)], o: [1, 2, 3, 4], h: [1, 2, 3, 4], l: [1, 2, 3, 4], c: [1, 2, 3, 4], v: [10, 20, 30, 40] };
const live = { t: [day(3), day(4), day(5)], o: [30, 40, 50], h: [30, 40, 50], l: [30, 40, 50], c: [33, 44, 55], v: [300, 400, 500] };
const m = H.merge(long, live);
check(m.t.length === 5, `merged length ${m.t.length} = 2 packed days + 3 live days`);
check(m.c.join(",") === "1,2,33,44,55", `packed days kept, live days used from day 3 (${m.c.join(",")})`);
check(m.t.every((t, i) => i === 0 || t > m.t[i - 1]), "merged days are in ascending order");
check(H.merge(null, live) === live && H.merge(long, null) === long, "a missing side falls back to the other");

// get(): live until the packed file loads, then joined. Use a real packed file through a fake fetch.
const file = readFileSync(join(root, "packed/prices/A/AAATECH.bin"));
sb.fetch = async (u) => (u === "/ph/A/AAATECH.bin"
  ? { ok: true, arrayBuffer: async () => file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) }
  : { ok: false });
const liveS = { t: [day(1)], o: [5], h: [5], l: [5], c: [5], v: [5] };
let ready = 0;
const first = H.get("AAATECH", liveS, () => { ready += 1; });
check(first === liveS, "before the packed file loads, the live series is returned");
await new Promise((r) => setTimeout(r, 300));
check(ready === 1, "the callback runs once the packed file is ready");
const joined = H.get("AAATECH", liveS, () => { ready += 1; });
check(joined.t.length > 1000 && joined.t[joined.t.length - 1] === liveS.t[0] && joined.t[0] < liveS.t[0], `after loading, packed history runs up to the live start (${joined.t.length} days, from ${new Date(joined.t[0] * 1000).toISOString().slice(0, 10)})`);
check(ready === 1, "no second callback for a stock already loaded");

// a missing file falls back to live without errors
sb.fetch = async () => ({ ok: false });
const missing = H.get("NOSUCHSTOCK", liveS, () => {});
check(missing === liveS, "a missing packed file returns the live series");
await new Promise((r) => setTimeout(r, 50));
check(H.get("NOSUCHSTOCK", liveS) === liveS, "after a failed load it still uses live data");

console.log(fails ? `\n${fails} FAILED` : "\nAll history loader checks passed.");
process.exit(fails ? 1 : 0);
