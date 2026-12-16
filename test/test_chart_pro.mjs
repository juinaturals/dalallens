// Offline checks for public/chart-pro.js: indicator maths, weekly/monthly grouping and a mount smoke test.
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, "../public/chart-pro.js"), "utf8");

let fails = 0;
const check = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const near = (a, b, e = 1e-9) => a != null && b != null && Math.abs(a - b) < e;

// ---- pure helpers, run in a sandbox with a stub window ----
const sandbox = { console, Math, Date, JSON, Array, Number, String, Object, isFinite, Promise, window: {}, getComputedStyle: () => ({ color: "#888" }) };
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(src, sandbox);
const D = sandbox.DLChart;

check(D && typeof D.mount === "function", "DLChart.mount is exposed");
const sma3 = D.sma([1, 2, 3, 4, 5], 3);
check(sma3[0] === null && sma3[1] === null && near(sma3[2], 2) && near(sma3[4], 4), "SMA 3 of 1..5 is [null,null,2,3,4]");
const e3 = D.ema([1, 2, 3, 4, 5, 6], 3);
check(e3[1] === null && near(e3[2], 2), "EMA seeded with the first SMA (1,2,3 -> 2)");
check(near(e3[3], 4 * 0.5 + 2 * 0.5), `EMA step: ${e3[3]} = 4*0.5 + 2*0.5 = 3`);
const bb = D.bollinger([10, 10, 10, 10], 4, 2);
check(near(bb.mid[3], 10) && near(bb.up[3], 10) && near(bb.lo[3], 10), "Bollinger on flat prices collapses to the mean");
const trend = Array.from({ length: 60 }, (_, i) => 100 + i);
const r = D.rsi(trend);
check(r.slice(14).every((x) => x === 100), "RSI is 100 on a steady rise");
const down = Array.from({ length: 60 }, (_, i) => 100 - i);
check(D.rsi(down)[59] === 0, "RSI is 0 on a steady fall");
const m = D.macd(trend);
check(m.m.length === 60 && m.h.length === 60 && m.h.some((x) => x != null), "MACD returns aligned arrays");

// weekly and monthly grouping on daily bars (unix seconds, 1 bar per day, Jan 1 2026 to Feb 28 2026)
const start = Date.UTC(2026, 0, 1) / 1000 - 19800; // so dayStr gives 2026-01-01
const days = 59;
const b = { t: [], o: [], h: [], l: [], c: [], v: [] };
for (let i = 0; i < days; i++) { const t = start + i * 86400; b.t.push(t); b.o.push(100 + i); b.h.push(101 + i); b.l.push(99 + i); b.c.push(100 + i + 0.5); b.v.push(10); }
const M = D.aggregate(b, "M");
check(M.c.length === 2, `monthly bars from Jan and Feb = ${M.c.length}`);
check(M.o[0] === 100 && M.c[0] === b.c[30] && M.v[0] === 31 * 10, "monthly bar: open of first day, close of last day, summed volume");
const W = D.aggregate(b, "W");
check(W.c.length >= 8 && W.c.length <= 10, `weekly bars for 59 days = ${W.c.length}`);
check(W.h.every((x, i) => x >= W.l[i]), "weekly high is never below low");
check(D.aggregate(b, "D") === b, "daily is returned unchanged");

// ---- mount smoke test with a stub LightweightCharts ----
const calls = { series: 0, lines: 0, markers: 0, charts: 0, removed: 0 };
const fakeSeries = () => ({ setData(d) { calls.series += 1; this.n = d.length; }, createPriceLine() { calls.lines += 1; }, setMarkers(m) { calls.markers += m.length; } });
const fakeChart = () => {
  calls.charts += 1;
  return {
    addCandlestickSeries: fakeSeries, addHistogramSeries: fakeSeries, addLineSeries: fakeSeries,
    priceScale() { return { applyOptions() {} }; },
    timeScale() { return { fitContent() {}, subscribeVisibleLogicalRangeChange() {}, setVisibleLogicalRange() {} }; },
    subscribeCrosshairMove() {}, remove() { calls.removed += 1; },
  };
};
const mkEl = () => { const e = { style: {}, children: [], innerHTML: "", className: "", textContent: "", appendChild(c) { this.children.push(c); c.parent = this; return c; }, remove() {}, firstChild: null }; return e; };
const doc = { createElement: () => mkEl(), head: { appendChild() {} } };
sandbox.document = doc;
sandbox.getComputedStyle = () => ({ color: "#888" });
sandbox.LightweightCharts = { createChart: fakeChart };
sandbox.window.LightweightCharts = sandbox.LightweightCharts;
const host = mkEl();
const ctl = await D.mount(host, b, { tf: "D", tfChips: true, lines: [{ price: 105, title: "Support" }, { price: NaN }], markers: [{ time: b.t[10], pos: "above", text: "x" }], overlays: { sma20: true, rsi: true, macd: true, bb: true } });
check(ctl && typeof ctl.destroy === "function", "mount returns a controller");
check(calls.charts === 3, `price + RSI + MACD panes created (${calls.charts})`);
check(calls.lines >= 1, "valid price line drawn, NaN skipped");
check(calls.markers === 1, "marker on a real bar is kept");
calls.charts = 0;
await D.mount(host, b, { tf: "W", tfChips: false, overlays: { rsi: false, macd: false } });
check(calls.removed >= 3, "re-mounting removes the previous charts");
check(await D.mount(mkEl(), { t: [], c: [] }) === null, "empty data mounts nothing");

console.log(fails ? `\n${fails} FAILED` : "\nAll chart checks passed.");
process.exit(fails ? 1 : 0);
