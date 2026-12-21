// Works out which signal types are demoted (public/demote-core.js) from the saved evidence files and writes public/demotions.json.
// No network. Run after any evidence workflow: node scripts/demotions.mjs
// Also keeps a short log of changes (newly demoted, promoted again) so the portal can say what moved and when.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const read = (p) => { const u = new URL(p, root); return existsSync(u) ? JSON.parse(readFileSync(u, "utf8")) : null; };
const mod = { exports: {} };
vm.runInNewContext(readFileSync(new URL("public/demote-core.js", root), "utf8"), { module: mod, console });
const core = mod.exports;

const rev = read("public/reversal-evidence.json"), pat = read("public/pattern-evidence.json"), oos = read("public/gate-oos.json");
const factor = read("public/factor-lab.json");
const prev = read("public/demotions.json");
const at = new Date().toISOString();
const res = core.evaluate(rev, pat, oos, { at, factor });
delete res.byId;
const changes = core.diff(prev, res).map((c) => ({ ...c, at }));
res.log = [...changes, ...((prev && prev.log) || [])].slice(0, 40);
res.changed = changes;
writeFileSync(new URL("public/demotions.json", root), JSON.stringify(res));
const c = res.counts;
console.log("signal rules:", Object.entries(c).map(([k, v]) => k + " " + v).join(", ") || "none");
for (const r of res.rules.filter((x) => x.status === "demoted")) console.log("  demoted:", r.label, "|", r.reason);
for (const x of changes) console.log("  change:", x.change, x.label);
