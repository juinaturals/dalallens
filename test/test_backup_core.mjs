// Offline checks: holdings backup saves only DalalLens data, checks files before restoring, and round-trips exactly.
import { readFileSync } from "node:fs";
import vm from "node:vm";
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const ctx = { module: { exports: {} } }; ctx.globalThis = ctx; ctx.window = undefined; vm.createContext(ctx);
vm.runInContext(readFileSync(new URL("../public/backup-core.js", import.meta.url), "utf8"), ctx);
const B = ctx.module.exports;

function store(obj) {
  const m = new Map(Object.entries(obj));
  return { get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), _m: m };
}
const src = store({ dl_holds: JSON.stringify([{ s: "TCS", q: 10, a: 3300 }]), dl_watch: JSON.stringify(["INFY"]), other_app: "x", theme: "dark" });
const text = B.makeBackup(src, Date.UTC(2026, 11, 20));
const j = JSON.parse(text);
ok(j.app === "DalalLens" && j.version === 1 && j.count === 2, "backup has the app name, version and count");
ok(!("other_app" in j.keys) && !("theme" in j.keys), "only DalalLens (dl_) keys are saved");

const r = B.parseBackup(text);
ok(r.ok && r.keys.length === 2, "a valid backup is accepted");
ok(!B.parseBackup("").ok && /empty/.test(B.parseBackup("").error), "an empty file is rejected");
ok(!B.parseBackup("not json").ok, "a file that is not JSON is rejected");
ok(!B.parseBackup(JSON.stringify({ app: "Other", version: 1, keys: { dl_x: "1" } })).ok, "a file from another app is rejected");
ok(!B.parseBackup(JSON.stringify({ app: "DalalLens", version: 9, keys: { dl_x: "1" } })).ok, "a backup from another version is rejected");
ok(!B.parseBackup(JSON.stringify({ app: "DalalLens", version: 1, keys: { password: "1" } })).ok, "keys that are not DalalLens data are rejected");
ok(!B.parseBackup(JSON.stringify({ app: "DalalLens", version: 1, keys: { dl_x: "{bad" } })).ok, "values that are not valid JSON are rejected");
ok(!B.parseBackup(JSON.stringify({ app: "DalalLens", version: 1, keys: {} })).ok, "a backup with no data is rejected");

const dst = store({ dl_holds: "old", theme: "light" });
const res = B.restore(dst, text);
ok(res.ok && dst.getItem("dl_holds") === JSON.stringify([{ s: "TCS", q: 10, a: 3300 }]), "restore writes the saved holdings back exactly");
ok(dst.getItem("dl_watch") === JSON.stringify(["INFY"]), "restore adds keys that were missing");
ok(dst.getItem("theme") === "light", "data outside DalalLens is left alone");
ok(!B.restore(dst, "{}").ok && dst.getItem("dl_holds") === JSON.stringify([{ s: "TCS", q: 10, a: 3300 }]), "a bad file writes nothing");

console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
