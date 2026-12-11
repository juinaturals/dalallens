// v15 (Batch 2): storage safety, chart/Excel fallbacks, "Why this score" explainer with data freshness.

// ---------- 1. Browser storage never silently fills up ----------
(function () {
  const si = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) {
    try { return si.call(this, k, v); } catch (e) {
      if (this !== window.localStorage) throw e;
      // quota full: drop the oldest third of cached stock analyses, then retry once
      const ks = Object.keys(localStorage).filter((x) => x.startsWith("dl_s:")).map((x) => { let at = 0; try { at = JSON.parse(localStorage.getItem(x)).at || 0; } catch (_) {} return [x, at]; }).sort((a, b) => a[1] - b[1]);
      ks.slice(0, Math.max(3, Math.ceil(ks.length / 3))).forEach(([x]) => localStorage.removeItem(x));
      try { return si.call(this, k, v); } catch (_) { /* still full: skip quietly, data reloads from the server */ }
    }
  };
})();

// ---------- 2. Fallbacks when a CDN is blocked ----------
const draw0 = draw;
draw = async function () {
  try { await draw0(); } catch (e) {
    const el = $("cv"), s = C[CUR];
    if (el && s && !s.err && !el.firstChild) {
      el.style.height = "auto";
      el.innerHTML = '<p class="d">The interactive chart could not load on this network. Showing the built-in chart instead.</p>' + priceChart(s, trend(s)) + (s.hist.v ? volChart(s.hist) : "");
    }
  }
};
const onFile0 = onFile;
onFile = async function (i) { try { return await onFile0(i); } catch (e) { toast("Could not read that file. If it is Excel, save it as CSV and upload again.", "bad"); } };
const tpl0 = tpl;
tpl = async function () { try { await tpl0(); } catch (e) { toast("The Excel tool could not load. Check your connection and try again.", "bad"); } };

// ---------- 3. Why this score (plain language) + data freshness ----------
const FINSEC = /^(Banks|NBFC|Financials|Financial Services|Insurance)$/;
function why(s) {
  const sc = s.scores || {}, fin = FINSEC.test(s.sector || ""), na = "no data, counted as neutral";
  const one = (n, lo, ok) => (n == null ? na : n >= ok ? "good" : n >= lo ? "fair" : "weak");
  const P = [
    ["Quality", 0.3, sc.quality, [s.roe != null ? "ROE " + f(s.roe, 1) + "% (" + one(s.roe, 10, 15) + ")" : "ROE " + na, fin ? "Debt/Equity is ignored for banks and lenders" : s.de != null ? "Debt/Equity " + f(s.de, 2) + " (" + (s.de <= 0.5 ? "low" : s.de <= 1.5 ? "manageable" : "high") + ")" : "Debt " + na]],
    ["Growth", 0.3, sc.growth, [s.salesGrowth != null ? "Sales " + (s.salesGrowth >= 0 ? "+" : "") + f(s.salesGrowth, 1) + "% YoY (" + one(s.salesGrowth, 5, 12) + ")" : "Sales growth " + na, s.profitGrowth != null ? "Profit " + (s.profitGrowth >= 0 ? "+" : "") + f(s.profitGrowth, 1) + "% YoY (" + one(s.profitGrowth, 8, 15) + ")" : "Profit growth " + na]],
    ["Value", 0.2, sc.value, [s.pe != null && s.pe > 0 ? "PE " + f(s.pe, 1) + " (" + (s.pe < 20 ? "cheap to fair" : s.pe < 40 ? "fair to costly" : "costly") + ")" : "PE " + na + " or the company is loss-making"]],
    ["Momentum", 0.2, sc.momentum, [s.above200 ? "Above 200-day average (long-term trend up)" : "Below 200-day average (long-term trend down)", "RSI " + f(s.rsi) + (s.rsi >= 70 ? " (overheated)" : s.rsi <= 30 ? " (washed out)" : " (normal)"), s.relStrength != null ? (s.relStrength >= 0 ? "Beating" : "Trailing") + " Nifty by " + f(Math.abs(s.relStrength), 1) + " points over 6 months" : "Versus Nifty " + na, "Price is " + f(Math.abs(s.fromHigh), 0) + "% below its 52-week high"]],
  ];
  const rows = s.partial ? P.filter((p) => p[0] == "Momentum") : P;
  const have = [s.roe, s.de, s.salesGrowth, s.profitGrowth, s.pe].filter((x) => x != null).length;
  const ranked = rows.filter((p) => p[2] != null).sort((a, b) => b[2] - a[2]), top = ranked[0], low = ranked[ranked.length - 1];
  const col = (v) => (v >= 65 ? "--up" : v >= 45 ? "--wn" : "--dn");
  const asof = [
    s.partial ? "Technicals only: this stock has no results data, so the total equals its Momentum score." : "Results updated " + (D.updated ? new Date(D.updated).toLocaleDateString("en-IN") : "live from Yahoo Finance") + ".",
    LIVE ? (isOpen() ? "Price is live, about 15 minutes delayed." : "Price is the last close.") : "Price is from the last saved update.",
    "Data coverage " + (s.partial ? "price only" : have + " of 5 key numbers") + (have < 4 && !s.partial ? ": a low-coverage score is less reliable." : "."),
  ];
  return '<div class="card"><h3>Why this score? <span class="tag s">' + (sc.total == null ? "–" : sc.total) + "/100</span></h3>" +
    (top && low && top !== low ? '<p style="margin:0 0 8px">Strongest: <b class="up">' + top[0] + " (" + top[2] + ")</b>. Weakest: <b class=\"dn\">" + low[0] + " (" + low[2] + ")</b>.</p>" : "") +
    rows.map((p) => '<div style="margin:8px 0"><div class="wrow"><b>' + p[0] + "</b><span class=\"k\">" + (s.partial ? "100%" : f(p[1] * 100) + "% weight") + " · " + (p[2] == null ? "–" : p[2]) + '/100</span></div><div class="wbar"><i style="width:' + (p[2] || 0) + "%;background:var(" + col(p[2] || 0) + ')"></i></div><div class="k">' + p[3].map(esc).join(" · ") + "</div></div>").join("") +
    '<p class="d" style="margin-top:8px">' + asof.join(" ") + " Scores are rules of thumb, not predictions.</p></div>";
}
const sheet1 = sheet;
sheet = (s) => {
  const h = sheet1(s), m = '<div class="card"><h3>Price, trend and outlook</h3>';
  return h.includes(m) ? h.replace(m, () => why(s) + m) : h + why(s);
};
document.head.insertAdjacentHTML("beforeend", "<style>.wrow{display:flex;justify-content:space-between;gap:8px}.wbar{height:8px;border-radius:5px;background:var(--bd);overflow:hidden;margin:3px 0}.wbar i{display:block;height:100%;border-radius:5px;transition:width .4s}</style>");
