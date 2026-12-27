import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, copyFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { encode, decode, extendPacked } from "../scripts/apply_tail.mjs";
import { dayToDate, dateToDay } from "../scripts/lib/tail.mjs";

const tmp = mkdtempSync(tmpdir() + "/tail-"), dir = (p) => (mkdirSync(tmp + p, { recursive: true }), pathToFileURL(tmp + p));
const real = readFileSync(new URL("../packed/prices/T/TCS.bin", import.meta.url)), bars = await decode(real);
const again = await decode(encode(bars));
assert.deepEqual(JSON.stringify(again), JSON.stringify(bars));
console.log("PASS a file written here reads back exactly");

const ph = dir("/ph/"), daily = dir("/daily/"); mkdirSync(tmp + "/ph/T"); writeFileSync(tmp + "/ph/T/TCS.bin", real);
const last = bars.at(-1), day = dayToDate(Math.floor(last.d / 86400) + 1);
writeFileSync(tmp + `/daily/${day}.json.gz`, gzipSync(JSON.stringify({ date: day, rows: [["TCS", "EQ", last.c, last.c, last.c, last.c, last.c + 1, 5, null, null]], idx: null })));
assert.equal((await extendPacked(ph, daily)).changed, 1);
const out = await decode(readFileSync(tmp + "/ph/T/TCS.bin"));
assert.equal(out.length, bars.length + 1);
assert.equal(dayToDate(Math.floor(out.at(-1).d / 86400)), day);
console.log("PASS the next session is added to the site's history file");

// The repository must keep the daily files.
const repo = tmp + "/repo"; mkdirSync(repo + "/history/daily", { recursive: true });
copyFileSync(new URL("../.gitignore", import.meta.url), repo + "/.gitignore");
writeFileSync(repo + "/history/daily/2026-12-16.json.gz", "x");
execFileSync("git", ["init", "-q"], { cwd: repo });
execFileSync("git", ["add", "history"], { cwd: repo });
assert.match(execFileSync("git", ["diff", "--cached", "--name-only"], { cwd: repo }).toString(), /history\/daily\/2026-12-16/);
console.log("PASS git keeps the daily price files");
