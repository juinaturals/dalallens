// AMFI daily NAV file (https://www.amfiindia.com/spages/NAVAll.txt): pure parser and search. Used by the Worker (/api/mfnav) and tests.
// Lines: "Scheme Code;ISIN Div Payout/ISIN Growth;ISIN Div Reinvestment;Scheme Name;Net Asset Value;Date". Category lines and blank lines sit between rows.
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
export function parseAmfi(text) {
  const out = []; let cat = "";
  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = raw.trim(); if (!line) continue;
    const p = line.split(";");
    if (p.length < 6) { if (/\(.*\)/.test(line)) cat = line; continue; }   // a category line has brackets; the fund house line below it does not
    const code = p[0].trim(), nav = parseFloat(p[4]);
    if (!/^\d{4,7}$/.test(code) || !(nav > 0)) continue;
    const m = p[5].trim().match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/);
    const date = m && MON[m[2].toLowerCase()] ? m[3] + "-" + String(MON[m[2].toLowerCase()]).padStart(2, "0") + "-" + m[1].padStart(2, "0") : "";
    out.push({ code, isin: (p[1].trim() !== "-" ? p[1].trim() : p[2].trim()) || "", isin2: p[2].trim() !== "-" && p[2].trim() !== p[1].trim() ? p[2].trim() : "", name: p[3].trim(), nav, date, cat });
  }
  return out;
}
// every word of the query must appear in the scheme name; plans that are dividend payout / IDCW are ranked after growth and direct ones first
export function searchAmfi(list, q, limit = 25) {
  const w = String(q || "").toLowerCase().split(/\s+/).filter((x) => x.length > 1); if (!w.length) return [];
  const score = (x) => { const n = x.name.toLowerCase(); return (/direct/.test(n) ? 0 : 2) + (/growth/.test(n) ? 0 : 1) + (/idcw|dividend|bonus/.test(n) ? 3 : 0); };
  return list.filter((x) => { const n = (x.name + " " + x.isin + " " + x.code).toLowerCase(); return w.every((t) => n.includes(t)); }).sort((a, b) => score(a) - score(b) || a.name.length - b.name.length).slice(0, limit);
}
