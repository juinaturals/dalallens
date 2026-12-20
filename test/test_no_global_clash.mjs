// Guards against two scripts silently exporting the same window name (the later one wins and breaks the earlier one's callers).
// This is what broke the Finder tab: index.html, planner.js and buildplan.js all set window.DLPlan.
// A repeat is allowed only when it is on the reviewed list below, or when the later script merges into the earlier export.
import { readFileSync } from "fs";
const root = new URL("../public/", import.meta.url);
const html = readFileSync(new URL("index.html", root), "utf8");
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };

// Scripts in load order (inline or src).
const scripts = [];
for (const m of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
  const src = /src="([^"]+)"/.exec(m[1]);
  let body = m[2], name = (/data-file="([^"]+)"/.exec(m[1]) || [])[1] || "inline";
  if (src) { if (/^https?:/.test(src[1])) continue; try { body = readFileSync(new URL(src[1], root), "utf8"); name = src[1]; } catch (e) { continue; } }
  scripts.push({ name, body });
}
ok(scripts.length > 40, "found the portal's scripts (" + scripts.length + ")");

// Repeats that were reviewed and are deliberate (wrappers that restore the original, or fallbacks that a later script replaces on purpose).
const REVIEWED = new Set(["alert", "dlPx", "dlTrades", "dlTax", "mx2Extra"]);
const merges = (body, name) => new RegExp("(window|globalThis|g)\\." + name + "\\s*=\\s*(Object\\.assign\\(|(window|globalThis|g)\\." + name + "\\s*\\|\\|)").test(body);

const seen = new Map();
for (const s of scripts) {
  for (const m of s.body.matchAll(/(?:window|globalThis|\bg)\.([A-Za-z_]\w*)\s*=(?!=)/g)) {
    const k = m[1], list = seen.get(k) || [];
    if (!list.some((x) => x.name === s.name)) list.push({ name: s.name, merged: merges(s.body, k) });
    seen.set(k, list);
  }
}
const clashes = [...seen].filter(([k, v]) => v.length > 1 && !REVIEWED.has(k) && !v.slice(1).every((x) => x.merged));
for (const [k, v] of clashes) ok(false, "window." + k + " is assigned by " + v.map((x) => x.name).join(", ") + " without merging");
ok(clashes.length === 0, "no unreviewed window export is overwritten by a later script");

// The three owners of DLPlan-style names must stay separate and the Finder's calls must use its own export.
ok(/window\.DLHoldPlan\s*=\s*\{plan,load,lots\}/.test(html), "holding-plan export is named DLHoldPlan");
ok(!/DLPlan\.(load|lots|plan)\(/.test(html), "no caller still reads load/lots/plan from DLPlan");
console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
