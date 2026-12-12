// v48: research view for EVERY listed stock, built from the compressed company data.
//  - /fs.bin is written nightly by scripts/build_scores.py from the saved statements (dq) and the daily table (dd).
//    It holds a 0-100 score, five sub-scores, a verdict, horizon scores and plain-English reasons for each stock.
//  - A "Research view" card on every stock page (rank 3.5 in v47, so it sits under the Decision heading).
//  - A Research tab: filter and rank all stocks by score, sector, size and style.
//  - window.dlFS(sym) / dlFSTop(n, have) let the Ideas tab use these company scores for stocks outside data.json.
// Fixed rules, not back-tested, not investment advice.
(() => {
const VL = {
  BUY: ["Buy candidate", "up"], ACC: ["Accumulate on dips", "up"], WATCH: ["Good business: wait", "wn"],
  HOLD: ["Hold / neutral", ""], WEAK: ["Weak: avoid adding", "dn"], AVOID: ["Avoid", "dn"], NA: ["Not enough data", ""],
};
const VH = {
  BUY: "Company numbers are strong, the price is not stretched against them and the trend is intact.",
  ACC: "Good company numbers. Build the position in parts and prefer dips rather than chasing.",
  WATCH: "The business scores well, but the price is below its 200-day average or looks expensive. Wait for the trend to turn or a pullback.",
  HOLD: "Mixed picture. Nothing here argues for adding; existing holders have no clear reason to sell.",
  WEAK: "Company numbers are weak. Avoid adding; holders should check the reasons below.",
  AVOID: "Weak or risky on several measures at once (losses, debt, falling profit or poor liquidity).",
  NA: "Company statements are not saved for this stock, so only price momentum is shown.",
};
const TT = { sc: "Overall score", q: "Quality", g: "Growth", s: "Safety", v: "Value", m: "Momentum" };
let FS = null, ST = 0;                                  // ST: 0 idle, 1 loading, 2 ready, 3 file missing
let LP = null;
const nf = (v, d = 1) => v == null || !isFinite(v) ? "n/a" : Number(v).toLocaleString("en-IN", { maximumFractionDigits: d });
const sg = (v, d = 1) => v == null || !isFinite(v) ? "n/a" : (v < 0 ? "−" : "+") + nf(Math.abs(v), d) + "%";
const tone = (v) => v == null ? "" : v >= 70 ? "up" : v >= 50 ? "" : "dn";
const hz = (v) => v == null ? ["n/a", ""] : v >= 68 ? ["Favourable", "up"] : v >= 50 ? ["Neutral", ""] : ["Unfavourable", "dn"];

function load() {
  if (LP) return LP;
  ST = 1;
  LP = (window.DLDetails ? DLDetails.unpack("/fs.bin") : Promise.resolve(null)).then((d) => {
    if (!d || !d.rows || !d.cols) { ST = 3; return null; }
    const all = [];
    for (const s in d.rows) {
      const o = { sym: s }; d.cols.forEach((c, i) => { o[c] = d.rows[s][i]; });
      o.secName = d.secs[o.sec] || "Unknown";
      all.push(o);
    }
    d.all = all; d.map = {}; all.forEach((o) => { d.map[o.sym] = o; });
    FS = d; ST = 2; window.FSD = d;
    return d;
  }).catch(() => { ST = 3; LP = null; return null; });
  return LP;
}
const row = (s) => (FS && FS.map[String(s).toUpperCase()]) || null;
window.dlFS = row;
// Best research picks that the Ideas tab does not already have. Liquid, not tiny, verdict Buy or Accumulate.
window.dlFSTop = (n, have) => !FS ? [] : FS.all.filter((x) => (x.ver === "BUY" || x.ver === "ACC") && (x.tov || 0) >= 5 && (x.mc || 0) >= 500 && !have.has(x.sym))
  .sort((a, b) => b.sc - a.sc).slice(0, n);

// ---------- stock page card ----------
const bar = (k, v) => `<div style="margin:6px 0"><div class="k" style="display:flex;justify-content:space-between"><span>${k}</span><b class="${tone(v)}">${v == null ? "n/a" : nf(v, 0)}</b></div><div style="height:8px;border-radius:4px;background:var(--bd);overflow:hidden"><div style="width:${v == null ? 0 : Math.max(2, Math.min(100, v))}%;height:8px;border-radius:4px;background:var(--ac)"></div></div></div>`;
const list = (title, arr, cls) => arr && arr.length ? `<div><h4 style="margin:10px 0 4px">${title}</h4>${arr.map((t) => `<div class="d" style="margin:3px 0;color:var(--tx)"><span class="${cls}">${cls === "up" ? "＋" : "−"}</span> ${esc(t)}</div>`).join("")}</div>` : "";
function metricsTable(x) {
  const sm = (FS.sectors && FS.sectors[x.sec]) || {}, mk = FS.market || {};
  const med = (k) => sm[k] != null ? sm[k] : mk[k];
  const R = [
    ["Return on equity", x.roe == null ? "n/a" : nf(x.roe) + "%", med("roe") == null ? "–" : nf(med("roe")) + "%"],
    ["P/E (trailing)", x.pe == null ? "n/a" : nf(x.pe), x.spe == null ? "–" : nf(x.spe)],
    ["P/B", x.pb == null ? "n/a" : nf(x.pb, 2), med("pb") == null ? "–" : nf(med("pb"), 2)],
    ["Debt to equity", x.de == null ? "not judged (bank, finance or no data)" : nf(x.de, 2), "–"],
    ["Revenue growth a year (saved years)", sg(x.rg), "–"],
    ["Profit growth a year (saved years)", sg(x.pg), "–"],
    ["Dividend yield", x.dy == null ? "n/a" : nf(x.dy, 2) + "%", "–"],
    ["6-month return", sg(x.r6m), "–"],
  ];
  return `<div class="tw"><table><tr><th style="text-align:left">Measure</th><th>This stock</th><th>${esc(x.secName)} median</th></tr>${R.map((r) => `<tr><td style="text-align:left">${r[0]}</td><td>${r[1]}</td><td>${r[2]}</td></tr>`).join("")}</table></div>`;
}
function card(sym) {
  const H = '<div class="card" id="fscard">';
  if (ST < 2 && ST !== 3) return `${H}<h3>Research view</h3><p class="d">Loading…</p></div>`;
  if (ST === 3) return `${H}<h3>Research view</h3><p class="d">The research table (fs.bin) is not built yet. It is created by the nightly update once company details are loaded.</p></div>`;
  const x = row(sym);
  if (!x) return `${H}<h3>Research view</h3><p class="d">${esc(sym)} has no price history in the daily table, so it is not scored.</p></div>`;
  const [vt, vc] = VL[x.ver] || VL.NA;
  const secInfo = FS.sectors && FS.sectors[x.sec];
  if (x.ver === "NA") {
    return `${H}<h3>Research view</h3><p style="margin:4px 0"><b>${vt}</b></p><p class="d">${VH.NA}</p>${bar("Momentum (price only)", x.m)}${list("Notes", x.fl, "dn")}<p class="k">Fixed rules, not back-tested, not investment advice.</p></div>`;
  }
  const hs = hz(x.hs), hm = hz(x.hm), hl = hz(x.hl);
  const rank = x.pr != null ? `Scores better than ${nf(x.pr, 0)}% of the ${nf(FS.meta.scored, 0)} stocks scored.` : "";
  const srank = x.sr != null && secInfo ? ` #${x.sr} of ${secInfo.scored} in ${esc(x.secName)}.` : "";
  return `${H}<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:baseline"><h3 style="margin:0">Research view <span class="k">(all-stock company and price score)</span></h3><span class="k">Data as of ${esc(FS.asOf || "")}</span></div>
  <div style="display:flex;gap:14px;align-items:center;margin:10px 0;flex-wrap:wrap">
   <div style="width:74px;height:74px;border-radius:50%;border:4px solid var(--${vc === "up" ? "up" : vc === "dn" ? "dn" : vc === "wn" ? "wn" : "bd"});display:flex;flex-direction:column;align-items:center;justify-content:center"><b style="font-size:24px;line-height:1">${nf(x.sc, 0)}</b><span class="k">of 100</span></div>
   <div style="flex:1;min-width:200px"><div style="font-size:18px;font-weight:600" class="${vc}">${vt}</div><div class="d" style="margin:2px 0">${VH[x.ver]}</div><div class="k">${rank}${srank}</div></div>
  </div>
  <div class="tw"><table><tr><th style="text-align:left">Horizon</th><th>Reading</th><th>Based on</th></tr>
   <tr><td style="text-align:left">Short term (days to weeks)</td><td class="${hs[1]}"><b>${hs[0]}</b></td><td class="k">price momentum</td></tr>
   <tr><td style="text-align:left">Medium term (1 to 6 months)</td><td class="${hm[1]}"><b>${hm[0]}</b></td><td class="k">60% business, 40% momentum</td></tr>
   <tr><td style="text-align:left">Long term (1 year or more)</td><td class="${hl[1]}"><b>${hl[0]}</b></td><td class="k">quality, growth, safety, value</td></tr></table></div>
  <div class="two" style="margin-top:8px"><div>${bar("Quality", x.q)}${bar("Growth", x.g)}${bar("Safety", x.s)}</div><div>${bar("Value", x.v)}${bar("Momentum", x.m)}${bar("Business score (without momentum)", x.fq)}</div></div>
  ${x.fl && x.fl.length ? `<div style="border-left:4px solid var(--wn);padding:2px 10px;margin:8px 0">${x.fl.map((t) => `<div class="d" style="margin:2px 0;color:var(--tx)">⚠ ${esc(t)}</div>`).join("")}</div>` : ""}
  <div class="two">${list("Strengths", x.pos, "up")}${list("Concerns", x.neg, "dn")}</div>
  <details style="margin-top:8px"><summary>Numbers behind the score, against the sector median</summary>${metricsTable(x)}</details>
  <p class="k" style="margin-top:8px">Built from the saved company statements and daily prices. Quality 25%, Growth 25%, Safety 15%, Value 20%, Momentum 15%; missing numbers are skipped and the rest re-weighted. This is separate from the chart call and buy plan above (entry, stop, targets): when the two disagree, wait. Fixed rules, not back-tested, not investment advice.</p></div>`;
}
const dr0 = spDraw;
spDraw = function () {
  dr0();
  const k = SP.sym, e = $("spc");
  if (e && !$("fscard")) e.insertAdjacentHTML("afterend", card(k));
  load().then(() => { const el = $("fscard"); if (el && SP && SP.sym === k) el.outerHTML = card(k); });
};

// ---------- Research tab ----------
const RS = { q: "", sec: "", ver: "", cap: "", liq: "1", pre: "all", sort: "sc", dir: -1, n: 50 };
const PRE = {
  all: ["All scored", () => true],
  quality: ["Quality compounders", (x) => x.q >= 75 && x.g >= 55 && (x.s == null || x.s >= 55)],
  growth: ["Fast growers", (x) => x.g >= 75 && (x.q == null || x.q >= 55)],
  value: ["Cheap and sound", (x) => x.v >= 65 && x.fq >= 55],
  safe: ["Low risk", (x) => x.s >= 75 && x.q >= 60],
  income: ["Dividend payers", (x) => (x.dy || 0) >= 2.5 && x.q >= 55 && (x.s == null || x.s >= 50)],
  momentum: ["Strong trend, sound business", (x) => x.m >= 70 && x.fq >= 55],
};
const CAP = { large: [20000, 1e12], mid: [5000, 20000], small: [500, 5000], micro: [0, 500] };
function filtered() {
  const q = RS.q.trim().toUpperCase(), pre = PRE[RS.pre][1], cp = CAP[RS.cap], liq = parseFloat(RS.liq) || 0;
  const out = FS.all.filter((x) => {
    if (x.ver === "NA" && RS.ver !== "NA") return false;
    if (q && !(x.sym.includes(q) || (x.nm || "").toUpperCase().includes(q))) return false;
    if (RS.sec !== "" && String(x.sec) !== RS.sec) return false;
    if (RS.ver && x.ver !== RS.ver) return false;
    if (cp && !((x.mc || 0) >= cp[0] && (x.mc || 0) < cp[1])) return false;
    if (liq && (x.tov || 0) < liq) return false;
    return pre(x);
  });
  const k = RS.sort, d = RS.dir;
  out.sort((a, b) => { const A = a[k], B = b[k]; if (A == null && B == null) return 0; if (A == null) return 1; if (B == null) return -1; return (A < B ? -1 : A > B ? 1 : 0) * d; });
  return out;
}
const th = (k, t, left) => `<th style="cursor:pointer;${left ? "text-align:left" : ""}" onclick="rsSort('${k}')">${t}${RS.sort === k ? (RS.dir < 0 ? " ▼" : " ▲") : ""}</th>`;
function view() {
  if (ST === 3) return `<div class="card"><h3>Research</h3><p class="d">The research table (fs.bin) is not built yet. Run <b>Actions → Backfill company details</b> (or the nightly update). It is created right after company details are loaded.</p></div>`;
  if (ST < 2) { load().then(() => { if (tab === "Research") render(); }); return `<div class="card"><h3>Research</h3><p class="d">Loading the research table…</p></div>`; }
  const L = filtered(), shown = L.slice(0, RS.n), V = FS.meta.verdicts || {};
  const chip = (k, t) => `<button class="chip ${RS.pre === k ? "on" : ""}" onclick="rsSet('pre','${k}')">${t}</button>`;
  const opt = (v, t, cur) => `<option value="${v}" ${String(cur) === String(v) ? "selected" : ""}>${esc(t)}</option>`;
  return `<div class="card"><h3>Research: every listed stock</h3>
   <p class="d">${nf(FS.meta.scored, 0)} stocks scored from saved company statements and daily prices (${nf(FS.meta.stocks, 0)} in the table, as of ${esc(FS.asOf || "")}). Quality 25%, Growth 25%, Safety 15%, Value 20%, Momentum 15%. Fixed rules, not back-tested, not investment advice.</p>
   <div class="row" style="margin-bottom:8px">${Object.keys(PRE).map((k) => chip(k, PRE[k][0])).join("")}</div>
   <div class="row">
    <label>Search<input id="rsq" value="${esc(RS.q)}" placeholder="symbol or name" style="width:150px" oninput="rsSet('q',this.value,1)"></label>
    <label>Sector<select onchange="rsSet('sec',this.value)">${opt("", "All sectors", RS.sec)}${FS.secs.map((s, i) => opt(i, s, RS.sec)).join("")}</select></label>
    <label>Verdict<select onchange="rsSet('ver',this.value)">${opt("", "All verdicts", RS.ver)}${["BUY", "ACC", "WATCH", "HOLD", "WEAK", "AVOID"].map((k) => opt(k, `${VL[k][0]} (${V[k] || 0})`, RS.ver)).join("")}</select></label>
    <label>Size<select onchange="rsSet('cap',this.value)">${opt("", "Any size", RS.cap)}${opt("large", "Large (over ₹20,000 cr)", RS.cap)}${opt("mid", "Mid (₹5,000 to 20,000 cr)", RS.cap)}${opt("small", "Small (₹500 to 5,000 cr)", RS.cap)}${opt("micro", "Micro (under ₹500 cr)", RS.cap)}</select></label>
    <label>Traded a day<select onchange="rsSet('liq',this.value)">${opt("0", "Any", RS.liq)}${opt("1", "₹1 cr or more", RS.liq)}${opt("5", "₹5 cr or more", RS.liq)}${opt("25", "₹25 cr or more", RS.liq)}</select></label>
   </div>
   <p class="k" style="margin:8px 0 0">${nf(L.length, 0)} stocks match.${L.length > RS.n ? ` Showing the top ${RS.n}.` : ""} Tap a heading to sort, tap a stock to open it.</p></div>
  <div class="card tw"><table><tr>${th("sym", "Stock", 1)}${th("ver", "Verdict", 1)}${th("sc", "Score")}${th("q", "Quality")}${th("g", "Growth")}${th("s", "Safety")}${th("v", "Value")}${th("m", "Momentum")}${th("pe", "P/E")}${th("roe", "ROE %")}${th("r6m", "6M %")}${th("mc", "Mkt cap ₹cr")}</tr>
   ${shown.map((x) => { const [vt, vc] = VL[x.ver] || VL.NA; return `<tr class="r" data-s="${esc(x.sym)}" onclick="openStock(this.dataset.s)"><td style="text-align:left"><b>${esc(x.sym)}</b><br><span class="k">${esc((x.nm || "").slice(0, 28))}</span></td><td style="text-align:left" class="${vc}">${vt}</td><td><b class="${tone(x.sc)}">${nf(x.sc, 0)}</b></td><td>${nf(x.q, 0)}</td><td>${nf(x.g, 0)}</td><td>${nf(x.s, 0)}</td><td>${nf(x.v, 0)}</td><td>${nf(x.m, 0)}</td><td>${nf(x.pe)}</td><td>${nf(x.roe)}</td><td class="${x.r6m >= 0 ? "up" : "dn"}">${nf(x.r6m)}</td><td>${nf(x.mc, 0)}</td></tr>`; }).join("") || `<tr><td colspan="12" class="k">No stocks match these filters.</td></tr>`}</table>
   ${L.length > RS.n ? `<button class="chip" style="margin-top:8px" onclick="rsMore()">Show 50 more</button>` : ""}</div>`;
}
window.rsSet = (k, v, keepFocus) => {
  RS[k] = v; RS.n = 50; render();
  if (keepFocus) { const e = $("rsq"); if (e) { e.focus(); e.setSelectionRange(v.length, v.length); } }
};
window.rsSort = (k) => { if (RS.sort === k) RS.dir = -RS.dir; else { RS.sort = k; RS.dir = k === "sym" || k === "ver" ? 1 : -1; } RS.n = 50; render(); };
window.rsMore = () => { RS.n += 50; render(); };
if (typeof TABV !== "undefined") TABV.Research = view;
if (typeof ICON !== "undefined") ICON.Research = "🔬";
if (typeof EXTRA !== "undefined" && !EXTRA.includes("Research")) EXTRA.unshift("Research");
if (typeof TABS !== "undefined" && !TABS.includes("Research")) TABS.push("Research");
if (typeof nav === "function") nav();
setTimeout(() => load().then(() => { if (tab === "Research" || tab === "Ideas") render(); }), 800);
window.DLResearch = { card, view, load, VL };
})();
