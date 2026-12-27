// Turns official CSV downloads into the files the research scripts read.
// Usage: node scripts/import_official.mjs actions|tri|results file.csv [more.csv]
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export function csv(text) {
  const rows = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim()).map((l) => [...l.matchAll(/("(?:[^"]|"")*"|[^,]*)(,|$)/g)].map((m) => m[1].replace(/^"|"$/g, "").replace(/""/g, '"').trim()));
  const head = rows.shift().map((h) => h.toUpperCase());
  return { rows, col: (re) => { const i = head.findIndex((h) => re.test(h)); if (i < 0) throw new Error(`Column ${re} not found. Columns: ${head.join(", ")}`); return i; } };
}
const MONTHS = "JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split(" ");
export function isoDate(v) {
  const m = String(v).toUpperCase().match(/^(\d{1,2})[- ]([A-Z]{3})[A-Z]*[- ](\d{4})/);
  if (m && MONTHS.includes(m[2])) return `${m[3]}-${String(MONTHS.indexOf(m[2]) + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null;
}
// Old shares are divided by this: bonus 1:1 gives 2, a face value split from 10 to 2 gives 5.
export function ratioOf(purpose) {
  let r = 1;
  const bonus = purpose.match(/bonus[^0-9]*(\d+)\s*:\s*(\d+)/i);
  if (bonus) r *= (+bonus[1] + +bonus[2]) / +bonus[2];
  const split = /split|sub-?division|consolidation/i.test(purpose) && purpose.match(/from\s*r[se]\.?\s*([\d.]+).*?to\s*r[se]\.?\s*([\d.]+)/i);
  if (split) r *= +split[1] / +split[2];
  return Number.isFinite(r) && r > 0 ? r : 1;
}
export const parse = {
  actions(text) {
    const { rows, col } = csv(text), s = col(/SYMBOL/), p = col(/PURPOSE/), d = col(/EX.?DATE/);
    return rows.map((r) => ({ sym: r[s], date: isoDate(r[d]), ratio: ratioOf(r[p] || "") })).filter((a) => a.date && a.ratio !== 1);
  },
  tri(text) {
    const { rows, col } = csv(text), d = col(/^DATE/), v = col(/TOTAL RETURN/);
    return rows.map((r) => [isoDate(r[d]), +String(r[v]).replace(/,/g, "")]).filter(([a, b]) => a && b > 0);
  },
  results(text) {
    const { rows, col } = csv(text), s = col(/SYMBOL/), p = col(/PERIOD END|TO DATE|QUARTER END/), d = col(/BROADCAST|DISSEMINAT|FILING DATE/);
    return rows.map((r) => ({ sym: r[s], period: isoDate(r[p]), published: isoDate(r[d]) })).filter((a) => a.sym && a.period && a.published);
  },
};
const OUT = { actions: ["history_corporate_actions.json", (a) => `${a.sym}|${a.date}`], tri: ["history_nifty_tri.json", (a) => a[0]], results: ["history_results.json", (a) => `${a.sym}|${a.period}`] };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [kind, ...files] = process.argv.slice(2);
  if (!OUT[kind] || !files.length) { console.log("Usage: node scripts/import_official.mjs actions|tri|results file.csv [more.csv]"); process.exit(1); }
  const [name, key] = OUT[kind], all = new Map();
  for (const f of files) for (const a of parse[kind](readFileSync(f, "utf8"))) all.set(key(a), a);
  writeFileSync(new URL(`../${name}`, import.meta.url), JSON.stringify([...all.values()]));
  console.log(all.size, "rows written to", name);
}
