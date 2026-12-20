// Offline check: every data file the app depends on is covered by a check on /check.
// Rule: when new data is added, add a check for it in public/check.html (this test fails until you do).
import { readFileSync, readdirSync } from "node:fs";
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const check = readFileSync(new URL("../public/check.html", import.meta.url), "utf8");
// data files the workflows write or the app loads
const required = ["pattern-evidence.json", "gate-oos.json", "data-list.json", "data.json", "tg-format.mjs", "evidence-core.js", "reversals.json"];
for (const f of required) ok(check.includes(f), "/check covers " + f);
// any new JSON written by the scripts folder must also be named in the check page
const scripts = readdirSync(new URL("../scripts/", import.meta.url));
const written = new Set();
for (const f of scripts) {
  if (!f.endsWith(".mjs")) continue;
  const src = readFileSync(new URL("../scripts/" + f, import.meta.url), "utf8");
  for (const m of src.matchAll(/public\/([A-Za-z0-9_.-]+\.json)/g)) written.add(m[1]);
}
for (const f of written) ok(check.includes(f), "/check covers " + f + " (written by a script)");
console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
