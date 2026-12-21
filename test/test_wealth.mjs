// Offline checks: whole-wealth maths (public/wealth-core.js) and the AMFI parser (public/amfi.mjs).
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { parseAmfi, searchAmfi } from "../public/amfi.mjs";
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const mod = { exports: {} };
vm.runInNewContext(readFileSync(new URL("../public/wealth-core.js", import.meta.url), "utf8"), { module: mod, console });
const W = mod.exports;

// classification
ok(W.classify({ type: "stock", sym: "TCS" }) === "equity", "a stock is equity");
ok(W.classify({ type: "etf", sym: "GOLDBEES" }) === "gold" && W.classify({ type: "etf", sym: "LIQUIDBEES", name: "Nippon Liquid ETF" }) === "cash", "gold and liquid ETFs are told apart from equity ETFs");
ok(W.classify({ type: "mf", name: "HDFC Liquid Fund - Direct - Growth" }) === "cash" && W.classify({ type: "mf", name: "ICICI Prudential Gilt Fund" }) === "debt" && W.classify({ type: "mf", name: "SBI Equity Hybrid Fund" }) === "hybrid" && W.classify({ type: "mf", name: "UTI Nifty 50 Index Fund" }) === "equity", "mutual funds are classed from their names");
ok(W.classify({ type: "mf", name: "Edelweiss Arbitrage Fund" }) === "debt", "arbitrage funds are treated as debt-like");
ok(W.classify({ type: "mf", name: "Some Liquid Fund", cls: "equity" }) === "equity", "the person's own class always wins");
ok(W.value({ units: 10, px: 5 }, null) === 50 && W.value({ units: 10 }, 7) === 70 && W.value({ units: 10 }, null) === null, "value uses the live price, then the manual price, and is null without either");

// household summary
const pfs = [{ id: "self", name: "Self" }, { id: "spouse", name: "Spouse" }];
const A = [
  { id: "1", pf: "self", type: "stock", sym: "TCS", name: "TCS", units: 10, cost: 3000, sector: "IT" },
  { id: "2", pf: "spouse", type: "stock", sym: "TCS", name: "TCS", units: 10, cost: 3500, sector: "IT" },
  { id: "3", pf: "self", type: "mf", code: "100", name: "XYZ Hybrid Fund", units: 100, cost: 40 },
  { id: "4", pf: "spouse", type: "gold", name: "Gold coins", units: 50, cost: 5000, px: 6000 },
  { id: "5", pf: "self", type: "debt", name: "PPF", units: 1, cost: 200000, px: 200000 },
  { id: "6", pf: "self", type: "mf", code: "200", name: "No price fund", units: 5 },
];
const prices = { 1: 4000, 2: 4000, 3: 50 };
const S = W.summarize(A, prices, pfs);
ok(S.total === 40000 + 40000 + 5000 + 300000 + 200000, "total counts every priced holding across portfolios");
ok(S.unpriced.length === 1 && S.unpriced[0].id === "6", "a holding with no price is reported, not counted as zero");
const tcs = S.holdings.find((h) => h.sym === "TCS");
ok(tcs && tcs.val === 80000 && Object.keys(tcs.pfs).length === 2, "the same stock in two portfolios is one household holding");
const eq = S.byClass.find((c) => c.cls === "equity").val, db = S.byClass.find((c) => c.cls === "debt").val;
ok(eq === 80000 + 5000 * 0.65 && db === 200000 + 5000 * 0.35, "a hybrid fund is split 65/35 between equity and debt");
ok(Math.abs(S.byClass.reduce((t, c) => t + c.w, 0) - 100) < 1e-9, "class weights add up to 100%");
ok(S.byPortfolio.find((p) => p.id === "spouse").val === 40000 + 300000, "totals by portfolio");

// concentration
const ck = W.checks(S, { targets: { equity: 60, debt: 20, gold: 10, cash: 10, other: 0 } });
ok(ck.some((c) => c.kind === "unpriced"), "unpriced holdings are flagged");
const big = W.summarize([{ id: "a", pf: "self", type: "stock", sym: "AAA", name: "AAA", units: 1, sector: "IT" }, { id: "b", pf: "spouse", type: "stock", sym: "AAA", name: "AAA", units: 1, sector: "IT" }, { id: "c", pf: "self", type: "debt", name: "FD", units: 1, px: 600 }], { a: 300, b: 300 }, pfs);
const ck2 = W.checks(big, {});
ok(ck2.some((c) => c.kind === "stock" && /2 portfolios/.test(c.text)), "one stock split between two portfolios is flagged as one household exposure");
ok(ck2.some((c) => c.kind === "sector"), "sector concentration through direct stocks is flagged");
ok(W.checks({ total: 0, holdings: [], byClass: [], byPortfolio: [], unpriced: [] }, {}).length === 0, "an empty household gives no warnings");

// rebalance
const T = { equity: 50, debt: 30, gold: 10, cash: 10, other: 0 };
let r = W.rebalance(S, { equity: 50, debt: 30, gold: 10, cash: 5, other: 0 }, {});
ok(!r.ok && /100%/.test(r.error), "targets that do not add to 100% are refused");
r = W.rebalance(S, T, { mode: "full" });
ok(r.ok && Math.abs(r.moves.reduce((t, m) => t + m.amount, 0)) <= 5, "a full rebalance moves money between classes, net about zero");
ok(r.moves.find((m) => m.cls === "debt").amount < 0 && r.picks.some((p) => p.side === "SELL" && p.cls === "debt"), "an over-weight class is sold down, using its own holdings");
ok(r.picks.some((p) => p.cls === "cash" && p.side === "BUY" && /Choose/.test(p.note || "")), "an empty under-weight class tells you to choose an instrument");
r = W.rebalance(S, T, { mode: "buy", money: 100000 });
ok(r.ok && r.moves.every((m) => m.amount >= 0) && r.moves.reduce((t, m) => t + m.amount, 0) <= 100000, "new-money mode never sells and spends no more than the money");
ok(!r.picks.some((p) => p.side === "SELL"), "new-money mode produces no sell picks");

// AMFI
const txt = "Scheme Code;ISIN Div Payout/ ISIN Growth;ISIN Div Reinvestment;Scheme Name;Net Asset Value;Date\n\nOpen Ended Schemes(Equity Scheme - Large Cap Fund)\n\nAxis Mutual Fund\n\n120465;INF846K01DP8;-;Axis Bluechip Fund - Direct Plan - Growth;56.78;19-Dec-2026\n120466;INF846K01EW2;-;Axis Bluechip Fund - Regular Plan - IDCW;20.1;19-Dec-2026\n99999;-;-;Broken row;N.A.;19-Dec-2026\n";
const am = parseAmfi(txt);
ok(am.length === 2 && am[0].nav === 56.78 && am[0].date === "2026-12-19" && /Large Cap/.test(am[0].cat), "AMFI file: rows read with the category line above them, bad NAV dropped");
ok(searchAmfi(am, "axis bluechip")[0].code === "120465" && searchAmfi(am, "bluechip direct")[0].code === "120465" && searchAmfi(am, "zz").length === 0, "fund search ranks Direct Growth first and needs every word");

// Kite / INDmoney holdings: exchange-traded funds are not ordinary equity, and a company with GOLD in its name is not gold
ok(W.classify({ type: "stock", sym: "GOLDBEES" }) === "gold" && W.classify({ type: "stock", sym: "SILVERBEES" }) === "gold" && W.classify({ type: "stock", sym: "SGBMAR30" }) === "gold", "gold ETFs held as shares in Kite count as gold");
ok(W.classify({ type: "stock", sym: "LIQUIDBEES" }) === "cash" && W.classify({ type: "stock", sym: "LTGILTBEES" }) === "debt" && W.classify({ type: "stock", sym: "NIFTYBEES" }) === "equity", "liquid, gilt and index ETFs are cash, debt and equity");
ok(W.classify({ type: "stock", sym: "GOLDIAM" }) === "equity" && W.classify({ type: "stock", sym: "GOLDSTAR" }) === "equity" && W.etfInfo("GOLDTECH") === null && W.etfInfo("TCS") === null, "GOLDIAM, GOLDSTAR and GOLDTECH are ordinary companies");
ok(W.etfInfo("NIFTYBEES.NS").cls === "equity" && W.etfInfo("") === null, "symbols with .NS are read; blank is not an ETF");

// fund file import
const zer = "Symbol,ISIN,Quantity Available,Quantity Long Term,Average Price,Previous Closing Price,Unrealized P&L\nParag Parikh Flexi Cap Fund - Direct Plan - Growth,INF879O01027,1200.55,1200.55,62.1,81.4,23000\nGOLDBEES,INF204KB17I5,100,100,60,75,1500\nTCS,INE467B01029,10,10,3000,3500,5000\nQuant Small Cap Fund Direct Growth,INF966L01689,\"1,500.5\",0,210,250,5000\n";
let ff = W.parseFundCsv(zer);
ok(ff.rows.length === 2 && ff.skippedEtf === 1, "Zerodha file: two funds read; the ETF is skipped; the share is ignored");
ok(ff.rows[0].units === 1200.55 && ff.rows[0].avg === 62.1 && ff.rows[1].units === 1500.5, "units, average NAV and thousands separators are read");
const ind = "Scheme Name,ISIN,Units,Invested Amount,Current Value\nHDFC Mid-Cap Opportunities Fund Direct Growth,INF179K01XQ0,50,\"10,000\",15000\n";
ff = W.parseFundCsv(ind);
ok(ff.rows.length === 1 && ff.rows[0].avg === 200, "an export with only invested amount gives average NAV = invested / units");
ok(W.parseFundCsv("hello\nworld").error !== "" && W.parseFundCsv("").rows.length === 0, "a file that is not a holdings export gives a clear message, not a crash");
const am2 = parseAmfi("Open Ended Schemes(Equity Scheme - Large Cap Fund)\n\nAxis Mutual Fund\n\n120465;INF846K01DP8;INF846K01DQ6;Axis Bluechip Fund - Direct Plan - Growth;56.78;19-Dec-2026\n");
ok(am2[0].isin === "INF846K01DP8" && am2[0].isin2 === "INF846K01DQ6", "AMFI rows keep both ISINs so a reinvestment-plan unit still matches");
console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
