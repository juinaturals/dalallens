// Reading the stored price history. Shared by the daily runner, the manual backtest and the forward test.
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { gunzipSync } from "node:zlib";

// One stock: { sym, t, o, h, l, c, v }, sorted by time, with zero or missing prices removed. Null if unreadable or too short.
export function readBars(file, minBars = 400) {
  try {
    const j = JSON.parse(gunzipSync(readFileSync(file)).toString());
    const B = j.bars; if (!B) return null;
    const b = Array.isArray(B)
      ? { t: B.map((r) => r[0]), o: B.map((r) => r[1]), h: B.map((r) => r[2]), l: B.map((r) => r[3]), c: B.map((r) => r[4]), v: B.map((r) => r[5]) }
      : B;
    const keep = b.c.map((_, i) => i).filter((i) => b.c[i] > 0 && b.o[i] > 0 && b.h[i] > 0 && b.l[i] > 0 && (i === 0 || b.t[i] > b.t[i - 1]));
    const pick = (a) => keep.map((i) => a[i]);
    const out = { sym: String(j.sym || "").toUpperCase(), t: pick(b.t), o: pick(b.o), h: pick(b.h), l: pick(b.l), c: pick(b.c), v: pick(b.v || b.c) };
    return out.c.length >= minBars ? out : null;
  } catch (e) { return null; }
}

// All history files under history/, skipping the bhav and daily folders.
export function listFiles(dir, acc = []) {
  if (!existsSync(dir)) return acc;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) { if (!/^(bhav|daily)$/i.test(e.name)) listFiles(new URL(e.name + "/", dir), acc); }
    else if (e.name.endsWith(".json.gz")) acc.push(new URL(e.name, dir).pathname);
  }
  return acc;
}

// Keeps bars from a date (inclusive) to a date (inclusive). Dates are YYYY-MM-DD in India time.
export function sliceDates(b, from, to) {
  const ok = (ts) => { const d = new Date(ts * 1000 + 19800000).toISOString().slice(0, 10); return (!from || d >= from) && (!to || d <= to); };
  const idx = b.t.map((_, i) => i).filter((i) => ok(b.t[i]));
  const pick = (a) => idx.map((i) => a[i]);
  return { sym: b.sym, t: pick(b.t), o: pick(b.o), h: pick(b.h), l: pick(b.l), c: pick(b.c), v: pick(b.v) };
}
