// v42: Ideas tab. Ranked stock ideas with a buy zone, stop, targets and position size, an action centre that
// combines your holdings with new ideas, and a ledger that tracks how each idea did afterwards.
// Rule-based ranking of candidates. It is not a prediction and not advice.
(() => {
const HZ = { swing: ["Swing", "days to weeks"], pos: ["Positional", "1 to 3 months"], long: ["Long term", "1 year or more"] };
// How much each factor counts, per horizon. Factors a stock has no data for are left out and the rest re-weighted.
const WT = {
  swing: { trend: .25, setup: .25, rr: .25, mom: .15, qual: .10 },
  pos: { trend: .25, setup: .15, rr: .15, mom: .15, qual: .15, growth: .075, value: .075 },
  long: { qual: .30, growth: .20, value: .15, trend: .20, mom: .05, rr: .10 },
};
const FN = { trend: "Trend", setup: "Setup", rr: "Reward vs risk", mom: "Strength vs Nifty", qual: "Quality", growth: "Growth", value: "Value" };
const ID = { h: ls("dl_ih") || "pos", n: 8, rows: null, bt: null, open: "" };
const clamp = (v, a = 0, b = 100) => Math.max(a, Math.min(b, v));
const cash = (v) => "₹" + f(v, 0);
const px1 = (v) => "₹" + f(v, 1);
const setup0 = () => ({ cap: 0, risk: 1, ...(ls("dl_icfg") || {}) });
const rules = () => ({ stock: 10, sector: 30, count: 20, ...(ls("dl_rules") || {}) });
const priceOf = (s) => (window.dlPx && dlPx(s)) || (get(s) && get(s).price) || (deep(s) && !deep(s).err ? deep(s).price : 0) || 0;

// ---------- data the tab needs ----------
function loadExtras() {
  if (ID.rows === null) {
    ID.rows = [];
    fetch("reversals.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({})).then((x) => { ID.rows = x.rows || []; softRender(); });
  }
  if (ID.bt === null) {
    ID.bt = 0;
    fetch("backtest.json").then((r) => (r.ok ? r.json() : null)).catch(() => null).then((x) => { ID.bt = x; softRender(); });
  }
}
// Everything worth a look: scored stocks first, then the best liquid chart setups from the full NSE scan.
function candidates() {
  const out = D.stocks.map((s) => ({ s: s.symbol, name: s.name, sector: s.sector, f: s }));
  const have = new Set(out.map((x) => x.s));
  (ID.rows || []).filter((r) => r.side === "bull" && (r.g === "A" || r.g === "B") && (r.to || 0) >= 10 && !have.has(r.s))
    .sort((a, b) => b.sc - a.sc).slice(0, 16).forEach((r) => out.push({ s: r.s, name: r.n, sector: "", f: null, row: r }));
  // best all-stock research picks (company statements scored in v48), so more than the 36 scored names get company factors
  if (window.dlFSTop) { const seen = new Set(out.map((x) => x.s)); dlFSTop(12, seen).forEach((x) => out.push({ s: x.sym, name: x.nm || x.sym, sector: x.secName === "Unknown" ? "" : x.secName, f: null, fs: x })); }
  return out;
}
function regime() {
  const a = deep("NIFTYBEES");
  if (!a || a.err) return { known: false, weak: false, text: "Checking the market trend…" };
  const d = a.ctx.dirs, weak = d.W < 0;
  return { known: true, weak, text: weak ? "Market trend is weak. Ideas are scored lower and sized at half." : "Market trend is supportive. Normal sizing.", lab: `Monthly: ${a.ctx.labels.M} · Weekly: ${a.ctx.labels.W} · Daily: ${a.ctx.labels.D}` };
}
const daysToResult = (s) => { const d = typeof CALD !== "undefined" && CALD && CALD.get(s); if (!d) return -1; return Math.ceil((new Date(d) - Date.now()) / 864e5); };

// ---------- entry, stop and targets ----------
function levels(a, h, pull) {
  const p = a.plan.bull, px = a.price, c = a.ctx, atr = Math.max(c.atrPct || 2, .8) / 100 * px;
  const hot = (c.rsiD || 0) > 72 || (c.ext50 || 0) > 14;
  const pb = p.pullback && p.pullback < px * .995 ? p.pullback : px - 1.5 * atr;
  let state, lo, hi;
  const calm = !hot && c.dirs.W >= 0 && c.dirs.M >= 0;
  if (hot) { state = "dip"; lo = pb * .985; hi = pb * 1.01; }
  else if (calm && (pull || h === "long")) { state = "now"; hi = px * 1.005; lo = Math.max(Math.min(pb, px * .99), px * .96); } // price is already at support, or a long-term buyer is starting a first part
  else if (p.triggered) { state = "now"; hi = px * 1.005; lo = Math.max(Math.min(pb, px * .99), px * .97); }
  else if (p.trigger <= px * 1.06) { state = "breakout"; lo = p.trigger; hi = p.trigger * 1.01; }
  else { state = "dip"; lo = pb * .985; hi = pb * 1.01; }
  const entry = state === "now" ? px : (lo + hi) / 2;
  let stop = h === "long" ? c.stopWide : p.stop;
  if (!(stop < lo * .99)) stop = lo - 1.5 * atr;
  const risk = entry - stop;
  let t1 = p.t1, t2 = p.t2;
  if (!(t1 > entry * 1.01)) t1 = entry + 1.2 * risk;
  if (!(t2 > t1)) t2 = entry + 2.5 * risk;
  return { state, lo, hi, entry, stop, t1, t2, risk, riskPct: risk / entry * 100, rr: (t1 - entry) / risk };
}

// ---------- scoring ----------
function score(c, h, rg) {
  const a = deep(c.s);
  if (!a || a.err) return { c, wait: !a };
  let s = c.f;
  const fx = window.dlFS && dlFS(c.s);                 // research row from v48 (company scores for every stock)
  if ((!s || s.partial) && fx && fx.cov >= 3 && fx.sc != null) {
    if (fx.ver === "AVOID" || fx.ver === "WEAK") return { c, a, out: "Company figures are weak (research verdict: " + fx.ver.toLowerCase() + ")." };
    s = { scores: { quality: fx.q, growth: fx.g, value: fx.v }, profitGrowth: fx.pg, pe: fx.pe, signals: [], fromFS: true };
  }
  const tech = !s || s.partial, d = a.ctx.dirs, why = [], warn = [], T = [];
  const ex = (t) => ({ c, a, out: t });
  if (s && s.signals && s.signals.includes("red_flag")) return ex("Results or debt show a warning.");
  if (a.turnover < 5) return ex("Too thinly traded (under ₹5 crore a day).");
  if (h === "long" ? d.M < 0 : d.W < 0 && d.M < 0) return ex(h === "long" ? "Monthly trend is down." : "Weekly and monthly trends are down.");
  if (h !== "long" && d.W < 0) return ex("Weekly trend is down.");
  const pullback = d.W >= 1 && d.M >= 0 && a.ctx.ext50 != null && a.ctx.ext50 > -4 && a.ctx.ext50 < 5 && a.ctx.rsiD >= 38 && a.ctx.rsiD <= 60 ? 72 : 0;
  const L = levels(a, h, pullback > 0), bull = a.rev.bull;
  const raw = d.M * .35 + d.W * .4 + d.D * .25;
  const rel = a.ret6m != null && D.niftyRet6m != null ? a.ret6m - D.niftyRet6m : null;
  let mom = rel == null ? null : clamp(50 + rel * 1.5);
  if (mom != null) { if (a.ctx.rsiD > 75) mom -= 15; if (a.ctx.ext50 > 18) mom -= 10; mom = clamp(mom); }
  const F = {
    trend: clamp(50 + raw * 25), setup: Math.max(bull.score || 0, pullback),
    rr: clamp((L.rr - .8) / 1.9 * 100), mom,
    qual: tech ? null : s.scores.quality, growth: tech ? null : s.scores.growth, value: tech ? null : s.scores.value,
  };
  const w = WT[h]; let num = 0, den = 0;
  for (const k in w) if (F[k] != null) { num += w[k] * F[k]; den += w[k]; }
  let conv = num / den;
  if (tech) { conv = Math.min(conv, 64); warn.push("No company results data here. Check the business yourself before buying."); }
  if (s && s.fromFS) warn.push("Company scores come from the all-stock research table, not the 36-stock scored list.");
  if (rg.weak) { conv -= h === "long" ? 3 : 8; warn.push("Market trend is weak."); }
  const dr = daysToResult(c.s);
  if (dr >= 0 && dr <= 7) { conv -= 10; warn.push(`Results in ${dr} day${dr === 1 ? "" : "s"}. Wait for them.`); }
  if (h !== "long" && L.rr < 1.2) { conv -= 10; warn.push(`Reward is only ${L.rr.toFixed(1)}× the risk.`); }
  if (L.riskPct > 12) warn.push(`Stop is ${f(L.riskPct, 0)}% away, so size is kept small.`);
  if (a.ctx.rsiD > 70) warn.push(`Already stretched (RSI ${f(a.ctx.rsiD, 0)}).`);
  if (a.ctx.volAnn > 45) warn.push(`Volatile (${f(a.ctx.volAnn, 0)}% a year). Size is cut.`);
  conv = Math.round(clamp(conv));
  // reasons: the strongest factors, in plain words
  if (F.qual != null && F.qual >= 65) why.push(`Company quality ${F.qual}/100`);
  if (F.growth != null && F.growth >= 65 && s.profitGrowth != null) why.push(`Profit ${s.profitGrowth >= 0 ? "up" : "down"} ${f(Math.abs(s.profitGrowth), 0)}% on last year`);
  if (F.value != null && F.value >= 70 && s.pe) why.push(`Reasonable value (PE ${f(s.pe, 1)})`);
  if (F.trend >= 62) why.push(`Trend: monthly ${a.ctx.labels.M.toLowerCase()}, weekly ${a.ctx.labels.W.toLowerCase()}`);
  if (F.setup >= 60) why.push(pullback && pullback >= bull.score ? "Healthy uptrend, price near its average" : `Grade ${bull.grade || "–"} reversal setup (${bull.score}/100)`);
  if (rel != null && rel >= 5) why.push(`Beating Nifty by ${f(rel, 0)}% over 6 months`);
  if (h !== "long" && L.rr >= 1.8) why.push(`Reward is ${L.rr.toFixed(1)}× the risk to the stop`);
  if (s && s.signals && s.signals.includes("result_performer")) why.push("Strong latest results");
  return { c, a, s, h, F, conv, L, why: why.slice(0, 4), warn: warn.slice(0, 4), tech, band: conv >= 72 ? "Strong" : conv >= 60 ? "Good" : conv >= 50 ? "Watch" : "" };
}

// ---------- how much to buy ----------
function size(r, P, cfg, rg) {
  const ru = rules(), cap = cfg.cap || (P && P.total) || 500000, L = r.L, h = r.h;
  const own = P && P.L.find((x) => x.h.s === r.c.s), ownW = own ? own.w : 0;
  const secW = P && r.c.sector ? (P.sec[r.c.sector] || 0) : 0;
  const m = (rg.weak ? .5 : 1) * (r.a.ctx.volAnn > 45 ? .7 : 1);
  let pct;
  if (h === "long") pct = Math.min({ Strong: 4, Good: 3, Watch: 2 }[r.band], ru.stock) * m;
  else pct = Math.min(ru.stock, (cap * cfg.risk / 100 * m / L.risk * L.entry) / cap * 100);
  let note = "";
  const room = ru.stock - ownW, sroom = ru.sector - secW;
  if (own && room <= .5) { pct = 0; note = `You already hold ${f(ownW, 1)}%, at your ${ru.stock}% limit.`; }
  else if (own) { pct = Math.min(pct, room); note = `You hold ${f(ownW, 1)}% already. This is the top-up.`; }
  if (pct > 0 && P && r.c.sector && sroom <= 0) { pct = 0; note = `${r.c.sector} is already ${f(secW, 0)}% of your portfolio, over your ${ru.sector}% limit.`; }
  else if (pct > 0 && P && r.c.sector) pct = Math.min(pct, sroom);
  const q = Math.floor(cap * pct / 100 / L.entry);
  return { q, val: q * L.entry, pct: q * L.entry / cap * 100, risk: q * L.risk, riskPct: q * L.risk / cap * 100, note, cap, first: h === "long" ? Math.ceil(q / 3) : Math.ceil(q / 2) };
}

// ---------- ledger ----------
const ledger = () => ls("dl_ledger") || [];
window.dlIdeaTrack = (sym) => {
  const r = (ID.last || []).find((x) => x.c.s === sym); if (!r) return;
  const l = ledger(); if (l.some((x) => x.s === sym && !x.done)) { toast(sym + " is already tracked.", "warn"); return; }
  l.unshift({ s: sym, d: new Date().toISOString().slice(0, 10), p: priceOf(sym), e: +r.L.entry.toFixed(2), st: +r.L.stop.toFixed(2), t1: +r.L.t1.toFixed(2), t2: +r.L.t2.toFixed(2), h: r.h, cv: r.conv });
  ls("dl_ledger", l.slice(0, 60)); toast("Tracking " + sym + ". Results appear under Tracked ideas.", "ok"); render();
};
window.dlIdeaDrop = (i) => { const l = ledger(); l.splice(i, 1); ls("dl_ledger", l); render(); };
window.dlIdeaAlert = (sym) => {
  const r = (ID.last || []).find((x) => x.c.s === sym); if (!r || typeof AL === "undefined") return;
  const add = (p, up) => { p = +p.toFixed(1); if (!AL.some((x) => x.s === sym && x.p === p && x.up === up && !x.hit)) AL.push({ s: sym, p, up }); };
  add(r.L.stop, false);
  if (r.L.state === "breakout") add(r.L.lo, true); else if (r.L.state === "dip") add(r.L.hi, false);
  ls("dl_alerts", AL); toast("Alerts set for " + sym + ". They work while this site is open.", "ok"); render();
};
window.dlIdeaSet = (k, v) => { if (k === "h") { ID.h = v; ls("dl_ih", v); ID.n = 8; } else { const c = setup0(); c[k] = Math.max(0, +v || 0); ls("dl_icfg", c); } render(); };
window.dlIdeaMore = () => { ID.n += 8; render(); };
window.dlIdeaOpen = (s) => { ID.open = ID.open === s ? "" : s; render(); };

function ledgerView() {
  const l = ledger(); if (!l.length) return "";
  const rows = l.map((x, i) => {
    const now = priceOf(x.s), ret = x.p && now ? (now / x.p - 1) * 100 : null;
    const st = !now ? "No price" : now <= x.st ? "Hit stop" : now >= x.t2 ? "Hit target 2" : now >= x.t1 ? "Hit target 1" : "Open";
    const days = Math.max(0, Math.round((Date.now() - new Date(x.d)) / 864e5));
    return { x, i, now, ret, st, days };
  });
  const done = rows.filter((r) => r.ret != null), win = done.filter((r) => r.ret > 0).length;
  const avg = done.length ? done.reduce((t, r) => t + r.ret, 0) / done.length : 0;
  return `<div class="card"><h3>Tracked ideas</h3><p class="d">${done.length ? `${win} of ${done.length} are above the price you tracked them at. Average ${avg >= 0 ? "+" : "−"}${f(Math.abs(avg), 1)}%.` : "Waiting for prices."} Status checks the latest price only, so a stop or target touched between your visits is not caught.</p>
  <div class="tw"><table><tr><th>Stock</th><th>Tracked</th><th>Now</th><th>Change</th><th>Status</th><th></th></tr>${rows.map((r) => `<tr><td><a style="cursor:pointer" data-s="${esc(r.x.s)}" onclick="openStock(this.dataset.s)">${esc(r.x.s)}</a><br><span class="k">${HZ[r.x.h][0]} · score ${r.x.cv}</span></td><td>${px1(r.x.p)}<br><span class="k">${r.days}d ago</span></td><td>${r.now ? px1(r.now) : "–"}</td><td>${r.ret == null ? "–" : pc(r.ret)}</td><td class="${r.st === "Hit stop" ? "dn" : /target/.test(r.st) ? "up" : ""}">${r.st}</td><td><button class="btn g" aria-label="Stop tracking ${esc(r.x.s)}" onclick="dlIdeaDrop(${r.i})">✕</button></td></tr>`).join("")}</table></div></div>`;
}

// ---------- views ----------
const bandCls = { Strong: "up", Good: "", Watch: "wn" };
function ideaCard(r, P, cfg, rg) {
  const L = r.L, z = size(r, P, cfg, rg), tr = ledger().some((x) => x.s === r.c.s && !x.done), open = ID.open === r.c.s;
  const when = L.state === "now" ? `Buy zone now: ${px1(L.lo)} to ${px1(L.hi)}` : L.state === "breakout" ? `Buy on a daily close above ${px1(L.lo)}` : `Wait for a dip to ${px1(L.lo)} to ${px1(L.hi)}`;
  const buy = z.q > 0
    ? `<b>${r.h === "long" ? `Buy ${z.q} in three parts (first ${z.first})` : `Buy ${z.q} in two parts (first ${z.first}, the rest once it holds above the entry)`}</b> · ${cash(z.val)} · ${f(z.pct, 1)}% of ${cash(z.cap)}${r.h === "long" ? "" : `<br><span class="k">If stopped out you lose about ${cash(z.risk)} (${f(z.riskPct, 2)}% of capital).</span>`}`
    : `<b>No new buy.</b> ${esc(z.note || "Too small for your capital at this stop distance.")}`;
  return `<div class="card idc"><div class="idh"><div class="idn ${bandCls[r.band]}" title="Conviction score out of 100"><b>${r.conv}</b><span>${r.band}</span></div>
  <div style="flex:1;min-width:0"><b style="cursor:pointer" data-s="${esc(r.c.s)}" onclick="openStock(this.dataset.s)">${esc(r.c.s)}</b> <span class="k">${esc(r.c.name || "")}${r.c.sector ? " · " + esc(r.c.sector) : ""}</span>${r.tech ? ' <span class="tag">Chart only</span>' : ""}${tr ? ' <span class="tag s">Tracked</span>' : ""}<br>${px1(r.a.price)} <span class="k">${when}</span></div></div>
  <div class="idl"><div><span class="k">Stop</span><b class="dn">${px1(L.stop)}</b><span class="k">${f(L.riskPct, 1)}% below</span></div>${r.h === "long" ? `<div><span class="k">Review level</span><b>${px1(r.a.ctx.stopWide)}</b><span class="k">weekly close</span></div>` : `<div><span class="k">Target 1</span><b class="up">${px1(L.t1)}</b><span class="k">${L.rr.toFixed(1)}× risk</span></div><div><span class="k">Target 2</span><b class="up">${px1(L.t2)}</b><span class="k">stretch</span></div>`}</div>
  <p style="margin:8px 0 4px">${buy}</p>
  ${r.why.length ? `<p class="d" style="margin:4px 0">${r.why.map((t) => "✓ " + esc(t)).join("<br>")}</p>` : ""}${r.warn.length ? `<p class="wn" style="margin:4px 0;font-size:12px">${r.warn.map((t) => "⚠ " + esc(t)).join("<br>")}</p>` : ""}
  ${z.note && z.q > 0 ? `<p class="k" style="margin:4px 0">${esc(z.note)}</p>` : ""}
  <div class="row" style="margin-top:6px"><button class="chip" data-s="${esc(r.c.s)}" onclick="openStock(this.dataset.s)">Full report</button><button class="chip" data-s="${esc(r.c.s)}" onclick="dlIdeaAlert(this.dataset.s)">Set alerts</button>${tr ? "" : `<button class="chip" data-s="${esc(r.c.s)}" onclick="dlIdeaTrack(this.dataset.s)">Track this idea</button>`}<button class="chip" data-s="${esc(r.c.s)}" onclick="dlIdeaOpen(this.dataset.s)">${open ? "Hide" : "Why this score"}</button></div>
  ${open ? `<div class="idf">${Object.keys(WT[r.h]).filter((k) => r.F[k] != null).map((k) => `<div class="k">${FN[k]} · weight ${f(WT[r.h][k] * 100, 0)}%</div><div class="idb"><i style="width:${Math.round(r.F[k])}%"></i><span>${Math.round(r.F[k])}</span></div>`).join("")}<p class="d">Weighted average of the bars, then adjusted for market trend, upcoming results and thin reward. Missing factors are left out.</p></div>` : ""}</div>`;
}

function actionCenter(P, picks, cfg, rg) {
  const items = []; // [priority, symbol, text]
  if (!H.length) items.push([5, "", "Import your holdings in the Portfolio tab to get sell, trim and top-up actions here."]);
  else if (!P) items.push([5, "", "Checking your holdings…"]);
  else {
    for (const x of P.L) {
      const k = x.h.s, dr = daysToResult(k);
      if (x.a.price < x.a.ctx.stopWide) items.push([0, k, `<b>${esc(k)}</b> is below its review level ${px1(x.a.ctx.stopWide)}. Re-check why you hold it.`]);
      if (/EXIT|TRIM/.test(x.act) && x.q) items.push([1, k, `<b>${x.act === "EXIT" ? "Sell" : "Trim"} ${x.q} ${esc(k)}.</b> ${esc(x.why[x.why.length - 1] || "")}`]);
      if (dr >= 0 && dr <= 7) items.push([2, k, `<b>${esc(k)}</b> reports results in ${dr} day${dr === 1 ? "" : "s"}. Avoid new orders on it before then.`]);
    }
    P.L.filter((x) => x.act === "ADD" && x.first).slice(0, 2).forEach((x) => items.push([3, x.h.s, `<b>Add to ${esc(x.h.s)}:</b> first ${x.first} near ${px1(x.at)}. ${esc(x.why[x.why.length - 1] || "")}`]));
  }
  const ready = picks.filter((r) => r.L.state === "now" && size(r, P, cfg, rg).q > 0).slice(0, 3);
  ready.forEach((r) => { const z = size(r, P, cfg, rg); items.push([4, r.c.s, `<b>New idea: ${esc(r.c.s)}</b> (score ${r.conv}). Buy ${z.first} now, stop ${px1(r.L.stop)}. ${HZ[r.h][0]} idea.`]); });
  if (rg.known && rg.weak) items.push([2, "", "<b>Market trend is weak.</b> Add slowly and keep more cash than usual."]);
  items.sort((a, b) => a[0] - b[0]);
  const tag = ["Review", "Sell", "Watch", "Add", "Idea", "Start"];
  return `<div class="card hero"><h3>What to do now</h3>${items.slice(0, 9).map(([n, k, t]) => `<div class="td" ${k ? `data-s="${esc(k)}" onclick="openStock(this.dataset.s)"` : ""}><span class="tag ${n <= 1 ? "b" : n >= 3 ? "s" : ""}">${tag[n]}</span> ${t}</div>`).join("") || "<p>Nothing needs action today.</p>"}<p class="d" style="margin-top:8px">Sell and trim lines come from the same rules as My Analysis. New ideas are the best Buy-zone-now picks for your horizon.</p></div>`;
}

function reality() {
  const S = ID.bt && ID.bt.S; if (!S) return "";
  const a = S.bullA, all = S.all, ar = a ? a.win / a.n * 100 : null, br = all ? all.win / all.n * 100 : null;
  return `<div class="card"><h3>Reality check</h3><p class="d" style="margin:0">In this app's own test, Grade A turning-up setups were higher 3 months later ${ar != null ? f(ar, 0) + "% of the time (" + a.n + " cases)" : "–"}, against ${br != null ? f(br, 0) + "%" : "–"} for any stock on any day. A chart setup on its own is not a reliable edge, which is why Ideas also needs trend, company quality and a defined loss. Past tests ignore costs and delisted stocks, and the score itself has not been back-tested. Use Track this idea to see how it does from today.</p></div>`;
}

function ideasView() {
  loadExtras();
  const cfg = setup0(), rg = regime(), P = H.length ? ltPlan() : null, h = ID.h, cand = candidates().filter((c) => h !== "long" || c.f);
  const res = cand.map((c) => score(c, h, rg));
  const waiting = res.filter((r) => r.wait).length;
  const picks = res.filter((r) => r.conv >= 50).sort((a, b) => b.conv - a.conv);
  const out = res.filter((r) => r.out);
  ID.last = picks;
  const ready = picks.filter((r) => r.L.state === "now"), later = picks.filter((r) => r.L.state !== "now");
  const list = (arr) => arr.slice(0, ID.n).map((r) => ideaCard(r, P, cfg, rg)).join("");
  const chip = (k) => `<button class="chip ${h === k ? "on" : ""}" onclick="dlIdeaSet('h','${k}')">${HZ[k][0]}<br><span style="font-size:11px;opacity:.8">${HZ[k][1]}</span></button>`;
  const cap = cfg.cap || (P && P.total) || 500000;
  return `<div class="card"><h3>Ideas</h3><p class="d">Ranked candidates with where to buy, where to get out, and how many to buy. ${h === "long" ? "Long-term ideas use only stocks with company results data. " : ""}${regimeLine(rg)}</p>
  <div class="row">${chip("swing")}${chip("pos")}${chip("long")}</div>
  <div class="row" style="margin-top:8px"><label>Your capital (₹)<input type="number" min="0" value="${Math.round(cap)}" onchange="dlIdeaSet('cap',this.value)" style="width:120px"></label>${h === "long" ? "" : `<label>Risk per trade (%)<input type="number" min="0.1" max="5" step="0.1" value="${cfg.risk}" onchange="dlIdeaSet('risk',this.value)" style="width:90px"></label>`}</div>
  ${waiting ? `<p class="d" style="margin:8px 0 0">Analysing charts: ${res.length - waiting} of ${res.length} done. The list fills in as they load.</p>` : ""}</div>
  ${actionCenter(P, picks, cfg, rg)}
  <h3>Buy zone now (${ready.length})</h3>${list(ready) || '<div class="card"><p class="d">Nothing is in a buy zone for this horizon right now. That is a normal answer.</p></div>'}
  <h3>Good, but wait for the price (${later.length})</h3>${list(later) || '<div class="card"><p class="d">None.</p></div>'}
  ${picks.length > ID.n ? '<button class="chip" onclick="dlIdeaMore()">Show more</button>' : ""}
  ${ledgerView()}${reality()}
  <details class="card"><summary><b>Not now (${out.length})</b></summary>${out.map((r) => `<div class="mv" data-s="${esc(r.c.s)}" onclick="openStock(this.dataset.s)"><b>${esc(r.c.s)}</b><span class="k">${esc(r.out)}</span></div>`).join("") || '<p class="d">None.</p>'}<p class="d">Stocks left out of the ranking for the chosen horizon, and why. Scores under 50 are not listed.</p></details>
  <p class="d">Company scores exist for ${D.stocks.length} large stocks. Other names come from the full NSE chart scan and are limited to a score of 64, so they never rank as Strong. Conviction is a ranking by this app's rules, not a chance of profit. Not investment advice; the author is not SEBI registered.</p>`;
}
const regimeLine = (rg) => `<span class="${rg.known ? (rg.weak ? "dn" : "up") : ""}">${esc(rg.text)}</span>${rg.lab ? `<br><span class="k">${esc(rg.lab)}</span>` : ""}`;

// ---------- hook into the app ----------
TABV.Ideas = ideasView;
window.dlIdeas = { score, levels, size, WT };
document.head.insertAdjacentHTML("beforeend", "<style>" + [
  ".idh{display:flex;gap:12px;align-items:center;margin-bottom:8px}.idn{flex:none;width:58px;height:58px;border-radius:50%;border:3px solid var(--bd);display:flex;flex-direction:column;align-items:center;justify-content:center;line-height:1.05}.idn b{font-size:20px}.idn span{font-size:10px;color:var(--mu)}.idn.up{border-color:var(--up)}.idn.wn{border-color:var(--wn)}.idn:not(.up):not(.wn){border-color:var(--ac)}",
  ".idl{display:grid;grid-template-columns:repeat(auto-fit,minmax(96px,1fr));gap:8px;background:var(--bg);border-radius:10px;padding:8px 10px}.idl div{display:flex;flex-direction:column}.idl b{font-size:16px}",
  ".idf{margin-top:8px;border-top:1px solid var(--bd);padding-top:8px}.idb{position:relative;height:18px;border-radius:6px;background:var(--bg);margin:2px 0 8px;overflow:hidden}.idb i{position:absolute;inset:0 auto 0 0;background:var(--ac);opacity:.85}.idb span{position:relative;font-size:11px;padding-left:6px;line-height:18px;color:var(--tx)}",
  "details.card summary{cursor:pointer}.chip.on{background:var(--ac);color:#fff;border-color:var(--ac)}",
].join("\n") + "</style>");
if (tab === "Ideas") render();
})();
