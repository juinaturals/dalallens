import { esc, table } from "./tg-format.mjs";
// Server-side price alerts (pure logic, no Cloudflare APIs). Used by worker.js and tested offline.
// An alert fires once, the first time the price crosses its level. Crossing needs the previous price on the other side.

export const ALERT_LIMIT = 50;          // alerts per browser
export const CLIENT_RE = /^[A-Za-z0-9_-]{16,64}$/;
const SYM_RE = /^[A-Z0-9&-]{1,20}$/;

export function clientOk(id) {
  return typeof id === "string" && CLIENT_RE.test(id);
}

export function keyFor(client) {
  return "a:" + client;
}

// Checks and cleans a new alert from a request body. Returns { error } or the clean alert fields.
export function validateAlert(b) {
  const sym = String((b && b.sym) || "").toUpperCase().trim();
  const op = b && b.op;
  const value = Number(b && b.value);
  if (!SYM_RE.test(sym)) return { error: "bad symbol" };
  if (op !== "above" && op !== "below") return { error: "op must be above or below" };
  if (!isFinite(value) || value <= 0 || value > 1e7) return { error: "bad price" };
  return { sym, op, value };
}

// Same rule as the browser: an alert fires when price moves through its level.
export function evaluateAlerts(alerts, sym, price, now) {
  const fired = [];
  if (price == null || !isFinite(price)) return { alerts, fired };
  const out = alerts.map((a) => {
    if (a.sym !== sym || a.fired) return a;
    const prev = a.lastPrice == null ? price : a.lastPrice;
    const hit = a.op === "above" ? prev < a.value && price >= a.value : prev > a.value && price <= a.value;
    const next = Object.assign({}, a, { lastPrice: price });
    if (hit) { next.fired = true; next.firedAt = now || Date.now(); fired.push(next); }
    return next;
  });
  return { alerts: out, fired };
}

// ---------- v2 helpers: fewer writes, pruning, messages ----------
const WEEK = 7 * 864e5;

// Which side of its level a price sits on: -1 below, 0 equal, 1 above. null counts as "unknown" (NaN).
export function sideOf(price, level) {
  if (price == null || !isFinite(price)) return NaN;
  return price < level ? -1 : price > level ? 1 : 0;
}

// True when the stored list must be rewritten. The crossing rule only depends on which side of its level
// the last price was, so a changed price on the same side does not need a write (saves KV writes).
export function needsSave(before, after) {
  if (before.length !== after.length) return true;
  return after.some((a, i) => {
    const b = before[i];
    if (!b || a.fired !== b.fired) return true;
    const sb = sideOf(b.lastPrice, b.value), sa = sideOf(a.lastPrice, a.value);
    return !(sb === sa || (Number.isNaN(sb) && Number.isNaN(sa)));
  });
}

// Fired alerts older than a week are dropped so they never use up the 50-alert limit.
export function prune(list, now) {
  const t = now || Date.now();
  return list.filter((a) => !(a.fired && a.firedAt && t - a.firedAt > WEEK));
}

export const activeCount = (list) => list.filter((a) => !a.fired).length;

const num2 = (v) => String(+Number(v).toFixed(2));

// Plain-English note when a new alert is already past its level, so nobody waits for a message that cannot come.
export function alreadyPastNote(a, price) {
  if (price == null || !isFinite(price)) return "";
  const past = a.op === "above" ? price >= a.value : price <= a.value;
  if (!past) return "";
  return a.sym + " is already " + (a.op === "above" ? "above" : "below") + " " + num2(a.value) + " (now " + num2(price) + "). You will be notified the next time it crosses " + num2(a.value) + " again.";
}

export function alertMessage(a, price, site, test) {
  const url = site ? site.replace(/\/$/, "") + "/chart.html?s=" + encodeURIComponent(a.sym) : "";
  return (test ? "🧪 TEST (not a real trigger)\n" : "🔔 ") + esc(a.sym) + " crossed " + (a.op === "above" ? "above " : "below ") + num2(a.value) + "\nNow " + Number(price).toFixed(2) + (url ? "\n" + esc(url) : "");
}

// Percent the price must move to reach the level (positive = needs to rise).
export const pctAway = (a, price) => (price > 0 ? (a.value / price - 1) * 100 : null);

// End-of-day summary: pending alerts nearest to firing first, plus what fired today.
export function digestMessage(pending, firedToday, dateText, site) {
  const rows = pending.filter((r) => r.price != null)
    .map((r) => ({ ...r, away: pctAway(r, r.price) }))
    .sort((x, y) => Math.abs(x.away) - Math.abs(y.away)).slice(0, 12);
  const unpriced = pending.length - pending.filter((r) => r.price != null).length;
  if (!pending.length && !firedToday.length) return "";
  const L = ["📊 DalalLens end of day · " + dateText];
  if (firedToday.length) L.push("", "Fired today: " + firedToday.map((a) => esc(a.sym) + " " + (a.op === "above" ? "≥" : "≤") + " " + num2(a.value)).join(", "));
  if (rows.length) {
    L.push("", "Waiting (nearest first):");
    for (const r of rows) L.push(esc(r.sym) + " " + (r.op === "above" ? "≥" : "≤") + " " + num2(r.value) + " · now " + num2(r.price) + " · " + (r.away >= 0 ? "+" : "") + r.away.toFixed(1) + "% to go");
  }
  if (pending.length > rows.length + unpriced) L.push("+" + (pending.length - rows.length - unpriced) + " more");
  if (unpriced) L.push("(" + unpriced + " without a price today)");
  if (site) L.push("", esc(site.replace(/\/$/, "")) + "/");
  return L.join("\n");
}

// Morning brief for Telegram, in short tables: patterns on your stocks (strongest first), then the levels, then results in the next 7 days.
// Returns "" when there is nothing to say, so no empty message is sent.
export function briefMessage(o) {
  const set = new Set((o.syms || []).map(String)), p = o.patterns || {}, rows0 = Array.isArray(p.rows) ? p.rows : [];
  const f = (n) => (n == null ? "-" : +n >= 1000 ? String(Math.round(n)) : (+n).toFixed(2));
  const rows = rows0.filter((r) => set.has(r.s)).map((r) => ({ ...r, conf: (r.l || []).filter((x) => x.c).length })).filter((r) => (r.l || []).length || (r.c || []).length)
    .sort((a, b) => b.conf - a.conf).slice(0, 10);
  const day = (iso) => new Date(iso + "T00:00:00Z").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  const lim = new Date(new Date(o.todayISO + "T00:00:00Z").getTime() + 7 * 864e5).toISOString().slice(0, 10);
  const cal = (o.calendar || []).filter((c) => set.has(c.s) && c.d >= o.todayISO && c.d <= lim).sort((a, b) => a.d.localeCompare(b.d)).slice(0, 8);
  if (!rows.length && !cal.length) return "";
  const out = ["☀️ DalalLens morning brief, " + esc(o.dateText)];
  if (rows.length) {
    out.push("", "Patterns on your stocks");
    out.push(table([{ h: "Stock", a: "l" }, { h: "Price", a: "r" }, { h: "Pattern", a: "l" }, { h: "Status", a: "l" }], rows.map((r) => {
      const x = (r.l || [])[0], extra = (r.l || []).length > 1 ? " +" + ((r.l || []).length - 1) : "";
      return [r.s, "₹" + f(r.px), x ? x.n + extra : "candles", x ? (x.d > 0 ? "bull" : "bear") + (x.c ? ", broke" : ", forming") : (r.c || [])[0] || "-"];
    })));
    const lv = rows.filter((r) => (r.l || []).length);
    if (lv.length) {
      out.push("", "Levels (trigger, target, stop)");
      out.push(table([{ h: "Stock", a: "l" }, { h: "Trigger", a: "r" }, { h: "Target", a: "r" }, { h: "Stop", a: "r" }], lv.map((r) => {
        const x = r.l[0]; return [r.s, f(x.tr), f(x.tg), f(x.st)];
      })));
    }
    const old = p.asof && (new Date(o.todayISO + "T00:00:00Z").getTime() / 1000 - p.asof) > 6 * 86400;
    if (old) out.push("(Pattern scan is from " + new Date(p.asof * 1000).toISOString().slice(0, 10) + ", older than usual.)");
  }
  if (cal.length) { out.push("", "Results in the next 7 days:"); for (const c of cal) out.push("• " + esc(c.s) + ": " + day(c.d)); }
  out.push("", "A reading aid, not investment advice." + (o.site ? " " + esc(o.site) : ""));
  return out.join("\n");
}
