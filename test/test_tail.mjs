// Offline checks: the daily price tail (scripts/lib/tail.mjs) and the delivery table (scripts/fetch_bhav_daily.mjs).
import { parseBhav, parseIndexClose, makeTail, extend, extendIndex, dateToDay, dayToDate, isoFrom } from "../scripts/lib/tail.mjs";
import { buildDeliv, bhavUrl } from "../scripts/fetch_bhav_daily.mjs";
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };

const csv = (date, rows) => "SYMBOL, SERIES, DATE1, PREV_CLOSE, OPEN_PRICE, HIGH_PRICE, LOW_PRICE, LAST_PRICE, CLOSE_PRICE, AVG_PRICE, TTL_TRD_QNTY, TURNOVER_LACS, NO_OF_TRADES, DELIV_QTY, DELIV_PER\n" +
  rows.map((r) => `${r[0]}, ${r[1]}, ${date}, ${r[2]}, ${r[3]}, ${r[4]}, ${r[5]}, ${r[6]}, ${r[6]}, ${r[6]}, ${r[7]}, 10, 100, ${r[8]}, ${r[9]}`).join("\n");
const b = parseBhav(csv("18-Dec-2026", [["TCS", "EQ", 3500, 3510, 3550, 3490, 3540, 1000000, 600000, 60.0], ["TCS", "BE", 1, 1, 1, 1, 1, 5, 5, 100], ["XYZ", "BE", 100, 101, 103, 99, 102, 5000, 4000, " - "], ["JUNK", "N1", 10, 10, 10, 10, 10, 1, 1, 1], ["NEG", "EQ", 10, 10, 10, 10, 0, 1, 1, 1]]));
ok(b && b.date === "2026-12-18" && b.rows.length === 2, "bhavcopy: EQ and BE rows kept; other series and a zero close dropped");
ok(b.rows.find((r) => r[0] === "TCS")[1] === "EQ" && b.rows.find((r) => r[0] === "TCS")[9] === 60, "when a symbol has EQ and BE rows, EQ wins; delivery % is read");
ok(b.rows.find((r) => r[0] === "XYZ")[9] === null, "a dash for delivery % becomes null, not zero");
ok(parseBhav("") === null && parseBhav("A,B\n1,2") === null && parseBhav("<html>Access Denied</html>") === null, "an error page or empty answer is refused, not parsed");
ok(isoFrom("18-Dec-2026") === "2026-12-18" && isoFrom("18-12-2026") === "2026-12-18" && isoFrom("x") === "", "dates are read in NSE's formats");
ok(parseIndexClose("Index Name,Index Date,Open Index Value,High Index Value,Low Index Value,Closing Index Value\nNifty Bank,18-12-2026,1,1,1,9\nNifty 50,18-12-2026,24000,24100,23900,24050.5\n").join() === "24000,24100,23900,24050.5", "Nifty 50 row is found among the indices");
ok(bhavUrl("2026-12-18").endsWith("sec_bhavdata_full_18122026.csv"), "the file name uses DDMMYYYY");

// joining onto packed bars
const D = 86400, tod = 13500;
const packed = [0, 1, 2].map((i) => ({ d: (dateToDay("2026-09-07") + i) * D + tod, o: 100, h: 101, l: 99, c: 100 + i, v: 1000 }));   // ends 2026-09-09 at 102
const mkDay = (date, rows, nifty) => ({ date, rows, idx: nifty ? { nifty } : null });
let tail = makeTail([mkDay("2026-09-10", [["AAA", "EQ", 102, 102, 104, 101, 103, 2000, 1000, 50]], [1, 2, 3, 24000]), mkDay("2026-09-11", [["AAA", "EQ", 103, 103, 106, 102, 105, 1500, 800, 53]], [1, 2, 3, 24100])]);
let ext = extend("AAA", packed, tail);
ok(ext.length === 5 && ext[3].c === 103 && ext[4].c === 105 && dayToDate(Math.floor(ext[4].d / D)) === "2026-09-11", "new sessions are appended after the last packed bar");
ok(ext[0].c === 100 && ext[2].c === 102 && packed.length === 3, "normal days leave earlier bars alone, and the input is not changed");
ok(ext[4].d % D === tod, "appended bars keep the packed bars' time of day");
ok(extend("ZZZ", packed, tail) === packed, "a stock with no later sessions comes back unchanged");
ok(extend("AAA", ext, tail).length === 5, "sessions already inside the packed history are not added twice");

// a 1:2 split: NSE's PREV_CLOSE halves, earlier bars are scaled to match
tail = makeTail([mkDay("2026-09-10", [["AAA", "EQ", 102, 102, 104, 101, 103, 2000, 1, 1]]), mkDay("2026-09-11", [["AAA", "EQ", 51.5, 52, 53, 51, 52.5, 4000, 1, 1]])]);
ext = extend("AAA", packed, tail);
ok(Math.abs(ext[2].c - 51) < 1e-9 && Math.abs(ext[3].c - 51.5) < 1e-9 && Math.abs(ext[4].c - 52.5) < 1e-9, "a split on the second day halves every earlier bar, so there is no fake crash");
ok(ext[2].v === 2000 && ext[3].v === 4000, "volume is scaled the other way");
// a dividend-sized gap (1%) is not a split
tail = makeTail([mkDay("2026-09-10", [["AAA", "EQ", 101, 101, 104, 101, 103, 2000, 1, 1]])]);
ok(extend("AAA", packed, tail)[2].c === 102, "a 1% difference in previous close is a dividend, not a split");
// a split that happened after the packed data was fetched, on the very first new session
tail = makeTail([mkDay("2026-09-10", [["AAA", "EQ", 51, 51, 52, 50, 51.5, 3000, 1, 1]])]);
ok(Math.abs(extend("AAA", packed, tail)[0].c - 50) < 1e-9, "a split on the first new session scales the whole packed history");
// index
ext = extendIndex(packed, makeTail([mkDay("2026-09-10", [], [1, 2, 3, 24000]), mkDay("2026-09-11", [], [1, 2, 3, 24100])]));
ok(ext.length === 5 && ext[4].c === 24100, "the Nifty series is extended from the index closes");

// delivery table
const days = Array.from({ length: 25 }, (_, i) => mkDay(dayToDate(dateToDay("2026-11-01") + i), [["AAA", "EQ", 1, 1, 1, 1, 1, 1, 1, 40 + i], ["BBB", "EQ", 1, 1, 1, 1, 1, 1, 1, null]]));
const dv = buildDeliv(days);
ok(dv.dates.length === 20 && dv.rows.AAA.length === 20 && dv.rows.AAA[19] === 64 && !dv.rows.BBB, "delivery table keeps the last 20 sessions, and skips stocks with no delivery figure");
console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
