// Checks each live autopilot trade against stored history. Writes public/live-compare.json.
// Run: python3 scripts/pack_history.py --unpack && node scripts/live_compare.mjs
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { STRATEGIES, indicators } from "./strategy_core.mjs";
const root = new URL("../", import.meta.url);
const json = (p) => JSON.parse(readFileSync(new URL(p, root)));
const day = (t) => new Date(t * 1000 + 19800000).toISOString().slice(0, 10);
const RULES = [...STRATEGIES, { id: "quick_dip", entry: (x, i) => x.rsi2[i] < 5 && x.c[i] > x.sma200[i] }];
export function check(t, bars, rules = RULES) {
  const R = rules.find((r) => r.id === t.rule), i = bars ? bars.t.findIndex((x) => day(x) === t.refDate) : -1;
  if (!R || i < 0) return "No history for the signal day yet";
  if (!R.entry(indicators(bars), i)) return "Diverges: the rule does not fire in history";
  const open = bars.o[i + 1];
  if (t.entry && open && Math.abs(t.entry / open - 1) > 0.01) return `Diverges: filled at ${t.entry}, next open was ${open}`;
  return "Matches";
}
if (process.argv[1]?.endsWith("live_compare.mjs")) {
  const a = json("public/autopilot.json"), cfg = json("public/autopilot-config.json");
  const trades = [...(a.pos || []), ...(a.closed || [])].map((t) => ({ ...t, refDate: t.refDate || t.research?.date }));
  const rows = trades.map((t) => {
    const f = new URL(`history/${/^[A-Z]/.test(t.sym) ? t.sym[0] : "0-9"}/${t.sym}.json.gz`, root);
    const bars = existsSync(f) ? JSON.parse(gunzipSync(readFileSync(f))).bars : null;
    return { sym: t.sym, rule: t.rule, inConfig: !cfg.rules?.length || cfg.rules.includes(t.rule), result: check(t, bars) };
  });
  writeFileSync(new URL("public/live-compare.json", root), JSON.stringify({ at: new Date().toISOString(), rows }));
  console.table(rows);
}
