// v14 (Batch 1): smooth rendering, new navigation, Market Pulse home, command palette (Ctrl+K), toasts, theme switch.
// Loaded last, wraps the older layers without changing them.

// ---------- 1. Smooth, error-proof rendering ----------
const UI = { t: 0, last: 0, tm: 0, dirty: false, top: false };
["click", "change", "input", "keydown", "touchstart"].forEach((e) => document.addEventListener(e, () => { UI.t = Date.now(); }, true));
// Tabs drawn by later files register their view here (null until that file has loaded).
const TABV = { Ideas: null };
const render0 = render;
render = function () {
  const bg = Date.now() - UI.t > 150; // true when a timer or a data load asked for the redraw, not the person
  if (bg) {
    if (document.hidden) { UI.dirty = true; return; }
    if (tab === "Charts" && $("cv") && $("cv").firstChild) return; // never rebuild a chart the person is looking at
    const wait = 1200 - (Date.now() - UI.last);
    if (wait > 0) { clearTimeout(UI.tm); UI.tm = setTimeout(render, wait); return; }
  }
  UI.last = Date.now();
  const y = window.scrollY;
  try {
    if (tab === "Pulse") { $("app").innerHTML = pulse(); pulseLoad(); }
    else if (tab in TABV) $("app").innerHTML = TABV[tab] ? TABV[tab]() : '<div class="card"><p class="d">Loading…</p></div>';
    else render0();
  } catch (e) {
    console.error(e);
    $("app").innerHTML = '<div class="card"><h3>This page hit a problem</h3><p class="d">' + esc(e && e.message || e) + '</p><button class="btn" onclick="location.reload()">Reload</button></div>';
  }
  if (UI.top) { window.scrollTo(0, 0); UI.top = false; } else window.scrollTo(0, y);
};
const poll0 = poll;
poll = function () { if (document.hidden) return; return poll0(); };
document.addEventListener("visibilitychange", () => { if (!document.hidden && UI.dirty) { UI.dirty = false; render(); } });

// ---------- 2. Toasts, offline notice ----------
function toast(m, k) {
  let b = $("toasts");
  if (!b) { b = document.createElement("div"); b.id = "toasts"; document.body.appendChild(b); }
  const t = document.createElement("div"); t.className = "toast " + (k || ""); t.textContent = m; b.appendChild(t);
  setTimeout(() => t.classList.add("out"), 3200); setTimeout(() => t.remove(), 3700);
}
window.alert = (m) => toast(String(m), "warn");
window.addEventListener("offline", () => toast("You are offline. Showing saved data.", "warn"));
window.addEventListener("online", () => { toast("Back online.", "ok"); poll(); });

// ---------- 3. Theme ----------
let TH = ls("dl_theme") || "auto";
function applyTheme() {
  document.documentElement.dataset.theme = TH;
  const dark = TH === "dark" || (TH === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  const m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = dark ? "#0d1117" : "#0b6b5c";
  const b = $("thb"); if (b) b.textContent = TH === "auto" ? "🌓" : TH === "dark" ? "🌙" : "☀️";
}
function cycleTheme() { TH = { auto: "light", light: "dark", dark: "auto" }[TH]; ls("dl_theme", TH); applyTheme(); toast("Theme: " + TH, "ok"); }

// ---------- 4. Navigation: 4 main tabs + More ----------
const ICON = { Pulse: "📊", Portfolio: "💼", "My Analysis": "🧠", Stocks: "📈", Reversals: "🔄", News: "📰", Alerts: "🔔", Builder: "🏗️", "All NSE": "🗂️", Company: "🏢", Upcoming: "📅", Charts: "🕯️", Screener: "🔎", Signals: "⚡", Sectors: "🧩", Ideas: "🎯", Compare: "⚖️", Tax: "🧾" };
const PRI = ["Pulse", "Portfolio", "Ideas", "My Analysis", "Stocks", "Reversals", "News"], PM = ["Pulse", "Portfolio", "Ideas", "Stocks"];
MAIN.splice(0, MAIN.length, ...PRI);
EXTRA.splice(0, EXTRA.length, "Alerts", "Builder", "All NSE", "Company", "Upcoming", "Charts", "Screener", "Signals", "Sectors", "Compare");
TABS.splice(0, TABS.length, ...MAIN, ...EXTRA);
const small = () => matchMedia("(max-width:720px)").matches;
nav = function () {
  const hide = (t) => (PM.includes(t) ? "" : " x"), moreOn = small() ? !PM.includes(tab) : EXTRA.includes(tab);
  $("nav").innerHTML = PRI.map((t) => '<button class="' + (t == tab ? "on" : "") + hide(t) + '" onclick="go(\'' + t + '\')"><i>' + ICON[t] + "</i><span>" + t + "</span></button>").join("") +
    '<button class="' + (moreOn ? "on" : "") + '" onclick="openMore()"><i>⋯</i><span>More</span></button>';
};
const go0 = go;
go = function (t) {
  UI.top = true; UI.t = Date.now(); go0(t);
  const h = "#/" + encodeURIComponent(t); if (location.hash !== h) history.replaceState(null, "", h);
};
matchMedia("(max-width:720px)").addEventListener("change", () => nav());
window.addEventListener("hashchange", () => { const h = decodeURIComponent((location.hash || "").replace(/^#\/?/, "")); if (h && h !== tab && TABS.includes(h)) go(h); });

// generic bottom sheet / overlay
function ov2(html, cls) {
  closeOv();
  const d = document.createElement("div"); d.id = "ov2"; d.className = "ov"; d.onclick = (e) => { if (e.target === d) closeOv(); };
  d.innerHTML = '<div class="sheet ' + (cls || "") + '" role="dialog" aria-modal="true" style="max-width:560px">' + html + "</div>"; document.body.appendChild(d);
}
function closeOv() { const d = $("ov2"); if (d) d.remove(); }
function openMore() {
  // Phones show 4 tabs in the bar, so everything else lives here. Desktop shows every primary tab in the bar.
  const list = small() ? PRI.filter((t) => !PM.includes(t)).concat(EXTRA) : EXTRA;
  const tile = (t) => '<button class="tile' + (t == tab ? " on" : "") + '" onclick="closeOv();go(\'' + t + '\')"><i>' + (ICON[t] || "📄") + "</i>" + t + "</button>";
  ov2('<div class="sh"><h3 aria-label="All tools">All tools</h3><button class="shx" aria-label="Close" onclick="closeOv()">✕</button></div><div class="sb"><div class="tiles">' + list.map(tile).join("") + "</div></div>", "more");
}

// ---------- 5. Command palette (Ctrl/Cmd+K or "/") ----------
let ALLN = null; const PAL = { sel: 0, items: [] };
const recent = () => ls("dl_recent") || [];
const pushRecent = (s) => ls("dl_recent", [s, ...recent().filter((x) => x != s)].slice(0, 6));
function palOpen() {
  if ($("pal")) return;
  const d = document.createElement("div"); d.id = "pal"; d.className = "ov pal-bg"; d.onclick = (e) => { if (e.target === d) palClose(); };
  d.innerHTML = '<div class="pal"><input id="pq" autocomplete="off" spellcheck="false" placeholder="Search a stock, company or page…"><div id="pr"></div><div class="palf">↑ ↓ move · Enter open · Esc close</div></div>';
  document.body.appendChild(d); $("pq").addEventListener("input", palList); $("pq").addEventListener("keydown", palKey); $("pq").focus();
  if (ALLN === null) { ALLN = 0; fetch("all.json").then((r) => (r.ok ? r.json() : [])).catch(() => []).then((x) => { ALLN = x; if ($("pal")) palList(); }); }
  palList();
}
function palClose() { const d = $("pal"); if (d) d.remove(); }
function palList() {
  const q = $("pq").value.trim(), Q = q.toLowerCase(), items = [];
  if (!q) {
    recent().forEach((s) => items.push({ k: "stock", s, t: s, d: (get(s) && get(s).name) || "Recent" }));
    ["Pulse", "Portfolio", "Reversals", "Stocks", "News"].forEach((t) => items.push({ k: "tab", s: t, t: ICON[t] + " " + t, d: "Go to page" }));
  } else {
    TABS.filter((t) => t.toLowerCase().includes(Q)).slice(0, 3).forEach((t) => items.push({ k: "tab", s: t, t: ICON[t] + " " + t, d: "Go to page" }));
    const seen = new Set();
    D.stocks.filter((s) => (s.symbol + " " + s.name + " " + s.sector).toLowerCase().includes(Q)).sort((a, b) => (a.symbol.toLowerCase().startsWith(Q) ? 0 : 1) - (b.symbol.toLowerCase().startsWith(Q) ? 0 : 1)).slice(0, 6).forEach((s) => { seen.add(s.symbol); items.push({ k: "stock", s: s.symbol, t: s.symbol, d: s.name + " · " + s.sector, p: s }); });
    if (ALLN && ALLN.length) ALLN.filter((x) => !seen.has(x[0]) && (x[0] + " " + x[1]).toLowerCase().includes(Q)).slice(0, 6).forEach((x) => { seen.add(x[0]); items.push({ k: "live", s: x[0].replace(".BO", ""), t: x[0], d: x[1] }); });
    const c = cleanSym(q);
    if (SYMRE.test(c) && !seen.has(c)) items.push({ k: "live", s: c, t: "Analyse " + c + " live", d: "Any NSE symbol, technicals + results" });
  }
  PAL.items = items; PAL.sel = Math.min(PAL.sel, Math.max(0, items.length - 1));
  $("pr").innerHTML = items.map((x, i) => '<div class="pi' + (i == PAL.sel ? " on" : "") + '" data-i="' + i + '" onclick="palRun(' + i + ')"><b>' + esc(x.t) + "</b><span>" + esc(x.d) + "</span>" + (x.p ? pc(x.p.chg1d) : "") + "</div>").join("") || '<div class="pi"><span>No match. Type an NSE symbol to analyse it live.</span></div>';
}
function palKey(e) {
  if (e.key === "ArrowDown") { PAL.sel = Math.min(PAL.items.length - 1, PAL.sel + 1); palList(); e.preventDefault(); }
  else if (e.key === "ArrowUp") { PAL.sel = Math.max(0, PAL.sel - 1); palList(); e.preventDefault(); }
  else if (e.key === "Enter") { palRun(PAL.sel); e.preventDefault(); }
}
function palRun(i) {
  const x = PAL.items[i]; if (!x) return; palClose();
  if (x.k === "tab") go(x.s); else { pushRecent(x.s); get(x.s) ? openS(x.s) : liveOpen(x.s); }
}
async function liveOpen(sym) {
  toast("Analysing " + sym + "…");
  try {
    const x = await jget("/api/stock/" + encodeURIComponent(sym));
    if (!get(x.symbol)) D.stocks.push(x);
    const c = ls("dl_custom") || []; if (!c.includes(x.symbol)) { c.push(x.symbol); ls("dl_custom", c); }
    render(); openS(x.symbol);
  } catch (e) { toast("Could not analyse " + sym + ". Check the NSE symbol.", "bad"); }
}
document.addEventListener("keydown", (e) => {
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement && document.activeElement.tagName);
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); $("pal") ? palClose() : palOpen(); }
  else if (e.key === "/" && !typing) { e.preventDefault(); palOpen(); }
  else if (e.key === "Escape") { if ($("pal")) palClose(); else if ($("ov2")) closeOv(); else if ($("modal").innerHTML) $("modal").innerHTML = ""; }
});

// ---------- 6. Market Pulse (new home) ----------
const PU = { q: null, h: null, at: 0, busy: false };
function pulseLoad() {
  if (PU.busy || Date.now() - PU.at < (isOpen() ? 25e3 : 3e5)) return;
  PU.busy = true;
  Promise.all([
    fetch("/api/quotes?symbols=").then((r) => (r.ok ? r.json() : null)).catch(() => null),
    PU.h ? null : fetch("/api/indices").then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ]).then(([q, h]) => { if (q) PU.q = q; if (h && h.indices) PU.h = h.indices; PU.at = Date.now(); PU.busy = false; if (tab === "Pulse") render(); });
}
const spk = (a, up) => {
  if (!a || a.length < 2) return "";
  const lo = Math.min(...a), hi = Math.max(...a), w = 120, h = 34;
  return '<svg viewBox="0 0 ' + w + " " + h + '" class="spk"><polyline fill="none" stroke="var(' + (up ? "--up" : "--dn") + ')" stroke-width="1.6" stroke-linejoin="round" points="' +
    a.map((v, i) => (i / (a.length - 1) * w).toFixed(1) + "," + (h - 2 - (v - lo) / (hi - lo || 1) * (h - 4)).toFixed(1)).join(" ") + '"/></svg>';
};
function vixNote(v) {
  if (v == null) return ["–", "VIX not available right now."];
  if (v < 13) return ["Very calm", "Traders expect small moves. Good for steady buying, but calm markets can turn suddenly."];
  if (v < 18) return ["Normal", "Traders expect ordinary day-to-day swings."];
  if (v < 25) return ["Nervous", "Traders expect bigger swings. Buy in smaller parts and keep stop-losses."];
  return ["Fearful", "Traders expect sharp moves. Protect capital first; avoid adding big positions."];
}
function pulse() {
  const S = D.stocks.filter((s) => s.price != null), M = S.filter((s) => s.chg1d != null), n = M.length;
  const up = M.filter((s) => s.chg1d > 0).length, dn = M.filter((s) => s.chg1d < 0).length;
  const a2 = S.length ? S.filter((s) => s.above200).length / S.length * 100 : 0;
  const ix = PU.q && PU.q.indices || [], vix = (ix.find((x) => x.name === "India VIX") || {}).price, vn = vixNote(vix);
  const sc = Math.round(0.45 * (n ? up / n * 100 : 50) + 0.35 * a2 + 0.2 * (vix == null ? 50 : Math.max(0, Math.min(100, (28 - vix) / 18 * 100))));
  const mood = sc >= 70 ? "Strong" : sc >= 55 ? "Positive" : sc >= 45 ? "Mixed" : sc >= 30 ? "Weak" : "Fearful", mc = sc >= 55 ? "up" : sc >= 45 ? "wn" : "dn";
  const nf = ix.find((x) => x.name === "Nifty 50");
  const words = n
    ? "Market mood is <b class=\"" + mc + '">' + mood + "</b>. " + (nf ? "Nifty 50 is " + (nf.chg >= 0 ? "up " : "down ") + f(Math.abs(nf.chg), 2) + "% today. " : "") + up + " of " + n + " tracked stocks are up and " + f(a2) + "% trade above their 200-day average" + (vix != null ? ". India VIX " + f(vix, 1) + " (" + vn[0].toLowerCase() + "): " + vn[1] : ".")
    : "Loading stock data…";
  // index cards
  const names = PU.h ? PU.h : ix.map((x) => ({ name: x.name, c: null }));
  const cards = names.filter((x) => x.name !== "India VIX").map((x) => {
    const lv = ix.find((y) => y.name === x.name), c = x.c, last = lv ? lv.price : c && c.at(-1), chg = lv ? lv.chg : c && c.length > 1 ? (c.at(-1) / c.at(-2) - 1) * 100 : null;
    const pos = c && c.length > 20 ? (last - Math.min(...c)) / (Math.max(...c) - Math.min(...c) || 1) * 100 : null, r6 = c && c.length > 127 ? (c.at(-1) / c.at(-127) - 1) * 100 : null;
    return '<div class="card idxc"><div class="k">' + esc(x.name) + '</div><div class="v">' + f(last, 1) + "</div><div>" + pc(chg) + "</div>" + spk(c && c.slice(-120), (r6 == null ? chg : r6) >= 0) +
      '<div class="k">' + (r6 != null ? "6M " + (r6 >= 0 ? "+" : "") + f(r6, 1) + "%" : "") + (pos != null ? " · 52W position " + f(pos) + "%" : "") + "</div></div>";
  }).join("") || '<div class="card sk" style="height:90px"></div>'.repeat(3);
  // sectors heatmap
  const sec = {}; M.forEach((s) => (sec[s.sector] = sec[s.sector] || []).push(s));
  const tiles = Object.entries(sec).map(([k, a]) => ({ k, n: a.length, v: a.reduce((t, s) => t + s.chg1d, 0) / a.length, top: [...a].sort((x, y) => y.chg1d - x.chg1d)[0] })).sort((a, b) => b.v - a.v).map((t) => {
    const al = Math.min(0.85, 0.15 + Math.abs(t.v) / 3 * 0.7), col = t.v >= 0 ? "10,125,59" : "192,57,43";
    return '<button class="heat" data-sec="' + esc(t.k) + '" onclick="AS.q=this.dataset.sec;AS.show=\'all\';go(\'Stocks\')" style="background:rgba(' + col + "," + al.toFixed(2) + ');color:' + (al > 0.5 ? "#fff" : "var(--tx)") + '"><b>' + esc(t.k) + "</b><span>" + (t.v >= 0 ? "+" : "") + f(t.v, 2) + "%</span><small>" + t.n + (t.n == 1 ? " stock" : " stocks") + " · best " + esc(t.top.symbol) + "</small></button>";
  }).join("");
  // movers
  const srt = [...M].sort((a, b) => b.chg1d - a.chg1d), mv = (a) => a.map((s) => '<div class="mv" data-s="' + esc(s.symbol) + '" onclick="openS(this.dataset.s)"><b>' + esc(s.symbol) + '</b><span class="k">₹' + f(s.price, 1) + "</span>" + pc(s.chg1d) + "</div>").join("");
  // my day
  let day = 0, prevV = 0, best = null, worst = null;
  H.forEach((h) => { const s = get(h.s); if (!s || s.chg1d == null) return; const pv = s.price / (1 + s.chg1d / 100), d = h.q * (s.price - pv); day += d; prevV += h.q * pv; if (!best || s.chg1d > best.c) best = { s: h.s, c: s.chg1d }; if (!worst || s.chg1d < worst.c) worst = { s: h.s, c: s.chg1d }; });
  const mine = H.length && prevV ? '<div class="card"><h3>Your portfolio today</h3><div class="grid"><div><div class="k">Today\'s change</div><div class="v ' + (day >= 0 ? "up" : "dn") + '">' + (day >= 0 ? "+" : "−") + "₹" + f(Math.abs(day)) + '</div></div><div><div class="k">In percent</div><div class="v">' + pc(day / prevV * 100) + "</div></div>" + (best ? '<div><div class="k">Best</div><div class="v">' + esc(best.s) + " " + pc(best.c) + "</div></div>" : "") + (worst ? '<div><div class="k">Weakest</div><div class="v">' + esc(worst.s) + " " + pc(worst.c) + "</div></div>" : "") + '</div><button class="chip" style="margin-top:10px" onclick="go(\'Portfolio\')">Open portfolio</button></div>' : "";
  // results due for my stocks
  loadCal(); const today = new Date(Date.now() + 198e5).toISOString().slice(0, 10), mySet = new Set(H.map((h) => h.s));
  const due = (CAL || []).filter((x) => mySet.has(x.s) && x.d >= today).slice(0, 4);
  const dueC = due.length ? '<div class="card"><h3>Results due for your stocks</h3>' + due.map((x) => '<div class="mv"><b>' + esc(x.s) + '</b><span class="k">' + esc(x.n || "") + "</span><span>" + esc(x.d) + "</span></div>").join("") + "</div>" : "";
  const sigs = Object.keys(SIG).map((k) => '<button class="chip" onclick="go(\'Signals\')"><span class="' + (k == "red_flag" ? "dn" : "up") + '">●</span> ' + SIG[k][0] + " <b>" + D.stocks.filter((s) => s.signals && s.signals.includes(k)).length + "</b></button>").join("");
  return '<div class="card hero"><div class="row" style="justify-content:space-between;align-items:center"><h3 style="margin:0">Market Pulse</h3><span class="tag ' + (isOpen() ? "s" : "") + '">' + (isOpen() ? "● Market open" : "Market closed") + '</span></div><p style="margin:8px 0 10px">' + words + '</p><div class="meter"><i style="left:' + sc + '%"></i></div><div class="k" style="display:flex;justify-content:space-between"><span>Fearful</span><span>Mood score ' + sc + "/100</span><span>Strong</span></div>" +
    '<div class="row" style="margin-top:10px"><button class="btn" onclick="palOpen()">🔍 Search any stock</button><button class="chip" onclick="go(\'Reversals\')">Turning stocks</button><button class="chip" onclick="go(\'My Analysis\')">My plan</button></div></div>' +
    '<div class="idxg">' + cards + "</div>" +
    '<div class="card grid"><div><div class="k">Advancing</div><div class="v up">' + up + '</div></div><div><div class="k">Declining</div><div class="v dn">' + dn + '</div></div><div><div class="k">Above 200-day avg</div><div class="v">' + f(a2) + '%</div></div><div><div class="k">India VIX</div><div class="v">' + f(vix, 1) + '</div><div class="k">' + vn[0] + "</div></div></div>" +
    mine + dueC + (typeof market === "function" ? market() : "") +
    '<div class="card"><h3>Sector heatmap <span class="k">today, average move</span></h3><div class="heatg">' + (tiles || '<div class="sk" style="height:80px"></div>') + '</div><p class="d">Tap a sector to see its stocks.</p></div>' +
    '<div class="two"><div class="card"><h3>Top gainers</h3>' + (mv(srt.slice(0, 5)) || '<p class="d">Waiting for data…</p>') + '</div><div class="card"><h3>Top losers</h3>' + (mv(srt.slice(-5).reverse()) || '<p class="d">Waiting for data…</p>') + "</div></div>" +
    '<div class="card"><h3>Signal radar</h3><div class="row">' + sigs + '</div><p class="d">Rule-based screens. They surface candidates for research and fail often.</p></div>' +
    '<p class="d" style="text-align:center">' + (D.updated ? "Fundamentals updated " + new Date(D.updated).toLocaleString("en-IN") + " · " : "") + "Prices about 15 minutes delayed. Shortcut: press / or Ctrl+K to search.</p>";
}

// ---------- 7. Look and feel ----------
document.head.insertAdjacentHTML("beforeend", "<style>" + [
  ":root[data-theme=light]{--bg:#f3f5f8;--card:#fff;--tx:#14181f;--mu:#667085;--bd:#e3e6ec;--ac:#0b6b5c;--up:#0a7d3b;--dn:#c0392b;--wn:#b7791f}",
  ":root[data-theme=dark]{--bg:#0d1117;--card:#161b22;--tx:#e8ecf2;--mu:#93a0b3;--bd:#2a323d;--ac:#3fc1a8;--up:#47c47a;--dn:#ef6b5b;--wn:#e0a847}",
  "html{scroll-behavior:smooth;-webkit-tap-highlight-color:transparent}body{padding-bottom:env(safe-area-inset-bottom)}",
  "header{position:relative;padding-right:110px}h1{font-weight:800;letter-spacing:-.5px}h1{background:linear-gradient(90deg,var(--ac),#4a90e2);-webkit-background-clip:text;background-clip:text;color:transparent}h1 span{color:var(--tx);-webkit-text-fill-color:var(--tx)}",
  "#tools{position:absolute;right:16px;top:12px;display:flex;gap:6px}#tools button{width:38px;height:38px;border-radius:50%;border:1px solid var(--bd);background:var(--card);color:var(--tx);font-size:16px;cursor:pointer}",
  ".warn{padding:5px 10px;font-size:11px}",
  "nav#nav{backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);background:color-mix(in srgb,var(--bg) 85%,transparent)}nav#nav button{display:flex;align-items:center;gap:6px;border-radius:10px;border-bottom:2px solid transparent;padding:8px 12px;transition:background .15s}nav#nav button i{font-style:normal}nav#nav button:hover{background:var(--card)}nav#nav button.on{background:var(--card);border-bottom-color:var(--ac)}",
  ".card{border-radius:14px;box-shadow:0 1px 3px #0000000f;transition:box-shadow .2s,transform .2s}",
  ".btn{transition:filter .15s,transform .05s}.btn:hover{filter:brightness(1.08)}.btn:active{transform:scale(.97)}.chip{transition:background .15s}.chip:hover{background:var(--bg)}",
  "button:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid var(--ac);outline-offset:2px}",
  "tr.r:hover,.mv:hover,.pi:hover{background:var(--bg)}",
  ".ov{animation:fade .15s}.sheet{animation:up .22s cubic-bezier(.2,.8,.2,1)}@keyframes fade{from{opacity:0}}@keyframes up{from{transform:translateY(40px);opacity:.4}}",
  // Overlays must sit above the bottom bar (30) and the full-page stock view (40), or the last rows are hidden under them.
  ".ov{z-index:55}.sheet{max-height:92vh;max-height:calc(100dvh - 12px);overscroll-behavior:contain;padding-bottom:calc(16px + env(safe-area-inset-bottom))}",
  ".sheet.more{display:flex;flex-direction:column;padding:0;overflow:hidden}.sheet.more .sh{display:flex;align-items:center;justify-content:space-between;padding:14px 16px 8px;flex:none}.sheet.more .sh h3{margin:0;font-size:18px}.sheet.more .shx{width:36px;height:36px;border-radius:50%;border:1px solid var(--bd);background:var(--card);color:var(--tx);font-size:15px;cursor:pointer}",
  ".sheet.more .sb{overflow-y:auto;-webkit-overflow-scrolling:touch;padding:4px 16px calc(20px + env(safe-area-inset-bottom));overscroll-behavior:contain}.sheet.more .tiles{grid-template-columns:repeat(auto-fill,minmax(96px,1fr))}.sheet.more .tile{padding:12px 6px;font-size:13px;text-align:center}",
  ".sk{border-radius:12px;background:linear-gradient(90deg,var(--bd),transparent,var(--bd));background-size:200% 100%;animation:sh 1.2s infinite}@keyframes sh{to{background-position:-200% 0}}",
  ".idxg{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin-bottom:12px}.idxc{margin:0}.idxc .v{font-size:20px}.spk{width:100%;height:34px;margin:4px 0}",
  ".hero{background:linear-gradient(135deg,color-mix(in srgb,var(--ac) 12%,var(--card)),var(--card))}.meter{height:8px;border-radius:5px;background:linear-gradient(90deg,var(--dn),var(--wn),var(--up));position:relative;margin:4px 0}.meter i{position:absolute;top:-4px;width:4px;height:16px;border-radius:2px;background:var(--tx);transform:translateX(-2px)}",
  ".heatg{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:8px}.heat{border:0;border-radius:12px;padding:10px;text-align:left;cursor:pointer;font:inherit;display:flex;flex-direction:column;gap:2px;transition:transform .12s}.heat:hover{transform:translateY(-2px)}.heat span{font-size:18px;font-weight:700}.heat small{opacity:.85;font-size:11px}",
  ".two{display:grid;grid-template-columns:1fr 1fr;gap:12px}.two .card{margin:0 0 12px}.mv{display:flex;justify-content:space-between;gap:8px;padding:8px 6px;border-top:1px solid var(--bd);cursor:pointer;border-radius:6px}",
  ".tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:8px}.tile{border:1px solid var(--bd);background:var(--card);color:var(--tx);border-radius:12px;padding:14px 8px;font:inherit;cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:4px}.tile i{font-style:normal;font-size:22px}.tile.on{border-color:var(--ac);color:var(--ac)}",
  ".pal-bg{align-items:flex-start;padding-top:12vh}.pal{background:var(--card);border:1px solid var(--bd);border-radius:14px;width:min(620px,94vw);box-shadow:0 20px 60px #0007;overflow:hidden;animation:up .18s}.pal input{width:100%;border:0;border-bottom:1px solid var(--bd);border-radius:0;padding:16px;font-size:16px;background:transparent}#pr{max-height:50vh;overflow:auto}.pi{display:flex;gap:10px;align-items:center;padding:10px 16px;cursor:pointer}.pi span{color:var(--mu);font-size:12px;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.pi.on{background:var(--bg);box-shadow:inset 3px 0 var(--ac)}.palf{padding:8px 16px;font-size:11px;color:var(--mu);border-top:1px solid var(--bd)}",
  "#toasts{position:fixed;right:14px;bottom:18px;z-index:60;display:flex;flex-direction:column;gap:8px;pointer-events:none}.toast{background:var(--card);color:var(--tx);border:1px solid var(--bd);border-left:4px solid var(--ac);padding:10px 14px;border-radius:10px;box-shadow:0 8px 24px #0004;font-size:14px;animation:up .2s;transition:opacity .4s}.toast.warn{border-left-color:var(--wn)}.toast.bad{border-left-color:var(--dn)}.toast.out{opacity:0}",
  "@media(max-width:720px){header{padding-right:100px}main{padding-bottom:96px}.two{grid-template-columns:1fr}",
  "nav#nav{position:fixed;top:auto;bottom:0;left:0;right:0;max-width:none;margin:0;justify-content:space-around;padding:6px 6px calc(6px + env(safe-area-inset-bottom));border-top:1px solid var(--bd);border-bottom:0;z-index:30}",
  "nav#nav button{flex-direction:column;gap:0;font-size:11px;padding:4px 8px;flex:1;border-bottom:0;border-top:2px solid transparent}nav#nav button.on{border-top-color:var(--ac);border-bottom:0}nav#nav button i{font-size:19px}nav#nav button.x{display:none}#toasts{bottom:84px;left:12px;right:12px}}",
  "@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important;scroll-behavior:auto!important}}",
].join("\n") + "</style>");

// header tools
document.querySelector("header").insertAdjacentHTML("beforeend", '<div id="tools"><button title="Search (Ctrl+K)" onclick="palOpen()">🔍</button><button id="thb" title="Theme" onclick="cycleTheme()">🌓</button></div>');
applyTheme();

// ---------- 8. Start on Pulse (or the page named in the link) ----------
{
  const h = decodeURIComponent((location.hash || "").replace(/^#\/?/, ""));
  tab = TABS.includes(h) ? h : "Pulse"; MORE = false;
  nav(); render();
}
