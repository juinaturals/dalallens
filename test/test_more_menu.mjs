// Offline checks: the More menu lists every tab that is not on the bar, including tabs added by modules at load time.
import { readFileSync } from "node:fs";
import vm from "node:vm";

let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");

// moreTabs must be a single line in index.html so it can be read here without a browser.
const line = html.split("\n").find(l => l.startsWith("function moreTabs()"));
ok(!!line, "moreTabs is defined in index.html");
const PRI = ["Pulse", "Portfolio", "Ideas", "My Analysis", "Stocks", "Reversals", "News"];
const PM = ["Pulse", "Portfolio", "Ideas", "My Analysis", "Stocks"];
const EXTRA = ["Alerts", "Builder", "All NSE", "Company", "Upcoming", "Charts", "Screener", "Signals", "Sectors", "Compare"];
// Tabs that modules push after the page's own tab lists are built (see planner.js, newsdesk.js, buildplan.js).
const LOADED = ["Plan", "News Impact", "Build plan"];

function run(small, tabs) {
  const ctx = { PRI, PM, TABS: tabs.slice(), small: () => small, EXTRA };
  vm.createContext(ctx);
  vm.runInContext(line + "\nthis.out = moreTabs();", ctx);
  return ctx.out;
}

const tabs = [...new Set([...PRI, ...EXTRA, ...LOADED])];

const desk = run(false, tabs);
ok(PRI.every(t => !desk.includes(t)), "desktop: tabs on the bar are not repeated in More");
ok(EXTRA.every(t => desk.includes(t)), "desktop: every built-in tab is in More");
ok(LOADED.every(t => desk.includes(t)), "desktop: tabs added by modules (Plan, News Impact, Build plan) are in More");

const phone = run(true, tabs);
ok(PM.every(t => !phone.includes(t)), "phone: the 5 bar tabs are not repeated in More");
ok(["Reversals", "News"].every(t => phone.includes(t)), "phone: Reversals and News are reachable from More");
ok(EXTRA.every(t => phone.includes(t)) && LOADED.every(t => phone.includes(t)), "phone: built-in and module tabs are all in More");

ok(new Set(run(false, [...tabs, ...tabs])).size === desk.length, "duplicate tab names are listed once");
ok(run(false, tabs).length === tabs.length - PRI.length, "desktop More count = tabs minus the 7 bar tabs");

console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
