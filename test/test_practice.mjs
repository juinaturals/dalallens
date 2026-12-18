// Offline checks for the practice account ledger (paper trades, realised P&L, tags, equity curve).
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
let fails = 0;
const check = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const near = (a, b) => Math.abs(a - b) < 1e-6;
const s = { console, Math, Date, JSON, Array, Number, String, Object, Set, isFinite, Promise, Error, document: { addEventListener() {} }, localStorage: {}, fetch() {}, TABS: [], ICON: {}, tab: "Screener", render() {}, nav() {}, $: () => ({}), setTimeout() {} };
s.window = s; vm.createContext(s);
vm.runInContext(readFileSync(join(here, "../public/tools.js"), "utf8"), s);
const P = s.DLKit.practice;
const T = (st, t) => P.practiceTrade(st, t);

let st = P.newPractice(100000);
let r = T(st, { s: "tcs", side: "buy", q: 10, price: 1000, tags: "Breakout, trend" });
check(r.ok && near(r.state.cash, 90000) && r.state.lots.TCS.q === 10 && r.state.lots.TCS.avg === 1000, "buy reduces cash and sets the average cost");
check(st.cash === 100000 && Object.keys(st.lots).length === 0, "the input state is not changed");
check(r.trade.tags.join() === "breakout,trend", "tags are trimmed and lower-cased");
st = r.state;
r = T(st, { s: "TCS", side: "buy", q: 10, price: 1200 });
check(r.ok && near(r.state.lots.TCS.avg, 1100) && r.state.lots.TCS.q === 20, "second buy averages the cost (1,100)");
st = r.state;
check(!T(st, { s: "TCS", side: "buy", q: 100, price: 1000 }).ok, "buy refused when practice cash is short");
r = T(st, { s: "TCS", side: "sell", q: 5, price: 1300, tags: "stop hit", note: "trail" });
check(r.ok && near(r.trade.realised, (1300 - 1100) * 5), "sell realises (price minus average cost) times quantity");
check(near(r.state.cash, st.cash + 5 * 1300), "sell adds the proceeds to cash");
st = r.state;
check(!T(st, { s: "TCS", side: "sell", q: 50, price: 1300 }).ok, "cannot sell more than held");
check(!T(st, { s: "INFY", side: "sell", q: 1, price: 100 }).ok, "cannot sell a stock not held");
check(!T(st, { s: "TCS", side: "buy", q: 1.5, price: 100 }).ok, "quantity must be a whole number");
check(!T(st, { s: "TCS", side: "buy", q: 1, price: 0 }).ok, "price must be above zero");
r = T(st, { s: "TCS", side: "sell", q: 15, price: 1000, tags: ["stop hit"] });
check(r.ok && !r.state.lots.TCS, "selling everything removes the holding");
st = r.state;
r = T(st, { s: "INFY", side: "buy", q: 10, price: 500, tags: "breakout" });
st = r.state;
r = T(st, { s: "INFY", side: "sell", q: 10, price: 450, tags: "breakout" });
st = r.state;

const stats = P.practiceStats(st, { INFY: 460 });
check(stats.closed === 3, "three closed (sell) trades counted");
check(near(stats.realised, 1000 - 1500 - 500), "realised P&L adds every closed trade (+1,000, -1,500, -500)");
check(near(stats.winRate, 100 / 3 * 1), "win rate is wins divided by closed trades");
check(stats.avgGain === 1000 && near(stats.avgLoss, -1000), "average gain uses winners only; average loss uses losers only (-1,000)");
const bo = stats.tags.find(t => t.tag === "breakout");
check(bo && bo.trades === 1 && near(bo.realised, -500), "tag results are counted per tag");
check(stats.holdings.length === 0 && near(stats.equity, stats.cash), "with no holdings, equity is cash");
check(near(stats.returnPct, (stats.equity - 100000) / 100000 * 100), "return is measured against starting capital");

let open = T(P.newPractice(100000), { s: "HDFCBANK", side: "buy", q: 10, price: 1500 }).state;
const marked = P.practiceStats(open, { HDFCBANK: 1600 });
check(near(marked.equity, 85000 + 16000), "open holdings are marked at the latest price");
check(near(P.practiceStats(open, {}).equity, 85000 + 15000), "without a price, open holdings are marked at cost");

const curve = P.practiceCurve(st);
check(curve[0].equity === 100000 && curve.length === st.trades.length + 1, "equity curve starts at capital and has one point per trade");
check(near(curve[curve.length - 1].equity, stats.equity), "the last point of the curve matches the final equity");

const back = JSON.parse(JSON.stringify(st));
check(s.DLKit.BACKUP_KEYS.includes("dl_practice"), "practice account is included in backup");

console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
process.exit(fails ? 1 : 0);
