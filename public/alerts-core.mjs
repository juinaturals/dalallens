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
