// Proof check UI and buy gate. Loads 10 years of prices, runs proof-core.js, and:
//  - holds back a Top up / Add new when the stock's own history does not support it (used by myx.js, so every screen agrees)
//  - shows why the call is what it is, similar past days, seasons, and how past calls did.
// Trim and Exit are never blocked: the gate only makes buying harder.
(() => {
"use strict";
const DATA = {}, Q = [];
let busy = 0, bench = null, timer = 0, view = "why";

const nifty = () => bench || (bench = fetch("/api/nifty").then((r) => (r.ok ? r.json() : null)).catch(() => null).then((j) => { if (!j) setTimeout(() => (bench = null), 60000); return j; }));
function later() { clearTimeout(timer); timer = setTimeout(() => { if (typeof softRender === "function") softRender(); paint(); }, 500); }
function pump() {
  while (busy < 3 && Q.length) {
    const k = Q.shift(); busy++;
    Promise.all([fetch("/api/series/" + encodeURIComponent(k)).then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status)))), nifty()])
      .then(([s, n]) => { DATA[k] = ProofCore.analyse(s, n, { now: Date.now() / 1000 }); })
      .catch(() => { DATA[k] = { ok: false, reason: "Price history could not be loaded. It will be tried again.", failed: true }; setTimeout(() => delete DATA[k], 60000); })
      .finally(() => { busy--; pump(); later(); });
  }
}
function get(k) { if (!(k in DATA)) { DATA[k] = null; Q.push(k); pump(); } return DATA[k]; }

// Option 2A: the history check is not validated yet, so every reason it gives says so.
// The history check is information only. Its result is shown next to each stock, but it no longer changes a buy decision,
// because the out-of-sample study did not show that blocked buys did worse in the test period (see public/gate-oos.json).
// Set to true to bring back the old behaviour (blocked buys become Wait; caution sizes down).
const GATE_ENFORCED = false;
if (typeof window !== "undefined") window.DLGateEnforced = GATE_ENFORCED;
const GATE_NOTE = " The history check is information only and is not validated out of sample.";
function gate(k) {
  const g = gateRaw(k);
  if (!g || !g.why || g.unvalidatedNote) return g;
  const demoted = g.state === "pass" && passDemoted();
  const note = demoted ? " Demoted by the evidence rule: a Pass did not beat buying on any day, after costs, in the test period, so it is not a reason to buy." : GATE_NOTE;
  return { ...g, why: g.why + note, unvalidatedNote: true, demoted };
}
function gateRaw(k) {
  const p = get(k);
  if (!p) return { state: "wait", why: "Checking this stock's price history before suggesting a buy." };
  if (!p.ok) return { state: "nodata", why: "Not history-checked: " + p.reason };
  const v = p.verdict;
  if (v.verdict === "block") return { state: "block", why: "History check: weak history on this stock. " + v.summary };
  if (v.verdict === "caution") return { state: "caution", why: "History check: mixed or thin history. " + v.summary };
  return { state: "pass", why: "History check passed. " + v.summary };
}

// ---------- record of what was shown, so changes can be explained ----------
const LOG = "dl_proof_log";
const readLog = () => { try { const o = JSON.parse(localStorage.getItem(LOG)); return o && typeof o === "object" ? o : {}; } catch (e) { return {}; } };
const today = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);
function record(k) {
  const p = DATA[k]; if (!p || !p.ok) return;
  const call = window.dlCall ? window.dlCall(k) : null;
  const e = { d: today(), px: +p.price.toFixed(2), act: call ? call.act : "", v: p.verdict.verdict, ck: p.checks.map((c) => [c.id, c.pass == null ? "-" : c.pass ? "1" : "0"].join(":")).join(",") };
  const all = readLog(), L = Array.isArray(all[k]) ? all[k] : [];
  const last = L[L.length - 1];
  if (last && JSON.stringify(last) === JSON.stringify(e)) return;
  if (last && last.d === e.d) L[L.length - 1] = e; else L.push(e);
  all[k] = L.slice(-40);
  try { localStorage.setItem(LOG, JSON.stringify(all)); } catch (x) {}
}
function changes(a, b, labels) {
  const m = (s) => Object.fromEntries(String(s.ck || "").split(",").map((x) => x.split(":")));
  const A = m(a), B = m(b), out = [];
  if (a.act !== b.act) out.push(`Call went from ${a.act || "none"} to ${b.act || "none"}`);
  if (a.v !== b.v) out.push(`History check went from ${WORD[a.v] || a.v} to ${WORD[b.v] || b.v}`);
  for (const id in B) if (A[id] && A[id] !== B[id]) out.push(`${labels[id] || id}: now ${B[id] === "1" ? "passes" : B[id] === "0" ? "fails" : "unknown"}`);
  return out;
}

// ---------- drawing ----------
// A Pass shows no edge out of sample after costs (see demote-core.js), so while that rule holds it is labelled as "no red flags", never as support for buying.
const passDemoted = () => !!(window.DLDemote && window.DLDemote.gatePassDemoted && window.DLDemote.gatePassDemoted());
const WORD = { get pass() { return passDemoted() ? "No red flags (not a buy signal)" : "Supports buying"; }, caution: "Mixed", block: "Does not support buying" };
const TONE = { get pass() { return passDemoted() ? "k" : "up"; }, caution: "wn", block: "dn" };
const n1 = (x) => (x == null ? "–" : (x > 0 ? "+" : "") + x.toFixed(1) + "%");
const w0 = (x) => (x == null ? "–" : Math.round(x) + "%");
const px = (x) => "₹" + x.toLocaleString("en-IN", { maximumFractionDigits: 1 });
const cls = (x) => (x == null ? "" : x > 0 ? "up" : x < 0 ? "dn" : "");
const MN = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const table = (head, rows) => `<div class="tw"><table class="pf-t"><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr>${rows.join("")}</table></div>`;

function lineChart(p) {
  const { c, s200, t } = p.line, R = p.replay, from = Math.max(0, c.length - 1260);
  const W = 640, Ht = 220, ys = c.slice(from).concat(s200.slice(from).filter(Boolean)), lo = Math.min(...ys), hi = Math.max(...ys);
  const X = (i) => 4 + ((i - from) / Math.max(1, c.length - 1 - from)) * (W - 8), Y = (v) => Ht - 18 - ((v - lo) / (hi - lo || 1)) * (Ht - 30);
  const path = (a) => { let d = ""; for (let i = from; i < c.length; i += 3) if (a[i] != null) d += (d ? "L" : "M") + X(i).toFixed(1) + " " + Y(a[i]).toFixed(1); const i = c.length - 1; if (a[i] != null) d += "L" + X(i).toFixed(1) + " " + Y(a[i]).toFixed(1); return d; };
  const marks = (R ? R.marks : []).filter((m) => m.i >= from).map((m) => m.k === "buy"
    ? `<path d="M${X(m.i)} ${Y(c[m.i]) + 4}l5 9h-10z" fill="var(--up)"/>` : `<path d="M${X(m.i)} ${Y(c[m.i]) - 4}l5 -9h-10z" fill="var(--dn)"/>`).join("");
  return `<svg viewBox="0 0 ${W} ${Ht}" width="100%" role="img" aria-label="Price over 5 years with past buy and exit points"><path d="${path(s200)}" fill="none" stroke="var(--mu)" stroke-dasharray="4 4"/><path d="${path(c)}" fill="none" stroke="var(--ac)" stroke-width="1.6"/>${marks}
  <text x="4" y="${Ht - 3}" font-size="11" fill="var(--mu)">${new Date(t[from] * 1000).getFullYear()}</text><text x="${W - 4}" y="${Ht - 3}" font-size="11" text-anchor="end" fill="var(--mu)">${p.to}</text></svg>
  <p class="k">Line: price. Dashed: 200-day average. Green triangle: the trend rule bought. Red triangle: it left.</p>`;
}

function whyView(k, p) {
  const call = window.dlCall ? window.dlCall(k) : null, v = p.verdict, labels = Object.fromEntries(p.checks.map((c) => [c.id, c.label]));
  const L = readLog()[k] || [], now = L[L.length - 1], prev = [...L].reverse().find((e) => now && e.d !== now.d);
  const F = p.flips, flip = [];
  if (F.weekUp) flip.push(`Weekly trend turns up near ${px(F.weekUp)} or higher.`);
  if (F.weekDown) flip.push(`Weekly trend turns down near ${px(F.weekDown)} or lower.`);
  if (F.monthUp) flip.push(`Monthly trend turns up near ${px(F.monthUp)} or higher.`);
  if (F.monthDown) flip.push(`Monthly trend turns down near ${px(F.monthDown)} or lower.`);
  return `${call ? `<p><b>Your call today: ${esc(call.act)}${call.q ? " " + call.q : ""}</b><br>${esc(call.why)}</p>` : ""}
  <p>${esc(v.summary)}</p>
  <ul class="pf-ck">${p.checks.map((c) => `<li><b class="${c.pass == null ? "k" : c.pass ? "up" : "dn"}">${c.pass == null ? "Not known" : c.pass ? "Pass" : "Fail"}</b><span>${esc(c.label)}<br><small class="k">${esc(c.detail)}</small></span></li>`).join("")}</ul>
  <h4>What would change it</h4>${flip.length ? `<ul>${flip.map((x) => `<li>${x}</li>`).join("")}</ul>` : '<p class="k">No trend change within an 80% price move.</p>'}
  <p class="k">These price levels assume the move happens today. They shift as the averages move.</p>
  <h4>Changes since you last looked</h4>${prev ? (changes(prev, now, labels).length ? `<p class="k">Since ${prev.d} at ${px(prev.px)}:</p><ul>${changes(prev, now, labels).map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : `<p>Nothing changed since ${prev.d}. Price then ${px(prev.px)}, now ${px(p.price)}.</p>`) : '<p class="k">This is the first day recorded on this device. Changes will be explained from the next visit.</p>'}
  ${L.length > 1 ? `<details><summary>Every recorded day (${L.length})</summary>${table(["Date", "Price", "Call", "History check"], [...L].reverse().map((e) => `<tr><td>${e.d}</td><td>${px(e.px)}</td><td>${esc(e.act || "–")}</td><td>${WORD[e.v] || "–"}</td></tr>`))}</details>` : ""}`;
}

function pastView(p) {
  const a = p.analogs;
  if (!a) return '<p>Not enough history to compare.</p>';
  return `<p>Today: ${esc(a.state)}.<br><span class="k">Compared with past days that had the ${esc(a.text)}.</span></p>
  ${table(["Held for", "Times", "Ended higher", "Typical move", "Worst", "Against Nifty", "Any day: higher", "Any day: typical"], a.rows.map((r) => { const x = r.like, y = r.any; return `<tr><td>${r.label}</td><td>${x.n}</td><td>${x.n ? w0(x.win) : "–"}</td><td class="${cls(x.median)}">${n1(x.median)}</td><td class="${cls(x.worst)}">${n1(x.worst)}</td><td class="${cls(x.vsNifty)}">${n1(x.vsNifty)}</td><td>${w0(y.win)}</td><td>${n1(y.median)}</td></tr>`; }))}
  <p class="k">“Any day” is what you would have got buying this stock without any signal. Fewer than 8 times is too few to trust.</p>
  <h4>Latest similar periods, 3 months later</h4>${a.cases.length ? table(["Date", "Move", "Against Nifty"], a.cases.map((c) => `<tr><td>${c.d}</td><td class="${cls(c.r)}">${n1(c.r)}</td><td class="${cls(c.ex)}">${n1(c.ex)}</td></tr>`)) : '<p class="k">None.</p>'}`;
}

function seasonView(p) {
  const s = p.season, years = Object.keys(s.grid).sort().reverse().slice(0, 10);
  const nowM = new Date(Date.now() + 19800000).getUTCMonth(), next = [0, 1, 2, 3].map((i) => (nowM + i) % 12);
  const heat = (v) => (v == null ? "" : `style="background:color-mix(in srgb,var(--${v >= 0 ? "up" : "dn"}) ${Math.min(55, Math.abs(v) * 4)}%,transparent)"`);
  const w = s.window;
  return `<h4>This month and the next three</h4>${table(["Month", "Years", "Ended higher", "Typical", "Against Nifty"], next.map((i) => { const m = s.months[i]; return `<tr><td>${MN[i]}</td><td>${m.n}</td><td>${w0(m.up)}</td><td class="${cls(m.median)}">${n1(m.median)}</td><td class="${cls(m.vsNifty)}">${n1(m.vsNifty)}</td></tr>`; }))}
  <h4>The 3 months after today’s date, in earlier years</h4>${w.length ? `<p>Higher in ${w.filter((x) => x.r > 0).length} of ${w.length} years.</p>${table(w.map((x) => x.year), [`<tr>${w.map((x) => `<td class="${cls(x.r)}">${n1(x.r)}</td>`).join("")}</tr>`])}` : '<p class="k">Not enough years.</p>'}
  <h4>Every month</h4>${table(["Year", ...MN], years.map((y) => `<tr><td>${y}</td>${s.grid[y].map((v) => `<td ${heat(v)}>${v == null ? "" : v.toFixed(0)}</td>`).join("")}</tr>`))}
  <p class="k">Percent change per calendar month. About ten samples per month is weak evidence, so seasons never change a call on their own.</p>`;
}

function historyView(p) {
  const R = p.replay, d = p.dd;
  if (!R) return '<p>Not enough history to replay the rule.</p>';
  return `${lineChart(p)}
  ${table(["Since " + R.from, "Trend rule", "Just holding"], [`<tr><td>Total change</td><td class="${cls(R.rule)}">${n1(R.rule)}</td><td class="${cls(R.hold)}">${n1(R.hold)}</td></tr>`, `<tr><td>Worst fall</td><td class="dn">${n1(R.ruleDD)}</td><td class="dn">${n1(R.holdDD)}</td></tr>`, `<tr><td>Time invested</td><td>${w0(R.inMarket)}</td><td>100%</td></tr>`])}
  <p>${R.rule > R.hold ? "For this stock the trend rule did better than holding." : "For this stock, simply holding did better than the trend rule."} ${R.closed ? `${R.closed} completed trades, ${w0(R.winRate)} made money.` : "No completed trades."}</p>
  <h4>Past calls</h4>${table(["Bought", "At", "Left", "At", "Result", "Lowest on the way"], [...R.trades].reverse().slice(0, 12).map((t) => `<tr><td>${t.from}</td><td>${px(t.buy)}</td><td>${t.open ? "Still in" : t.to}</td><td>${px(t.sell)}</td><td class="${cls(t.ret)}">${n1(t.ret)}</td><td class="dn">${n1(t.worst)}</td></tr>`))}
  <p class="k">Rule: buy when weekly and monthly trends are both up, leave when both are down, checked weekly, 0.25% cost each side. It leaves out results, valuation, and position limits. Prices are adjusted for splits and dividends.</p>
  <h4>Falls from a peak</h4><p>Now ${n1(d.now)} from its highest close in this period. Worst ${n1(d.max)}. It fell 20% or more ${d.falls} time${d.falls === 1 ? "" : "s"} and recovered ${d.recovered}${d.medianDays ? `, typically in about ${Math.round(d.medianDays / 21)} months` : ""}.</p>`;
}

// Results seasons: company statements are loaded once per stock (display only; the buy gate does not use them yet).
const RES = {};
function resultsOf(k) {
  if (k in RES) return RES[k];
  RES[k] = null;
  Promise.resolve(window.DLDetails ? DLDetails.unpack(DLDetails.path(k)) : null)
    .then((d) => { RES[k] = d && Array.isArray(d.quarterly) ? { qs: d.quarterly.map((x) => x.quarterEnd).filter(Boolean) } : { none: true }; })
    .catch(() => { RES[k] = { none: true }; setTimeout(() => delete RES[k], 60000); });
  return null;
}
function resultsView(k, p) {
  const R = resultsOf(k);
  if (R === null) return '<h4>Results seasons</h4><p class="k">Loading company results…</p>';
  if (R.none) return '<h4>Results seasons</h4><p class="k">No quarterly results saved for this stock yet.</p>';
  const s = ProofCore.resultsSeason({ t: p.line.t, c: p.line.c }, R.qs);
  if (!s.n) return '<h4>Results seasons</h4><p class="k">Not enough finished quarters yet. Each one needs prices for 60 days after its quarter end.</p>';
  const diff = s.vsOrdinary;
  return `<h4>Results seasons</h4>
  <p>Over ${s.n} results season${s.n === 1 ? "" : "s"}, the price rose across the filing window ${w0(s.up)} of the time. Median ${n1(s.median)}, worst ${n1(s.worst)}, best ${n1(s.best)}.</p>
  <p>Ordinary 50-day stretches had a median of ${n1(s.ordinary)}, so results seasons were ${diff == null ? "–" : (diff >= 0 ? "ahead by " : "behind by ") + Math.abs(diff).toFixed(1) + " points"}.</p>
  ${table(["Quarter end", "Window from", "Window to", "Move"], s.rows.map((x) => `<tr><td>${x.q}</td><td>${x.from}</td><td>${x.to}</td><td class="${cls(x.r)}">${n1(x.r)}</td></tr>`))}
  <p class="k">The whole window is measured, because exact results dates are not stored. Results day is not isolated.</p>`;
}

// Read-only views used by other screens. peek never fetches; label and gate fetch.
function peek(k) { return k in DATA ? DATA[k] : null; }
function label(k) {
  const p = get(k);
  if (!p) return { text: "Checking…", tone: "k" };
  if (!p.ok) return { text: "Not checked", tone: "k" };
  return { text: WORD[p.verdict.verdict], tone: TONE[p.verdict.verdict] };
}

const TABS = [["why", "Why this call"], ["past", "Similar past days"], ["history", "Past calls"], ["season", "Seasons"], ["results", "Results seasons"]];
function stockCard(k) {
  const p = get(k);
  if (!p) return '<h3>Proof check</h3><p class="d">Testing this stock against its price history…</p>';
  if (!p.ok) return `<h3>Proof check</h3><p>${esc(p.reason)}</p>`;
  record(k);
  const v = p.verdict;
  const body = { why: () => whyView(k, p), past: () => pastView(p), history: () => historyView(p), season: () => seasonView(p), results: () => resultsView(k, p) }[view]();
  return `<h3>Proof check: <span class="${TONE[v.verdict]}">${WORD[v.verdict]}</span></h3><p class="k">${p.from} to ${p.to}, ${p.bars.toLocaleString("en-IN")} trading days</p>
  <div class="row">${TABS.map(([id, t]) => `<button class="chip${view === id ? " on" : ""}" aria-pressed="${view === id}" data-pf="${id}">${t}</button>`).join("")}</div>${body}`;
}

function holdingsCard() {
  const syms = [...new Set(H.map((h) => h.s))].filter((s) => !/BEES|ETF|GOLD|SGB|LIQUID/.test(s));
  if (!syms.length) return "";
  let done = 0;
  const rows = syms.map((k) => { const p = get(k); if (p) done++; return { k, p }; })
    .sort((a, b) => rank(a.p) - rank(b.p))
    .map(({ k, p }) => { const call = window.dlCall ? window.dlCall(k) : null; if (p && p.ok) record(k);
      return `<tr data-open="${esc(k)}" tabindex="0"><td><b>${esc(k)}</b></td><td>${call ? esc(call.act) : "–"}</td>${p && p.ok ? `<td class="${TONE[p.verdict.verdict]}">${WORD[p.verdict.verdict]}</td><td>${w0(p.verdict.win)} <small class="k">of ${p.verdict.n}</small></td><td>${p.verdict.passed}/${p.verdict.total}</td>` : `<td colspan="3" class="k">${p ? "History unavailable" : "Checking…"}</td>`}</tr>`; });
  return `<h3>History check on your holdings</h3><p class="k">${done} of ${syms.length} checked. Weakest first. Tap a stock for the full proof.</p>${table(["Stock", "Call", "History check", "Higher after 3 months", "Chart checks"], rows)}`;
}
const rank = (p) => (!p || !p.ok ? 3 : { block: 0, caution: 1, pass: 2 }[p.verdict.verdict]);

const SHOW = ["Portfolio", "My Analysis"];
function set(el, html) {
  if (el.dataset.h === html) return;
  const open = el.querySelector("details")?.open, sc = [...el.querySelectorAll(".tw")].map((x) => x.scrollLeft);
  el.dataset.h = html; el.innerHTML = html;
  if (open) el.querySelector("details")?.setAttribute("open", "");
  el.querySelectorAll(".tw").forEach((x, i) => (x.scrollLeft = sc[i] || 0));
}
function paint() {
  const app = document.getElementById("app");
  // stock page
  const sp = document.querySelector("#sp .spin");
  if (sp) {
    let e = document.getElementById("pfstock");
    if (!e) { e = document.createElement("div"); e.id = "pfstock"; e.className = "card"; const at = sp.querySelector("#spc"); at ? at.before(e) : sp.append(e); if (!at) { e.remove(); e = null; } }
    if (e && SP.sym) set(e, stockCard(SP.sym));
  }
  // holdings table
  let h = document.getElementById("pfhold");
  if (app && H.length && SHOW.includes(tab)) {
    const t = holdingsCard();
    if (t) { if (!h) { h = document.createElement("div"); h.id = "pfhold"; h.className = "card"; app.before(h); } set(h, t); }
  } else h?.remove();
  // a badge on every idea card
  if (app && tab === "Ideas") app.querySelectorAll('button[onclick="openStock(this.dataset.s)"]').forEach((b) => {
    const p = get(b.dataset.s);
    let x = b.parentNode.querySelector(".pf-badge");
    if (!x) { x = document.createElement("b"); x.className = "pf-badge"; b.parentNode.append(x); }
    const txt = !p ? "Checking history…" : p.ok ? "History: " + WORD[p.verdict.verdict] : "History not checked";
    if (x.textContent !== txt) { x.textContent = txt; x.className = "pf-badge " + (p && p.ok ? TONE[p.verdict.verdict] : "k"); }
  });
}

document.addEventListener("click", (ev) => {
  const t = ev.target.closest && ev.target.closest("[data-pf]");
  if (t) { view = t.dataset.pf; paint(); return; }
  const o = ev.target.closest && ev.target.closest("#pfhold [data-open]");
  if (o) openStock(o.dataset.open);
});
document.addEventListener("keydown", (ev) => { if (ev.key === "Enter" && ev.target.matches?.("#pfhold [data-open]")) openStock(ev.target.dataset.open); });
document.head.insertAdjacentHTML("beforeend", "<style>.pf-t{border-collapse:collapse;font-variant-numeric:tabular-nums;font-size:13px}.pf-t td,.pf-t th{padding:5px 8px;border-bottom:1px solid var(--bd);white-space:nowrap}.pf-ck{list-style:none;padding:0}.pf-ck li{display:grid;grid-template-columns:76px 1fr;gap:8px;padding:5px 0;border-bottom:1px solid var(--bd)}.pf-badge{align-self:center;font-size:13px}#pfstock .row{flex-wrap:wrap;margin-bottom:8px}#pfhold tr[data-open]{cursor:pointer}.wn{color:var(--wn)}</style>");

// The stock page's own short / medium / long readings must not say "buy" when the history check says no.
if (typeof calls === "function") {
  const c0 = calls;
  calls = function (a, own) {
    const out = c0(a, own), g = a && a.symbol ? gate(a.symbol) : null;
    if (!GATE_ENFORCED || !g || g.state !== "block") return out;
    return out.map(([n, w, [c, why]]) => (/^(Buy|Accumulate|Buy on dips|Hold \/ add)$/.test(c) ? [n, w, [own ? "Hold, don’t add" : "Wait", "The history check does not support buying now. " + why]] : [n, w, [c, why]]));
  };
}

window.DLProof = { gate, get, peek, label, paint, resultsView };
setInterval(paint, 800);
})();
