// Writes public/data-audit.json (suspect data) and compares every rule with and without delisted stocks.
import { writeFileSync } from "node:fs";
import { load } from "./pit_data.mjs";
import { STRATEGIES, indicators, runStrategy } from "./strategy_core.mjs";

const { data, report } = load();
const rules = STRATEGIES.filter((s) => !s.benchmark);
// added rule, and only shares someone could have traded: ₹20 or more and ₹1 crore a day on average
rules.push({ id: "quick_dip", name: "Quick dip", entry: (x, i) => x.rsi2[i] < 5 && x.c[i] > x.sma200[i], exit: (x, i) => x.c[i] > x.bbMid[i], maxHold: 20, stopAtr: 5 });
const rows = rules.map(() => ({ all: [], live: [] }));
for (const b of data.values()) {
  if (b.c.length < 260) continue;
  const x = indicators(b);
  rules.forEach((S, k) => {
    const tradable = (i) => { if (i < 20 || b.raw[i] < 20) return false; let v = 0; for (let k = i - 19; k <= i; k++) v += b.c[k] * b.v[k]; return v / 20 >= 1e7; };
    for (const t of runStrategy(b, { ...S, entry: (y, i) => S.entry(y, i) && tradable(i) }, 0.3, x)) {
      if ((t.reason === "end" && !b.delisted)) continue;
      // a trade still open when trading stopped is written down by half
      const net = t.reason === "end" ? ((t.exitPx * 0.5) / t.entryPx - 1) * 100 - 0.3 : t.net;
      rows[k].all.push(net);
      if (!b.delisted) rows[k].live.push(net);
    }
  });
}
const stats = (a) => ({ medianPct: +[...a].sort((p, q) => p - q)[a.length >> 1].toFixed(2), over500pct: a.filter((v) => v > 500).length, trades: a.length, winPct: +((100 * a.filter((v) => v > 0).length) / a.length).toFixed(1), avgPct: +(a.reduce((p, v) => p + v, 0) / a.length).toFixed(2) });
const results = rules.map((S, k) => ({ rule: S.name, withDelisted: stats(rows[k].all), survivorsOnly: stats(rows[k].live) }));
const delisted = [...data.values()].filter((b) => b.delisted).length;
writeFileSync(new URL("../public/data-audit.json", import.meta.url), JSON.stringify({ at: new Date().toISOString(), companies: data.size, delisted, results, ...report }));
console.log("companies", data.size, "delisted", delisted, "estimated", report.estimated.length, "unexplained", report.unexplained.length, "unreadable", report.unreadable.length);
for (const r of results) console.log(r.rule, JSON.stringify(r.withDelisted));
