// Offline checks: Telegram messages are short, tabled and HTML-safe.
import { esc, fmtPrice, fmtPct, table, sharpMovesMessage, endOfDayMessage, newsMessage, TG_LIMIT } from "../public/tg-format.mjs";

let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };

ok(esc("M&M <x> y>z") === "M&amp;M &lt;x&gt; y&gt;z", "esc escapes &, < and >");
ok(fmtPrice(3300.4) === "3,300" && fmtPrice(86.384) === "86.38" && fmtPrice(null) === "-", "prices: no decimals from 1,000, two below, dash when missing");
ok(fmtPct(5.25) === "+5.3%" && fmtPct(-2) === "-2.0%" && fmtPct(null) === "-", "percent has a sign and one decimal");

const t = table([{ h: "Stock", a: "l" }, { h: "Day", a: "r" }], [["TCS", "+5.2%"], ["M&M", "-1.0%"]]);
ok(t.startsWith("<pre>") && t.endsWith("</pre>"), "table is a <pre> block");
const lines = t.replace(/<\/?pre>/g, "").replace(/&amp;/g, "&").split("\n");
ok(lines.length === 3 && lines[0].indexOf("Day") + 3 === lines[1].indexOf("+5.2%") + 5 && lines[1].indexOf("+5.2%") + 5 === lines[2].indexOf("-1.0%") + 5, "right-aligned numbers line up in their column");
ok(t.includes("M&amp;M"), "table cells are escaped");

const sm = sharpMovesMessage({ at: Date.UTC(2026, 11, 19, 6, 0), moves: [
  { s: "TCS", chp: -6.2, five: -2.1, price: 3300, mine: true },
  { s: "ADANIENT", chp: 7.5, five: 1.2, price: 2800, mine: false },
] , site: "https://x.example/" });
ok(sm.startsWith("⚡ <b>Sharp moves</b>"), "sharp moves has a heading");
ok(sm.indexOf("Your stocks") < sm.indexOf("Market"), "your stocks come before the market");
ok(sm.includes("-6.2%") && sm.includes("3,300"), "day move and price are shown");
ok(sm.includes("not advice") && sm.includes("https://x.example"), "footer says it is not advice and links the site");
ok(sharpMovesMessage({ moves: [] }) === "", "no moves gives an empty message");

const eod = endOfDayMessage({ dateText: "Fri 19 Dec", gainers: [{ s: "AAA", chp: 9, price: 120 }], losers: [{ s: "BBB", chp: -4, price: 50 }],
  reversals: [{ s: "CCC", side: "bull", sc: 40, price: 300 }], holdings: [{ s: "TCS", chp: 1.1, price: 3300 }] });
ok(eod.includes("Top gainers") && eod.includes("Top losers") && eod.includes("Reversal signals"), "end of day has movers and reversals");
ok(eod.includes("bullish"), "reversal side is written in words");
ok(endOfDayMessage({}) === "", "nothing to report gives an empty end-of-day message");

const nm = newsMessage({ dateText: "Fri", items: [
  { s: "TCS", title: "TCS wins deal <big>", src: "ET" }, { s: "TCS", title: "Second", src: "Mint" }, { s: "TCS", title: "Third", src: "BS" },
  { s: "INFY", title: "A".repeat(200), src: "" },
] });
ok(nm.includes("&lt;big&gt;"), "headlines are escaped");
ok(!nm.includes("Third"), "at most two headlines per stock");
ok(nm.split("\n").filter((l) => l.includes("…")).length === 1, "long headlines are shortened");
ok(newsMessage({ items: [] }) === "", "no news gives an empty message");

const huge = sharpMovesMessage({ at: Date.now(), moves: Array.from({ length: 8 }, (_, i) => ({ s: "S" + i + "x".repeat(900), chp: 5, five: 1, price: 1, mine: true })) });
ok(huge.length <= TG_LIMIT + 40, "long messages are cut to fit Telegram");

console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
