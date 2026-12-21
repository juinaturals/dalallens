// Order basket and broker export (pure). The portal never places an order. It builds a file or a list you load into your broker,
// where you review and confirm every line.
//   normalize(o)            one clean order, or { error }
//   checks(order, ctx)      warnings for one order (size, price band, surveillance, liquidity, selling more than you hold)
//   estimate(orders)        order value and a rough statutory-charges figure (STT, stamp duty, exchange fees; no brokerage, no DP charge)
//   toCsv / toKiteJson / toText(orders, fmt)    export
//   mapHeaders(line)        match the header row of YOUR broker's basket template
// Educational only. Not investment advice.
(function (root) {
  "use strict";
  const TICK = 0.05;
  const roundTick = (p, t) => { t = t || TICK; return Math.round(p / t) * t > 0 ? Math.round(Math.round(p / t) * t * 100) / 100 : 0; };
  const SYM = /^[A-Z0-9&-]{1,20}$/;

  function normalize(o) {
    const sym = String(o && o.sym || "").trim().toUpperCase().replace(/\.NS$/, "");
    const side = /^s/i.test(String(o && o.side || "")) ? "SELL" : /^b/i.test(String(o && o.side || "")) ? "BUY" : "";
    const qty = Math.floor(Number(o && o.qty));
    let type = String(o && o.type || "LIMIT").toUpperCase().replace(/[^A-Z-]/g, "");
    type = { MKT: "MARKET", MARKET: "MARKET", LIMIT: "LIMIT", LMT: "LIMIT", SL: "SL", "SL-M": "SLM", SLM: "SLM" }[type] || "LIMIT";
    const price = Number(o && o.price) > 0 ? roundTick(Number(o.price)) : 0;
    const trigger = Number(o && o.trigger) > 0 ? roundTick(Number(o.trigger)) : 0;
    if (!SYM.test(sym)) return { error: "Symbol " + (sym || "(blank)") + " is not a valid NSE symbol." };
    if (!side) return { error: "Choose Buy or Sell for " + sym + "." };
    if (!(qty > 0)) return { error: "Quantity for " + sym + " must be a whole number above zero." };
    if ((type === "LIMIT" || type === "SL") && !(price > 0)) return { error: "Enter a limit price for " + sym + ", or switch it to Market." };
    if ((type === "SL" || type === "SLM") && !(trigger > 0)) return { error: "Enter a trigger price for the stop on " + sym + "." };
    return { id: o.id || sym + "-" + side + "-" + Math.random().toString(36).slice(2, 7), sym, side, qty, type, price: type === "MARKET" || type === "SLM" ? 0 : price, trigger: type === "SL" || type === "SLM" ? trigger : 0, product: /^m/i.test(String(o.product || "")) ? "MIS" : "CNC", validity: "DAY", exchange: "NSE", ref: Number(o.ref) > 0 ? Number(o.ref) : 0, why: String(o.why || "").slice(0, 160), src: String(o.src || "") };
  }

  // ctx: { held (shares held), ltp, lastClose, band (percent), risk (DLSurv.assess result), tovCr }
  function checks(o, ctx) {
    ctx = ctx || {}; const out = [], add = (level, text) => out.push({ level, text });
    const px = o.price || o.ref || ctx.ltp || 0, val = px * o.qty;
    if (o.side === "SELL" && ctx.held != null && o.qty > ctx.held) add("high", "You sell " + o.qty + " but the portfolio shows " + ctx.held + " held. Check the quantity.");
    if (o.type === "MARKET" && ctx.tovCr != null && ctx.tovCr < 5) add("high", "Market order in a thinly traded stock (under ₹5 crore a day). Use a limit price.");
    else if (o.type === "MARKET" && ctx.risk && ctx.risk.level === "high") add("high", "Market order in a stock with exit-risk flags. Use a limit price.");
    if (ctx.tovCr > 0 && val > 0.1 * ctx.tovCr * 1e7) add("medium", "This order is " + Math.round(val / (ctx.tovCr * 1e7) * 100) + "% of a day's traded value. Split it over several days or sessions.");
    if (ctx.lastClose > 0 && ctx.band > 0 && o.price > 0) {
      const lo = ctx.lastClose * (1 - ctx.band / 100), hi = ctx.lastClose * (1 + ctx.band / 100);
      if (o.price < lo - 0.005 || o.price > hi + 0.005) add("high", "Limit price " + o.price + " is outside today's " + ctx.band + "% band (" + lo.toFixed(2) + " to " + hi.toFixed(2) + "). The exchange will reject it.");
    }
    if (ctx.ltp > 0 && o.price > 0 && o.type === "LIMIT") {
      const d = (o.price / ctx.ltp - 1) * 100;
      if (o.side === "BUY" && d > 3) add("medium", "Buy limit is " + d.toFixed(1) + "% above the last price: it will fill at once, probably above where you meant to.");
      if (o.side === "SELL" && d < -3) add("medium", "Sell limit is " + Math.abs(d).toFixed(1) + "% below the last price: it will fill at once, probably below where you meant to.");
    }
    if (o.side === "SELL" && (o.type === "SL" || o.type === "SLM")) add("medium", "A stop order on shares you already hold lasts one day at most brokers. For a stop that stays, set it as a GTT (Kite: the GTT list export). A stop does not guarantee the price: a gap down fills below it.");
    if (o.type === "SL" && o.trigger > 0 && o.price > 0 && ((o.side === "SELL" && o.price > o.trigger) || (o.side === "BUY" && o.price < o.trigger))) add("high", "The limit price is on the wrong side of the trigger, so the stop order may never fill.");
    if (ctx.risk && ctx.risk.flags) for (const f of ctx.risk.flags) if (f.level === "high" && !(o.side === "SELL" && f.kind === "lock-up")) add(o.side === "BUY" ? "high" : "medium", f.text);
    return out;
  }
  function estimate(orders) {
    let buy = 0, sell = 0;
    for (const o of orders) { const v = (o.price || o.ref || 0) * o.qty; if (o.side === "BUY") buy += v; else sell += v; }
    const turn = buy + sell;
    // delivery: STT 0.1% each side, exchange transaction charge about 0.003%, stamp duty 0.015% on buys
    const charges = turn * 0.001 + turn * 0.00003 + buy * 0.00015;
    return { buy: Math.round(buy), sell: Math.round(sell), net: Math.round(buy - sell), charges: Math.round(charges), note: "Statutory charges only (STT, exchange fee, stamp duty). Brokerage, GST on it and DP charges for sells are not included. Tax on gains is not included. Prices are the ones in the basket." };
  }

  // ---- export formats ----
  const csvCell = (v) => { v = String(v == null ? "" : v); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const typeName = { MARKET: "MARKET", LIMIT: "LIMIT", SL: "SL", SLM: "SL-M" };
  const GENERIC = ["Exchange", "Symbol", "Transaction Type", "Quantity", "Order Type", "Price", "Trigger Price", "Product", "Validity"];
  const FORMATS = {
    generic: { name: "Generic CSV", note: "Plain columns. Use it to check the orders, or to paste into a sheet." },
    kitegtt: { name: "Zerodha Kite: GTT stop list (type into Kite)", note: "Kite cannot take GTT orders from a file or a link, so this gives one line per stop to enter as a GTT (Kite: Orders, GTT, new). GTT lasts a year. Only sell stops that have a trigger price are listed. A stop is not a guaranteed price: a gap down fills below it." },
    kitepub: { name: "Zerodha Kite: open the basket in Kite", note: "Sends the orders to Kite as a basket that you review and place yourself on Kite. Kite has no CSV upload, so this uses its basket link, which needs the API key of a Kite Connect app you create at developers.kite.trade. I could not test it against Kite: try it with one share first." },
    indmoney: { name: "INDmoney (type the orders in the app)", note: "I do not know of a basket or file upload for Indian stocks on INDmoney, so this gives a clean order list to type or tick off in the app, with the checks done here. If INDmoney gives you a sample import file, send it and I will match it." },
    kite: { name: "Zerodha Kite (JSON)", note: "Kite Connect style order list (variety, tradingsymbol, transaction_type ...). Kite's own basket page takes orders typed or sent through its API; check it against Kite's current documentation." },
    custom: { name: "Match my broker's template", note: "Paste the header row of your broker's basket or bulk-order template. Columns are matched by meaning." },
    text: { name: "Plain list", note: "One line per order, to read out or type in." },
  };
  const SIDE_STYLE = { full: { BUY: "BUY", SELL: "SELL" }, letter: { BUY: "B", SELL: "S" }, title: { BUY: "Buy", SELL: "Sell" } };

  // header row -> [{ header, field }]. Fields: exchange symbol side qty type price trigger product validity
  const RULES = [["trigger", /trigger|stop/i], ["validity", /validity|duration|tif/i], ["product", /product|prod\b|margin/i], ["exchange", /exchange|exch|segment/i], ["type", /order.?type|ordtype|pricetype|price type|otype|^type$/i], ["side", /buy.?sell|transaction|side|trans.?type|b\/s|action/i], ["qty", /qty|quantity|shares|lots?/i], ["price", /price|rate|limit/i], ["symbol", /symbol|instrument|scrip|trading.?symbol|security|stock|name/i]];
  function mapHeaders(line) {
    const cols = String(line || "").split(/[,\t;]/).map((s) => s.trim().replace(/^"|"$/g, "")).filter((s, i, a) => s !== "" || i < a.length - 1);
    const used = new Set(), out = cols.map((h) => {
      for (const [f, re] of RULES) if (re.test(h) && !used.has(f)) { used.add(f); return { header: h, field: f }; }
      return { header: h, field: "" };
    });
    const missing = ["symbol", "side", "qty"].filter((f) => !used.has(f));
    return { cols: out, missing, ok: !missing.length && out.length > 0 };
  }
  const fieldValue = (o, f, style) => ({ exchange: o.exchange, symbol: o.sym, side: (SIDE_STYLE[style] || SIDE_STYLE.full)[o.side], qty: o.qty, type: typeName[o.type], price: o.price || "", trigger: o.trigger || "", product: o.product, validity: o.validity }[f]);
  function toCsv(orders, fmt) {
    fmt = fmt || {};
    let head, fields;
    if (fmt.kind === "custom" && fmt.header) { const m = mapHeaders(fmt.header); head = m.cols.map((c) => c.header); fields = m.cols.map((c) => c.field); }
    else { head = GENERIC; fields = ["exchange", "symbol", "side", "qty", "type", "price", "trigger", "product", "validity"]; }
    const lines = [head.map(csvCell).join(",")];
    for (const o of orders) lines.push(fields.map((f) => (f ? csvCell(fieldValue(o, f, fmt.sideStyle)) : "")).join(","));
    return lines.join("\r\n") + "\r\n";
  }
  function toKiteJson(orders) {
    return JSON.stringify(orders.map((o) => ({ variety: "regular", exchange: o.exchange, tradingsymbol: o.sym, transaction_type: o.side, order_type: { MARKET: "MARKET", LIMIT: "LIMIT", SL: "SL", SLM: "SL-M" }[o.type], quantity: o.qty, product: o.product, validity: o.validity, price: o.price || 0, trigger_price: o.trigger || 0 })), null, 2);
  }
  function toText(orders) {
    return orders.map((o) => o.side + " " + o.qty + " " + o.sym + (o.type === "MARKET" ? " at market" : o.type === "SLM" ? " stop-market, trigger " + o.trigger : " limit " + o.price + (o.type === "SL" ? ", trigger " + o.trigger : "")) + " (" + o.product + ")").join("\n");
  }
  // Kite's basket link takes a POST form: api_key plus data = a JSON list of orders. Nothing is placed until you confirm on Kite.
  function kiteForm(orders, apiKey) { return { action: "https://kite.zerodha.com/connect/basket", fields: { api_key: String(apiKey || "").trim(), data: toKiteJson(orders) } }; }
  const htmlEsc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  function kiteHtml(orders, apiKey) {
    const f = kiteForm(orders, apiKey);
    return '<!doctype html><meta charset="utf-8"><title>Send basket to Kite</title><body style="font:16px system-ui;padding:24px"><p>' + orders.length + ' order(s) ready. Press the button, then review and place them on Kite.</p><form method="post" action="' + f.action + '"><input type="hidden" name="api_key" value="' + htmlEsc(f.fields.api_key) + '"><input type="hidden" name="data" value="' + htmlEsc(f.fields.data) + '"><button style="font:inherit;padding:10px 18px">Open in Kite</button></form></body>';
  }
  function exportAs(orders, fmt) {
    fmt = fmt || { kind: "generic" };
    if (fmt.kind === "kitepub") return { name: "dalallens-kite-basket.html", mime: "text/html", body: kiteHtml(orders, fmt.kiteKey) };
    if (fmt.kind === "kitegtt") {
      const L = orders.filter((o) => o.side === "SELL" && (o.type === "SL" || o.type === "SLM") && o.trigger > 0);
      return { name: "dalallens-kite-gtt.txt", mime: "text/plain", body: L.length ? "Kite GTT stops (Orders, GTT, new, single trigger). Review each one before you confirm:\r\n" + L.map((o) => o.sym + ": SELL " + o.qty + ", trigger price " + o.trigger + ", order price " + (o.price > 0 ? o.price : roundTick(o.trigger * 0.99)) + " (limit)").join("\r\n") : "No stop orders with a trigger price in the basket. Add a stop from a holding first." };
    }
    if (fmt.kind === "indmoney") return { name: "dalallens-indmoney-orders.txt", mime: "text/plain", body: "Orders to place in INDmoney (review each one in the app before you confirm):\r\n" + toText(orders) };
    if (fmt.kind === "kite") return { name: "dalallens-basket.json", mime: "application/json", body: toKiteJson(orders) };
    if (fmt.kind === "text") return { name: "dalallens-basket.txt", mime: "text/plain", body: toText(orders) };
    return { name: "dalallens-basket.csv", mime: "text/csv", body: toCsv(orders, fmt) };
  }
  const api = { TICK, roundTick, normalize, checks, estimate, mapHeaders, toCsv, toKiteJson, toKiteForm: kiteForm, toText, exportAs, FORMATS, GENERIC };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.DLBasketCore = api;
})(typeof window !== "undefined" ? window : globalThis);
