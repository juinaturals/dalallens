// Offline checks: order basket and broker export (public/basket-core.js).
import { readFileSync } from "node:fs";
import vm from "node:vm";
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const mod = { exports: {} };
vm.runInNewContext(readFileSync(new URL("../public/basket-core.js", import.meta.url), "utf8"), { module: mod, console, Math });
const B = mod.exports;

ok(B.roundTick(123.456) === 123.45 && B.roundTick(100.03) === 100.05 && B.roundTick(0.01) === 0, "prices round to the 5-paisa tick");
let o = B.normalize({ sym: "tcs.ns", side: "buy", qty: 10.9, type: "limit", price: 3999.99 });
ok(!o.error && o.sym === "TCS" && o.qty === 10 && o.price === 4000 && o.side === "BUY" && o.product === "CNC", "an order is cleaned: symbol, whole quantity, tick price, delivery by default");
ok(B.normalize({ sym: "TCS", side: "buy", qty: 0, price: 1 }).error && B.normalize({ sym: "TCS", side: "", qty: 1, price: 1 }).error && B.normalize({ sym: "TCS", side: "B", qty: 1, type: "LIMIT" }).error && B.normalize({ sym: "bad sym", side: "B", qty: 1, type: "MARKET" }).error, "bad quantity, side, missing limit price and bad symbol are refused with a plain message");
ok(B.normalize({ sym: "TCS", side: "S", qty: 1, type: "SL" }).error && !B.normalize({ sym: "TCS", side: "S", qty: 1, type: "SL", price: 90, trigger: 91 }).error, "a stop order needs a trigger");
ok(B.normalize({ sym: "A", side: "S", qty: 1, type: "MARKET", price: 50 }).price === 0, "a market order carries no price");

// warnings
const sell = B.normalize({ sym: "ABC", side: "SELL", qty: 100, type: "LIMIT", price: 50 });
ok(B.checks(sell, { held: 60 }).some((w) => /held/.test(w.text) && w.level === "high"), "selling more than held is a high warning");
const mkt = B.normalize({ sym: "ABC", side: "BUY", qty: 10, type: "MARKET", ref: 50 });
ok(B.checks(mkt, { tovCr: 1 }).some((w) => /Market order/.test(w.text)), "a market order in a thin stock is a high warning");
const big = B.normalize({ sym: "ABC", side: "BUY", qty: 100000, type: "LIMIT", price: 100 });
ok(B.checks(big, { tovCr: 5 }).some((w) => /% of a day/.test(w.text)), "an order above 10% of a day's turnover is warned");
ok(B.checks(B.normalize({ sym: "ABC", side: "BUY", qty: 1, type: "LIMIT", price: 120 }), { lastClose: 100, band: 10 }).some((w) => /outside today's 10% band/.test(w.text)), "a limit price outside the circuit band is flagged");
ok(B.checks(B.normalize({ sym: "ABC", side: "BUY", qty: 1, type: "LIMIT", price: 110 }), { ltp: 100 }).some((w) => /above the last price/.test(w.text)), "a buy limit far above the last price is flagged");
ok(B.checks(B.normalize({ sym: "ABC", side: "BUY", qty: 1, type: "LIMIT", price: 100 }), { risk: { level: "high", flags: [{ level: "high", text: "GSM", kind: "gsm" }] } }).some((w) => w.text === "GSM" && w.level === "high"), "exit-risk flags carry into a buy warning");
ok(B.checks(B.normalize({ sym: "ABC", side: "SELL", qty: 1, type: "LIMIT", price: 100 }), { held: 5, ltp: 100, risk: { flags: [{ level: "high", text: "upper circuit", kind: "lock-up" }] } }).length === 0, "an upper-circuit flag does not block a sale");

// estimate
const e = B.estimate([B.normalize({ sym: "A", side: "BUY", qty: 100, type: "LIMIT", price: 100 }), B.normalize({ sym: "B", side: "SELL", qty: 50, type: "LIMIT", price: 200 })]);
ok(e.buy === 10000 && e.sell === 10000 && e.net === 0 && e.charges === Math.round(20000 * 0.00103 + 10000 * 0.00015), "estimate: buy and sell values and a statutory-charges figure");
ok(/Brokerage/.test(e.note), "the estimate says what it leaves out");

// exports
const orders = [B.normalize({ sym: "TCS", side: "BUY", qty: 5, type: "LIMIT", price: 4000.0 }), B.normalize({ sym: "INFY", side: "SELL", qty: 3, type: "MARKET" })];
const csv = B.toCsv(orders, {});
ok(csv.split("\r\n")[0] === B.GENERIC.join(",") && /NSE,TCS,BUY,5,LIMIT,4000,,CNC,DAY/.test(csv) && /NSE,INFY,SELL,3,MARKET,,,CNC,DAY/.test(csv), "generic CSV has the header and one clean line per order");
const kj = JSON.parse(B.toKiteJson(orders));
ok(kj[0].tradingsymbol === "TCS" && kj[0].transaction_type === "BUY" && kj[0].order_type === "LIMIT" && kj[1].order_type === "MARKET" && kj[0].price === 4000, "Kite JSON has the order list fields");
ok(/BUY 5 TCS limit 4000/.test(B.toText(orders)) && /SELL 3 INFY at market/.test(B.toText(orders)), "plain list reads naturally");

// matching a broker's own header row
const m = B.mapHeaders("Instrument,Qty.,Buy/Sell,Order Type,Price,Product,Exchange");
ok(m.ok && m.cols.map((c) => c.field).join() === "symbol,qty,side,type,price,product,exchange", "a typical broker header row is matched column by column");
ok(!B.mapHeaders("Foo,Bar").ok && B.mapHeaders("Foo,Bar").missing.length === 3, "a header row that cannot be matched says what is missing");
const cc = B.toCsv(orders, { kind: "custom", header: "Instrument,Qty.,Buy/Sell,Remarks", sideStyle: "letter" });
ok(cc.split("\r\n")[0] === "Instrument,Qty.,Buy/Sell,Remarks" && cc.split("\r\n")[1] === "TCS,5,B," && cc.split("\r\n")[2] === "INFY,3,S,", "custom template: your headers, your side style, unmatched columns left blank");
ok(B.exportAs(orders, { kind: "kite" }).name.endsWith(".json") && B.exportAs(orders, {}).name.endsWith(".csv"), "export picks the right file type");

// Zerodha Kite basket link and INDmoney list
{
  const L = [B.normalize({ sym: "TCS", side: "BUY", qty: 3, price: 3500.02, type: "LIMIT" }), B.normalize({ sym: "M&M", side: "SELL", qty: 5, type: "MARKET" })];
  const f = B.toKiteForm(L, " abc123 ");
  const data = JSON.parse(f.fields.data);
  ok(f.action === "https://kite.zerodha.com/connect/basket" && f.fields.api_key === "abc123", "Kite basket form posts to Kite's basket link with the trimmed API key");
  ok(data.length === 2 && data[0].tradingsymbol === "TCS" && data[0].transaction_type === "BUY" && data[0].price === 3500 && data[0].order_type === "LIMIT" && data[0].product === "CNC", "Kite orders: symbol, side, tick-rounded limit price, delivery product");
  ok(data[1].tradingsymbol === "M&M" && data[1].order_type === "MARKET" && !data[1].price, "a market order carries no price");
  const x = B.exportAs(L, { kind: "kitepub", kiteKey: "k&\"<" });
  ok(x.mime === "text/html" && /action="https:\/\/kite\.zerodha\.com\/connect\/basket"/.test(x.body) && !/k&"</.test(x.body) && /k&amp;&quot;&lt;/.test(x.body), "the downloadable Kite page escapes the key and the order data");
  ok(/M&amp;M|M&amp;amp;M/.test(x.body) || /M&amp;M/.test(x.body.replace(/&amp;amp;/g, "&amp;")), "special characters in a symbol survive the HTML page");
  const t = B.exportAs(L, { kind: "indmoney" });
  ok(/^Orders to place in INDmoney/.test(t.body) && /BUY 3 TCS/.test(t.body) && t.name.endsWith(".txt"), "INDmoney export is a clean order list");
  ok(B.FORMATS.kitepub && B.FORMATS.indmoney && /could not test|Kite Connect/.test(B.FORMATS.kitepub.note), "both formats are offered, and the Kite note says it is untested");
}

// stops and Kite GTT
{
  const sl = B.normalize({ sym: "TCS", side: "SELL", qty: 10, type: "SL", trigger: 3400, price: 3366 });
  ok(sl.type === "SL" && sl.trigger === 3400 && sl.price === 3366, "a stop-limit sell keeps its trigger and limit");
  const c = B.checks(sl, {});
  ok(c.some((x) => /GTT/.test(x.text)), "a stop on shares you hold warns that a normal stop lasts one day, and points to GTT");
  ok(B.checks(B.normalize({ sym: "TCS", side: "SELL", qty: 1, type: "SL", trigger: 3400, price: 3450 }), {}).some((x) => x.level === "high" && /wrong side/.test(x.text)), "a sell stop whose limit is above its trigger is flagged");
  const g = B.exportAs([sl, B.normalize({ sym: "INFY", side: "BUY", qty: 1, type: "LIMIT", price: 1500 }), B.normalize({ sym: "SBIN", side: "SELL", qty: 5, type: "SLM", trigger: 800 })], { kind: "kitegtt" });
  ok(/TCS: SELL 10, trigger price 3400, order price 3366/.test(g.body) && /SBIN: SELL 5, trigger price 800, order price 792/.test(g.body) && !/INFY/.test(g.body), "the GTT list has the sell stops only, and gives a limit just under a stop-market trigger");
  ok(/No stop orders/.test(B.exportAs([B.normalize({ sym: "A", side: "BUY", qty: 1, type: "LIMIT", price: 10 })], { kind: "kitegtt" }).body), "no stops in the basket gives a clear message, not an empty file");
  ok(B.FORMATS.kitegtt && /cannot take GTT/.test(B.FORMATS.kitegtt.note), "the format says plainly that Kite takes GTT by hand");
}
console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
