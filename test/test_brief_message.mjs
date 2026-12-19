import { briefMessage } from "../public/alerts-core.mjs";
let bad = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) bad++; };
const patterns = { asof: Date.UTC(2026, 11, 15) / 1000, rows: [
  { s: "TCS", px: 3300, l: [{ n: "Double bottom", d: 1, c: true, tr: 3200, tg: 3400, st: 3100 }], c: [] },
  { s: "INFY", px: 1500.5, l: [{ n: "Head and shoulders", d: -1, c: false, tr: 1480, tg: 1400, st: 1560 }], c: ["Doji"] },
  { s: "OTHER", px: 10, l: [{ n: "Rising wedge", d: -1, c: true, tr: 9, tg: 8, st: 11 }], c: [] }] };
const calendar = [{ s: "INFY", d: "2026-12-22" }, { s: "TCS", d: "2027-01-11" }, { s: "OTHER", d: "2026-12-21" }];
const base = { syms: ["TCS", "INFY"], patterns, calendar, todayISO: "2026-12-19", dateText: "Saturday, 19 December", site: "https://x.example" };
const t = briefMessage(base);
ok(t.startsWith("☀️ DalalLens morning brief"), "message has the brief heading");
ok(t.includes("TCS") && t.includes("INFY") && !t.includes("OTHER"), "only your holdings appear");
ok(t.indexOf("TCS") < t.indexOf("INFY"), "stocks whose pattern already broke its trigger come first");
ok(t.includes("INFY: ") && /Results in the next 7 days:\n• INFY/.test(t) && !t.includes("TCS: Sun") && !t.includes("11 Jan"), "only results within 7 days are listed");
ok(t.includes("₹3300") && t.includes("₹1501"), "prices are formatted without decimals above 1000");
ok(t.includes("older than usual") === false, "a recent scan has no stale note");
ok(briefMessage({ ...base, todayISO: "2026-12-30", calendar: [] }).includes("older than usual"), "an old scan says so");
ok(briefMessage({ ...base, syms: ["NONE"] }) === "", "nothing to report gives an empty message");
ok(briefMessage({ ...base, syms: [] }) === "" && briefMessage({ ...base, patterns: null, calendar: null }) === "", "missing data gives an empty message, not an error");
ok(t.length < 4000, "message fits Telegram's limit");
process.exit(bad ? 1 : 0);
