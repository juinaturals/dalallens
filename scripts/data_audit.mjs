// Writes public/data-audit.json (suspect data) and compares every rule with and without delisted stocks.
import { writeFileSync } from "node:fs";
import { load } from "./pit_data.mjs";
import { STRATEGIES, indicators, runStrategy } from "./strategy_core.mjs";

const { data, report } = load();
const rules = STRATEGIES.filter((s) => !s.benchmark), FROM = Date.parse("2023-01-01") / 1000;
const rows = rules.map(() => ({ all: [], live: [] }));
for (const b of data.values()) {
  if (b.c.length < 260) continue;
  const x = indicators(b);
  rules.forEach((S, k) => {
    for (const t of runStrategy(b, S, 0.3, x)) {
      if (t.entryT < FROM || (t.reason === "end" && !b.delisted)) continue;
      // a trade still open when trading stopped is written down by half
      const net = t.reason === "end" ? ((t.exitPx * 0.5) / t.entryPx - 1) * 100 - 0.3 : t.net;
      rows[k].all.push(net);
      if (!b.delisted) rows[k].live.push(net);
    }
  });
}
const stats = (a) => ({ trades: a.length, winPct: +((100 * a.filter((v) => v > 0).length) / a.length).toFixed(1), avgPct: +(a.reduce((p, v) => p + v, 0) / a.length).toFixed(2) });
const results = rules.map((S, k) => ({ rule: S.name, withDelisted: stats(rows[k].all), survivorsOnly: stats(rows[k].live) }));
const delisted = [...data.values()].filter((b) => b.delisted).length;
writeFileSync(new URL("../public/data-audit.json", import.meta.url), JSON.stringify({ at: new Date().toISOString(), companies: data.size, delisted, results, ...report }));
console.log("companies", data.size, "delisted", delisted, "estimated", report.estimated.length, "unexplained", report.unexplained.length, "unreadable", report.unreadable.length);
for (const r of results) console.log(r.rule, JSON.stringify(r.withDelisted), JSON.stringify(r.survivorsOnly));
