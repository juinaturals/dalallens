// Point-in-time prices: NSE bhavcopy archive (delisted included), adjusted for splits and bonuses.
// Exact actions in history_corporate_actions.json ([{sym,date,ratio}]) win over estimates from price gaps.
import { readFileSync, existsSync } from "node:fs";
import { gunzipSync } from "node:zlib";
const root = new URL("../", import.meta.url);
const RATIOS = [4 / 3, 1.5, 2, 2.5, 3, 4, 5, 6, 10, 20];
export function load() {
  const info = JSON.parse(readFileSync(new URL("history/bhav_index.json", root))).index;
  const file = new URL("history_corporate_actions.json", root);
  const known = new Map((existsSync(file) ? JSON.parse(readFileSync(file)) : []).map((a) => [`${a.sym}|${a.date}`, a.ratio]));
  const data = new Map(), report = { estimated: [], unexplained: [], unreadable: [] };
  for (const [sym, m] of Object.entries(info)) {
    if (!String(m.isin).startsWith("INE")) continue; // company shares only
    let rows;
    try { rows = JSON.parse(gunzipSync(readFileSync(new URL(`history/bhav/${sym[0]}/${encodeURIComponent(sym)}.json.gz`, root)))).bars.map((r) => [...r]); }
    catch { report.unreadable.push(sym); continue; }
    let f = 1;
    const raw = rows.map((r) => r[4]); // traded prices before adjustment
    for (let i = rows.length - 1; i >= 0; i--) {
      const r = rows[i], prev = rows[i - 1], scale = f;
      if (prev) {
        const date = r[0], gap = prev[4] / r[1], move = r[4] / prev[4] - 1;
        let ratio = known.get(`${sym}|${date}`);
        // below ₹20 one price tick looks like a split, so nothing is estimated there
        const up = r[1] / prev[4], merge = prev[4] >= 1 && [5, 10, 20, 50, 100].find((x) => Math.abs(up / x - 1) < 0.04);
        if (!ratio && merge && move > 2) { ratio = 1 / merge; report.estimated.push({ sym, date, ratio }); }
        if (!ratio && prev[4] >= 20 && gap > 1.3 && move < -0.15) {
          ratio = RATIOS.find((x) => Math.abs(gap / x - 1) < 0.04);
          if (ratio) report.estimated.push({ sym, date, ratio: +ratio.toFixed(3) });
        }
        if (ratio) f *= ratio;
        else if (Math.abs(move) > 0.35) report.unexplained.push({ sym, date, movePct: Math.round(move * 100) });
      }
      for (let k = 1; k <= 4; k++) r[k] /= scale;
      r[5] *= scale;
    }
    const col = (k) => rows.map((r) => r[k]);
    data.set(sym, { t: rows.map((r) => Date.parse(r[0]) / 1000), o: col(1), h: col(2), l: col(3), c: col(4), v: col(5), raw, delisted: !!m.delisted });
  }
  return { data, report };
}
