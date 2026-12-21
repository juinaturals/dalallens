// Offline checks: institutional and surveillance parsers (public/inst-parse.mjs) and exit-risk logic (public/surv-core.js).
import { readFileSync } from "node:fs";
import vm from "node:vm";
import * as P from "../public/inst-parse.mjs";
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const mod = { exports: {} };
vm.runInNewContext(readFileSync(new URL("../public/surv-core.js", import.meta.url), "utf8"), { module: mod, console });
const S = mod.exports;

// dates
ok(P.isoDate("19-Dec-2026") === "2026-12-19" && P.isoDate("19-12-2026") === "2026-12-19" && P.isoDate("2026-12-19T10:00") === "2026-12-19" && P.isoDate("junk") === "", "dates in NSE's formats become ISO dates");

// bulk / block CSV, with NSE's padded headers and a quoted name containing a comma
const csv = 'Date ,Symbol ,Security Name ,Client Name ,Buy/Sell ,Quantity Traded ,Trade Price / Wght. Avg. Price ,Remarks\n' +
  '19-DEC-2026,ABC,"ABC Ltd, India",XYZ FUND,BUY,"1,20,000",245.5,-\n19-DEC-2026,DEF,DEF Ltd,Some Client,SELL,50000,10.1,-\n19-DEC-2026,,Bad,Row,BUY,1,1,-\nTotal,,,,,,,\n';
const d = P.parseDealsCsv(csv, "bulk");
ok(d.rows.length === 2 && d.dropped === 2, "deals CSV: two good rows, two dropped (not guessed)");
ok(d.rows[0].qty === 120000 && d.rows[0].side === "BUY" && d.rows[0].name === "ABC Ltd, India" && d.rows[0].date === "2026-12-19", "deals CSV: quantity with Indian commas, quoted name and date are read");
ok(P.parseDealsCsv("a,b\n1,2", "bulk").error !== "", "a CSV without the expected columns gives a plain error");
const dj = P.parseDealsJson({ BULK_DEALS_DATA: [{ date: "19-Dec-2026", symbol: "ABC", clientName: "X", buySell: "SELL", qty: "100", watp: "50" }], BLOCK_DEALS_DATA: [{ date: "19-Dec-2026", symbol: "DEF", clientName: "Y", buySell: "BUY", qty: 5, watp: 9 }] });
ok(dj.rows.length === 2 && dj.rows[1].kind === "block", "deals JSON: bulk and block read");

// FII / DII
const fl = P.parseFiiDii([{ category: "DII **", date: "19-Dec-2026", buyValue: "10,000.5", sellValue: "9,000.0", netValue: "1,000.5" }, { category: "FII/FPI *", date: "19-Dec-2026", buyValue: "8000", sellValue: "9500", netValue: "-1,500" }]);
ok(fl.rows.length === 1 && fl.rows[0].fii.net === -1500 && fl.rows[0].dii.net === 1000.5, "FII/DII pair is read into one day");
let hist = [];
for (let i = 0; i < 7; i++) hist = P.mergeFlows(hist, [{ date: "2026-12-" + String(10 + i).padStart(2, "0"), fii: { net: -100 }, dii: { net: 50 } }]);
hist = P.mergeFlows(hist, [{ date: "2026-12-16", fii: { net: -300 }, dii: { net: 50 } }]);
ok(hist.length === 7 && hist[6].fii.net === -300, "merging flows: same date is replaced, not duplicated");
const fs = P.flowSummary(hist);
ok(fs.fii5 === -100 * 4 - 300 && fs.fiiStreak.days === 7 && fs.fiiStreak.dir === "selling" && fs.diiStreak.dir === "buying", "flow summary: 5-day total and selling streak");

// insider
const pit = P.parsePit({ data: [{ symbol: "ABC", company: "ABC Ltd", acqName: "A Promoter", personCategory: "Promoters", secAcq: "5000", secVal: "2500000", tdpTransactionType: "Sell", acqMode: "Market Sale", date: "18-Dec-2026" }, { symbol: "ABC", secAcq: "0", date: "18-Dec-2026" }] });
ok(pit.rows.length === 1 && pit.rows[0].type === "SELL" && pit.dropped === 1, "insider: a sale is read, a row with no quantity is dropped");

// surveillance
const asm = P.parseSurvList({ longterm: { data: [{ symbol: "AAA", asmStage: "II" }] }, shortterm: { data: [{ symbol: "BBB", stage: "I" }] } }, "asm");
ok(asm.map.AAA.list === "long" && asm.map.BBB.list === "short" && asm.count === 2, "ASM: long and short lists are told apart by where they sit");
ok(P.parseSurvList({ data: [{ Symbol: "CCC", "GSM Stage": "Stage III" }] }, "gsm").map.CCC.stage === "III", "GSM: the stage is read from whatever field names it");
const bh = "SYMBOL, SERIES, CLOSE_PRICE\nAAA, EQ, 1\nBBB, BE, 2\nCCC, BZ, 3\nDDD, EQ, 4\nDDD, BE, 4\n";
const sf = P.seriesFlags(bh);
ok(sf.BBB === "BE" && sf.CCC === "BZ" && !("DDD" in sf) && !("AAA" in sf), "series flags: BE and BZ found; a stock that also trades EQ is not flagged");
ok(P.parsePledge([{ symbol: "AAA", percPromoterSharesPledged: "42.5" }]).map.AAA.pct === 42.5, "pledge percentage is found by name");

// activity for a holding
const act = P.activity("ABC", { deals: d.rows.map((x) => ({ ...x, date: "2026-12-18" })), insider: pit.rows, pledge: { ABC: { pct: 30 } } }, 30, "2026-12-20");
ok(act.lines.length === 3 && act.flags.insiderSell && act.flags.pledgeHigh && !act.flags.dealSell, "activity: a net-buying deal, insider selling and a 30% pledge are summarised, and only the last two are flagged");
ok(P.activity("ZZZ", { deals: [], insider: [] }, 30, "2026-12-20").lines.length === 0, "activity: nothing to say when nothing happened");

// circuits
const run = [100]; for (let i = 0; i < 20; i++) run.push(run.at(-1) * (i % 2 ? 1.01 : 0.995));
for (let i = 0; i < 3; i++) run.push(run.at(-1) * 0.95);
const cs = S.circuitStats(run);
ok(cs.band === 5 && cs.lowerStreak === 3 && cs.upperStreak === 0, "circuit stats: a 5% band and three lower-circuit closes in a row");
ok(S.circuitStats(run.slice(0, 18)).band === null, "circuit stats: a normal stock has no inferred band");

// exit assessment
ok(S.daysToExit(1e6, 1, 0.1) === 1 && S.daysToExit(1e7, 1, 0.1) === 10, "days to exit: ₹10 lakh of a ₹1 crore-a-day stock is 1 day at 10%; ₹1 crore is 10 days");
let a = S.assess({ sym: "AAA", value: 5e7, tov: 1, surv: {}, circuit: cs });
ok(a.level === "high" && a.flags.some((f) => f.kind === "lock") && a.flags.some((f) => f.kind === "liquidity" && f.level === "high"), "locked at the lower circuit and 50 days to exit is high risk");
a = S.assess({ sym: "BBB", value: 1e5, tov: 80, surv: { gsm: { BBB: { stage: "IV" } } } });
ok(a.level === "high" && /GSM/.test(a.flags[0].text), "a GSM stock is high risk even when it is liquid");
a = S.assess({ sym: "CCC", value: 1e5, tov: 80, surv: { asm: { CCC: { stage: "I", list: "short" } }, series: { CCC: "BE" } } });
ok(a.level === "medium", "ASM stage I plus BE series is medium");
a = S.assess({ sym: "DDD", value: 1e5, tov: 80, surv: {} });
ok(a.level === "low" && a.flags.length === 0, "a liquid stock with no flags is low risk");
a = S.assess({ sym: "EEE", value: 1e5, tov: null, surv: {} });
ok(a.level === "unknown", "no traded-value data is reported as unknown, not as safe");
ok(S.buyWarning(S.assess({ sym: "BBB", value: 1, tov: 80, surv: { gsm: { BBB: {} } } })) !== "" && S.buyWarning(S.assess({ sym: "D", value: 1e5, tov: 80, surv: {} })) === "", "buy warning only for high-risk flags");
ok(!S.priceBandCheck(120, 100, 10).ok && S.priceBandCheck(105, 100, 10).ok && S.priceBandCheck(105, 100, null).ok, "a limit price outside the band is caught; no band means no complaint");

// delivery %
{
  const dates = Array.from({ length: 20 }, (_, i) => "2026-12-" + String(i + 1).padStart(2, "0"));
  const d = { dates, rows: { HIGH: [...Array(19).fill(40), 70], LOW: [...Array(19).fill(60), 30], FLAT: [...Array(19).fill(50), 52], SHORT: [50, 60, 70], GAPS: [...Array(10).fill(null), ...Array(9).fill(45), 80] } };
  ok(P.delivery("HIGH", d).avg === 40 && P.delivery("HIGH", d).diff === 30 && P.delivery("HIGH", d).date === "2026-12-20", "delivery: latest against the average of the days before it");
  ok(P.delivery("SHORT", d) === null && P.delivery("NONE", d) === null && P.delivery("HIGH", null) === null, "delivery: under a week of history, an unknown stock or no file says nothing");
  ok(P.delivery("GAPS", d).n === 10 && P.delivery("GAPS", d).avg === 45, "delivery: missing days are ignored, not counted as zero");
  ok(P.activity("HIGH", { deliv: d }, 30, "2026-12-21").lines.some((l) => /Delivery was high/.test(l)), "high delivery shows as a line on the stock");
  ok(P.activity("LOW", { deliv: d }, 30, "2026-12-21").lines.some((l) => /Delivery was low/.test(l)), "low delivery shows as a line on the stock");
  ok(P.activity("FLAT", { deliv: d }, 30, "2026-12-21").lines.length === 0, "an ordinary day adds no line");
  ok(!/buy|sell|bullish|bearish/i.test(P.activity("HIGH", { deliv: d }, 30, "2026-12-21").lines.join(" ")), "the delivery line states a fact and gives no buy or sell view");
}
console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
