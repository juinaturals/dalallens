// DalalLens My Analysis, batches 1 to 6.
// Batch 1: five sections, a Today summary with changes since your last visit, a call journal and daily history.
// Batch 2: a side panel for each holding (chart, reason, valuation, notes); a bottom sheet on phones.
// Batch 3: XIRR and thesis per holding, estimated charges before a sale, and a switch check.
// Batch 4: alerts (exit level broken or close to it, results due within a week) and progress
//          (health score and portfolio against Nifty over time).
// Batch 5: goals (target, date, monthly amount). The monthly amount feeds the money planner, and a short
//          horizon prompts Cautious mode.
// Batch 6: call scorecard. Each buy, top-up, trim or exit call is checked at 3, 6 and 12 months against Nifty.
// Loaded after myx.js. It wraps render() last and reads the engine through window.mxInternals.
(() => {
const SECS = ["Overview", "Actions", "Risk", "Charts", "AI"];
const ORD = { EXIT: 0, REDUCE: 1, REVIEW: 2, "TOP UP": 3 };
// Estimated charges (rates may change; check your broker's contract note).
const RATES = { sttSell: 0.001, sttBuy: 0.001, stampBuy: 0.00015, exch: 0.0000297, sebi: 0.000001, gst: 0.18 };
// Which calls the scorecard checks: buys are right if the stock beats Nifty, exits and trims if it lags.
const RULE_KIND = { "TOP UP": "buy", EXIT: "sell", REDUCE: "sell" };
const HORIZONS = [3, 6, 12];
const MIN_SAMPLE = 20;
const ST = { sec: "Overview", pick: "", panel: null, brk: 0, extra: "", months: 12 };
const SEC_RULES = [
  ["AI", /\bAI\b|analyst|\bAsk\b/],
  ["Risk", /risk|correlat|swing|fall/i],
  ["Charts", /chart|candle|seasonal/i],
  ["Actions", /planner|allocation|holding|next step|order|tax timing|sell|buy|to do|action|trim|top up/i],
];

const load = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const today = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);
const inr = (v) => "₹" + Math.round(v || 0).toLocaleString("en-IN");
const pct = (v, d = 1) => (v == null || !isFinite(v) ? "–" : (v >= 0 ? "+" : "") + v.toFixed(d) + "%");
const eng = () => window.mxInternals;

// ---------- pure logic (tested separately) ----------

// XIRR for dated cash flows [{t: ms, a: amount}]; the first entry must be the earliest. Returns percent or null.
function xirrOf(cf) {
  if (cf.length < 2) return null;
  const t0 = cf[0].t, yrs = (c) => (c.t - t0) / 31557600000;
  const npv = (r) => cf.reduce((s, c) => s + c.a / Math.pow(1 + r, yrs(c)), 0);
  let lo = -0.99, hi = 10, flo = npv(lo), fhi = npv(hi);
  if (!isFinite(flo) || !isFinite(fhi) || flo * fhi > 0) return null;
  for (let i = 0; i < 200; i++) {
    const m = (lo + hi) / 2, fm = npv(m);
    if (flo * fm <= 0) { hi = m; fhi = fm; } else { lo = m; flo = fm; }
  }
  return ((lo + hi) / 2) * 100;
}

// Adds a journal row only when a stock's action differs from its last logged action.
function journalStep(journal, B, day) {
  const last = {};
  for (const e of journal) last[e.s] = e;
  const out = [...journal];
  for (const x of B.L) {
    const prev = last[x.h.s];
    if (prev && prev.act === x.act) continue;
    out.push({
      d: day, s: x.h.s, act: x.act, q: x.q || 0, price: +x.s.price.toFixed(2),
      exit: x.stop > 0 ? +x.stop.toFixed(2) : null, score: x.s.scores.total, why: x.why, from: prev ? prev.act : null,
    });
  }
  return out.slice(-2000);
}

// Lines describing what changed since the previous visit (null on the first visit).
function changes(prev, now) {
  if (!prev) return null;
  const lines = [`Health ${prev.score} → ${now.score}`];
  lines.push(`Value ${inr(prev.value)} → ${inr(now.value)} (${pct((now.value / (prev.value || 1) - 1) * 100)})`);
  for (const [s, a] of Object.entries(now.acts)) if (prev.acts[s] && prev.acts[s] !== a) lines.push(`${s}: ${prev.acts[s]} → ${a}`);
  for (const s of Object.keys(prev.acts)) if (!(s in now.acts)) lines.push(`${s}: no longer in your holdings`);
  return lines;
}

// Estimated charges on one trade. Brokerage is per order (0 for a discount broker with no fee).
function costs(value, side, brokerage = 0) {
  const stt = side === "sell" ? RATES.sttSell * value : RATES.sttBuy * value;
  const stamp = side === "buy" ? RATES.stampBuy * value : 0;
  const exch = RATES.exch * value, sebi = RATES.sebi * value;
  return stt + stamp + exch + sebi + brokerage + RATES.gst * (brokerage + exch + sebi);
}

// Switching pays only if the replacement beats the current stock by more than this per year.
function switchHurdle(sellValue, buyValue, brokerage, months) {
  const c = costs(sellValue, "sell", brokerage) + costs(buyValue, "buy", brokerage);
  const pctCost = sellValue > 0 ? (c / sellValue) * 100 : 0;
  return { charges: c, pctCost, perYear: months > 0 ? (pctCost * 12) / months : null };
}

// Alerts for today: exit level broken, close to it (within 3%), or results due within 7 days.
// cald is a Map of symbol to results date (YYYY-MM-DD), or null if not loaded yet.
function alertsFor(B, cald, day) {
  const out = [];
  for (const x of B.L) {
    const p = x.s.price, st = x.stop;
    if (st > 0 && p > 0) {
      if (p < st) out.push({ key: `exit:${x.h.s}:${day}`, sev: 1, s: x.h.s, text: `Below exit level ₹${st.toFixed(1)} (price ₹${p.toFixed(1)}). Rule call: ${x.act}.` });
      else if (p < st * 1.03) out.push({ key: `near:${x.h.s}:${day}`, sev: 2, s: x.h.s, text: `Within 3% of the exit level ₹${st.toFixed(1)} (price ₹${p.toFixed(1)}).` });
    }
    const d = cald && cald.get(x.h.s);
    if (d) {
      const days = Math.round((Date.parse(d) - Date.parse(day)) / 864e5);
      if (days >= 0 && days <= 7) out.push({ key: `result:${x.h.s}:${d}`, sev: 2, s: x.h.s, text: `Results due ${days === 0 ? "today" : "in " + days + " day" + (days > 1 ? "s" : "")} (${d}). Re-check the thesis before any call.` });
    }
  }
  return out.sort((a, b) => a.sev - b.sev);
}

// Portfolio value and Nifty, both rebased to 100 on the first saved day, plus health score.
// Value changes also include money you added or took out, so read the gap with that in mind.
function progressSeries(hist, nifty) {
  const endOf = (d) => Date.parse(d) + 864e5 - 1;
  let nif = null;
  if (nifty && nifty.length) {
    const raw = hist.map((r) => {
      let c = null;
      for (const [t, cl] of nifty) { if (t * 1000 <= endOf(r.d)) c = cl; else break; }
      return c;
    });
    const base = raw.find((v) => v != null);
    nif = raw.map((v) => (v == null || !base ? null : (v / base) * 100));
  }
  const v0 = hist.length ? hist[0].value : 0;
  return {
    port: hist.map((r) => (v0 ? (r.value / v0) * 100 : null)),
    nif,
    score: hist.map((r) => r.score),
  };
}

// Goal projection. Monthly compounding from an annual return the user assumes (not a forecast).
// need = monthly amount required to reach the target by the date (null if the date has passed).
function goalPlan({ value, target, months, monthly, annual }) {
  const rm = Math.pow(1 + annual / 100, 1 / 12) - 1;
  const g = Math.pow(1 + rm, months);
  const fv = value * g + (rm ? monthly * (g - 1) / rm : monthly * months);
  let need = null;
  if (months > 0) need = rm ? (target - value * g) * rm / (g - 1) : (target - value) / months;
  return { fv, gap: fv - target, onTrack: fv >= target, need: need == null ? null : Math.max(0, need) };
}

// Adds whole months to a timestamp (ms).
function addMonths(ms, m) {
  const d = new Date(ms);
  d.setMonth(d.getMonth() + m);
  return d.getTime();
}

// Scorecard. entries: journal rows. hist: {symbol: [[t_seconds, close], ...]} monthly closes.
// nifty: [[t_seconds, close], ...] daily. A call is checked only once its horizon has passed.
function scorecard(entries, hist, nifty, nowMs, horizons = HORIZONS) {
  const priceAt = (series, ms) => {
    let c = null;
    for (const [t, p] of series) { if (t * 1000 <= ms) c = p; else break; }
    return c;
  };
  const out = {};
  for (const hz of horizons) {
    const rows = [];
    for (const e of entries) {
      const kind = RULE_KIND[e.act];
      if (!kind) continue;
      const series = hist[e.s];
      if (!series || !series.length || !nifty || !nifty.length) continue;
      const t0 = Date.parse(e.d);
      const tgt = addMonths(t0, hz);
      if (!(t0 > 0) || tgt > nowMs) continue;
      const p0 = e.price, p1 = priceAt(series, tgt), n0 = priceAt(nifty, t0), n1 = priceAt(nifty, tgt);
      if (!p0 || !p1 || !n0 || !n1) continue;
      const excess = ((p1 / p0 - 1) - (n1 / n0 - 1)) * 100;
      const ok = kind === "buy" ? excess > 0 : excess < 0;
      rows.push({ act: e.act, s: e.s, d: e.d, excess, ok });
    }
    const n = rows.length, hits = rows.filter((r) => r.ok).length;
    out[hz] = { n, hits, rate: n ? (hits / n) * 100 : null, avgExcess: n ? rows.reduce((t, r) => t + r.excess, 0) / n : null, rows };
  }
  return out;
}

// Batch A: how old each number is. priceFreshness reads the source label the engine gives each price.
function priceFreshness(src, open) {
  const s = String(src || "");
  if (/NSE live/i.test(s)) return { label: "Live NSE, 1 to 3 min delayed", level: "ok" };
  if (/NSE last traded/i.test(s)) return { label: "NSE last traded price", level: "ok" };
  if (/NSE official|close/i.test(s)) return { label: "Official close", level: "ok" };
  if (/Console|broker/i.test(s)) return { label: "Your pasted broker price", level: "info" };
  if (/Yahoo/i.test(s)) return { label: open ? "Yahoo, delayed while market is open" : "Yahoo, saved data", level: "warn" };
  return { label: "Saved data, age unknown", level: "stale" };
}
// Days between an ISO timestamp and now, or null if the timestamp is missing or invalid.
function ageDays(iso, nowMs) {
  const t = Date.parse(iso);
  return t > 0 ? (nowMs - t) / 864e5 : null;
}

// ---------- storage: visits, history, journal, notes ----------

function visit(now) {
  const cur = load("dl_mx_cur", null);
  let prev = load("dl_mx_prev", null);
  if (cur && Date.now() - cur.t > 4 * 36e5) { prev = cur; save("dl_mx_prev", prev); }
  save("dl_mx_cur", now);
  return prev;
}

function history(now) {
  const h = load("dl_mx_hist", []), d = today(), row = { d, score: now.score, value: Math.round(now.value) };
  if (h.length && h[h.length - 1].d === d) h[h.length - 1] = row; else h.push(row);
  save("dl_mx_hist", h.slice(-400));
  return h;
}

// Each alert is shown on screen every time, but a browser notification fires only once per alert.
function notifyNew(alerts) {
  const seen = load("dl_mx_seen", {}), fresh = alerts.filter((a) => !seen[a.key]);
  for (const a of fresh) seen[a.key] = today();
  const cut = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);
  save("dl_mx_seen", Object.fromEntries(Object.entries(seen).filter(([, d]) => d >= cut)));
  if (fresh.length && typeof Notification !== "undefined" && Notification.permission === "granted") {
    for (const a of fresh.slice(0, 3)) { try { new Notification("DalalLens · " + a.s, { body: a.text }); } catch (e) {} }
  }
  return fresh;
}

// ---------- data loaded once per page: results calendar, Nifty and per-stock monthly history ----------

let CALD = null, CALF = false, NIFTY = null, NFETCH = false;
const HIST = {}, HFETCH = {};
function calMap() {
  if (CALD) return CALD;
  if (!CALF) {
    CALF = true;
    fetch("calendar.json").then((r) => (r.ok ? r.json() : [])).then((list) => { CALD = new Map((list || []).map((e) => [e.s, e.d])); render(); })
      .catch(() => { CALD = new Map(); });
  }
  return null;
}
function niftySeries() {
  if (NIFTY) return NIFTY;
  if (!NFETCH) {
    NFETCH = true;
    fetch("/api/nifty").then((r) => (r.ok ? r.json() : Promise.reject())).then((j) => {
      NIFTY = (j.t || []).map((t, i) => [t, j.c[i]]).filter(([, c]) => c > 0);
      render();
    }).catch(() => { NIFTY = []; render(); });
  }
  return null;
}
function histFor(sym) {
  if (HIST[sym]) return HIST[sym];
  if (!HFETCH[sym]) {
    HFETCH[sym] = true;
    fetch("/api/history/" + encodeURIComponent(sym)).then((r) => (r.ok ? r.json() : Promise.reject())).then((j) => {
      HIST[sym] = j.monthly || [];
      render();
    }).catch(() => { HIST[sym] = []; render(); });
  }
  return null;
}

// ---------- sections ----------

function sectionOf(el) {
  if (el.id === "mxlist") return "Actions";
  if (el.classList && el.classList.contains("mx-hero")) return "Overview";
  const h = el.querySelector ? el.querySelector("h3") : null;
  const t = h ? h.textContent : (el.textContent || "").slice(0, 60);
  for (const [s, re] of SEC_RULES) if (re.test(t)) return s;
  return "Overview";
}

function lineSVG(vals, color, w = 320, h = 90) {
  const v = vals.filter((x) => x != null);
  if (v.length < 2) return "";
  const lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || 1;
  const pts = vals.map((x, i) => (x == null ? null : `${(i / (vals.length - 1)) * w},${h - ((x - lo) / span) * (h - 8) - 4}`)).filter(Boolean).join(" ");
  return `<polyline fill="none" stroke="${color}" stroke-width="2" points="${pts}"/>`;
}

function progressCard(hist) {
  if (hist.length < 2) return `<div class="card"><h3>Progress</h3><p class="k">Progress appears after two days of visits on this device.</p></div>`;
  const nifty = niftySeries();
  const S = progressSeries(hist, nifty);
  const last = (a) => (a || []).filter((x) => x != null).at(-1);
  const p = last(S.port), n = S.nif ? last(S.nif) : null;
  const gap = p != null && n != null ? p - n : null;
  return `<div class="card"><h3>Progress</h3>
    <p>Since ${esc(hist[0].d)}: portfolio ${p == null ? "–" : pct(p - 100)}${n != null ? ` · Nifty ${pct(n - 100)}` : nifty ? "" : " · Nifty loading"}${gap != null ? ` · difference ${pct(gap)}` : ""}</p>
    <svg viewBox="0 0 320 90" width="100%" height="90" role="img" aria-label="Portfolio against Nifty">${lineSVG(S.port, "var(--ac)")}${S.nif ? lineSVG(S.nif, "var(--mu)") : ""}</svg>
    <p class="k">Teal: portfolio value. Grey: Nifty, both set to 100 on ${esc(hist[0].d)}. Money you add or withdraw also moves the portfolio line, so log those changes before reading the gap.</p>
    <svg viewBox="0 0 320 60" width="100%" height="60" role="img" aria-label="Health score over time">${lineSVG(S.score, "var(--up)", 320, 60)}</svg>
    <p class="k">Health score: ${hist[0].score} on ${esc(hist[0].d)}, ${hist.at(-1).score} on ${esc(hist.at(-1).d)}.</p></div>`;
}

function alertsCard(list) {
  const perm = typeof Notification === "undefined" || !("Notification" in window) ? "unsupported" : Notification.permission;
  return `<div class="card mx2-alerts"><h3>Alerts</h3>${list.length
    ? `<ul class="mx2-list">${list.map((a) => `<li><b>${esc(a.s)}</b> · ${esc(a.text)}</li>`).join("")}</ul>`
    : `<p class="k">No alerts. Exit levels are at least 3% away and no result is due within a week.</p>`}
    <p class="k">Alerts show while this page is open. For a real stop-loss, place it with your broker.</p>
    ${perm === "default" ? `<button class="chip" onclick="mx2Notify()">Turn on alerts on this device</button>` : ""}</div>`;
}

// Batch 5. The monthly amount becomes the planner's new money, so the plan and the advice use one number.
function goalCard(B) {
  const m = eng(), g = load("dl_goal", null);
  const v = g || { target: "", date: "", monthly: "", ret: 10 };
  let result = `<p class="k">Set a target to see whether the plan reaches it.</p>`;
  if (g && +g.target > 0 && g.date) {
    const months = Math.max(0, (Date.parse(g.date) - Date.now()) / (30.4375 * 864e5));
    const P = goalPlan({ value: B.total, target: +g.target, months, monthly: +g.monthly || 0, annual: +g.ret || 0 });
    const R = m.riskStats(B.L);
    const worst = R ? B.total * (1 + R.dd / 100) : null;
    const short = !P.onTrack;
    result = `<p><b class="${P.onTrack ? "up" : "dn"}">${P.onTrack ? "On track" : "Short"}</b>: at an assumed ${esc(String(g.ret))}% a year, the portfolio and monthly money would reach about ${inr(P.fv)} by ${esc(g.date)}, against ${inr(+g.target)}.</p>
      ${short && P.need != null ? `<p>To reach it you would need about <b>${inr(P.need)} a month</b>.</p>` : ""}
      ${months > 0 && months < 36 ? `<p class="dn">Under 3 years to the goal. A large fall close to the date is hard to recover from.</p><button class="chip" onclick="mxSet('mode','con')">Switch to Cautious mode</button>` : ""}
      ${worst != null ? `<p class="k">If the worst fall in your data (${R.dd.toFixed(1)}%) repeated now, the value would be about ${inr(worst)}.</p>` : ""}
      ${short && P.need != null && P.need > (+g.monthly || 0) ? `<button class="chip" onclick="mx2GoalNeed()">Raise monthly to ${inr(P.need)}</button>` : ""}`;
  }
  return `<div class="card"><h3>Goal</h3>
    <div class="row"><label>Target amount (₹)<input id="g-target" type="number" min="0" value="${esc(String(v.target))}"></label>
    <label>Target date<input id="g-date" type="date" value="${esc(v.date)}"></label></div>
    <div class="row"><label>Monthly investment (₹)<input id="g-monthly" type="number" min="0" value="${esc(String(v.monthly))}"></label>
    <label>Assumed return a year (%)<input id="g-ret" type="number" step="0.5" value="${esc(String(v.ret))}"></label></div>
    <p class="k">The return is your assumption, not a forecast. The monthly amount is used as new money in the planner.</p>
    <button class="chip" onclick="mx2GoalSave()">Save goal</button>
    ${result}</div>`;
}

// Batch 6. Scores the logged calls against Nifty at 3, 6 and 12 months.
function scorecardCard(journal) {
  const entries = journal.filter((e) => RULE_KIND[e.act]);
  if (!entries.length) return `<div class="card"><h3>Call scorecard</h3><p class="k">No buy, top-up, trim or exit calls logged yet. Each call is checked at 3, 6 and 12 months.</p></div>`;
  const hist = {};
  let loading = !niftySeries();
  for (const s of [...new Set(entries.map((e) => e.s))]) { const h = histFor(s); if (h) hist[s] = h; else loading = true; }
  if (loading) return `<div class="card"><h3>Call scorecard</h3><p class="k">Loading price history…</p></div>`;
  const S = scorecard(entries, hist, niftySeries(), Date.now());
  const line = (hz) => {
    const r = S[hz];
    if (!r.n) return `<tr><td>${hz} months</td><td>No call old enough yet</td></tr>`;
    const tag = r.n < MIN_SAMPLE ? `Too early to judge (${r.n} of ${MIN_SAMPLE} needed)` : `${r.rate.toFixed(0)}% right`;
    return `<tr><td>${hz} months</td><td>${r.n} checked · ${r.hits} right · ${tag} · average ${pct(r.avgExcess)} vs Nifty</td></tr>`;
  };
  return `<div class="card"><h3>Call scorecard</h3>
    <table class="mx2-tbl">${HORIZONS.map(line).join("")}</table>
    <p class="k">A buy or top-up is right if the stock beat Nifty over the period. A trim or exit is right if it lagged Nifty. Calls are priced at the logged price. Monthly closes are used for the check, so results are approximate.</p>
    <p class="k">Ideas and Reversals keep their own track record. This scorecard covers the calls from My Analysis only.</p></div>`;
}

function extras(secs, m) {
  const B = m.build();
  if (!B.L.length) return;
  const score = m.health(B).score;
  const now = { t: Date.now(), score, value: B.total, acts: Object.fromEntries(B.L.map((x) => [x.h.s, x.act])) };
  const prev = visit(now);
  const hist = history(now);
  const calls = load("dl_calls", []), next = journalStep(calls, B, today());
  if (next.length !== calls.length) save("dl_calls", next);

  const alerts = alertsFor(B, calMap(), today());
  notifyNew(alerts);

  const acts = B.L.filter((x) => x.act !== "HOLD").sort((a, b) => (ORD[a.act] ?? 9) - (ORD[b.act] ?? 9) || b.w - a.w);
  const ch = changes(prev, now);
  const top = document.createElement("div");
  top.className = "card mx2-today";
  top.innerHTML = `<h3>Today</h3>
    ${acts.length
      ? `<ol class="mx2-list">${acts.slice(0, 3).map((x) => `<li><b>${esc(x.h.s)}</b> · ${x.act}${x.q ? " " + x.q + " shares" : ""}<br><span class="k">${esc(x.why)}</span></li>`).join("")}</ol>${acts.length > 3 ? `<p class="k">${acts.length - 3} more in Actions.</p>` : ""}`
      : "<p>Nothing needs your attention. Holding is the plan.</p>"}
    <h4>Since your last visit</h4>
    ${ch ? ch.map((l) => `<p class="k">${esc(l)}</p>`).join("") : `<p class="k">${prev === null ? "First visit on this device, so nothing to compare yet." : "No changes."}</p>`}`;
  secs.Overview.prepend(top);
  const al = document.createElement("div");
  al.innerHTML = alertsCard(alerts);
  secs.Overview.prepend(al.firstElementChild);

  const gd = document.createElement("div");
  gd.innerHTML = goalCard(B);
  secs.Overview.append(gd.firstElementChild);

  const pr = document.createElement("div");
  pr.innerHTML = progressCard(hist);
  secs.Overview.append(pr.firstElementChild);

  const fr = document.createElement("div");
  fr.innerHTML = freshnessCard(B);
  secs.Overview.append(fr.firstElementChild);

  const sc = document.createElement("div");
  sc.innerHTML = scorecardCard(next);
  secs.Overview.append(sc.firstElementChild);

  const j = document.createElement("div");
  j.className = "card";
  j.innerHTML = `<h3>Call journal</h3>
    <p>${next.length} calls logged${next.length ? " since " + esc(next[0].d) : ""}. A call is logged when a stock's action changes.</p>
    <p class="k">Daily history: ${hist.length} day(s) saved on this device.</p>
    <button class="chip" onclick="mx2Export()">Export journal</button>`;
  secs.Overview.append(j);
}

// Batch A: where every number comes from and how old it is.
function freshnessCard(B) {
  const open = typeof isOpen === "function" && !!isOpen();
  const groups = {};
  for (const x of B.L) {
    const f = priceFreshness(x.src, open);
    if (!groups[f.label]) groups[f.label] = { n: 0, level: f.level };
    groups[f.label].n++;
  }
  const cls = { ok: "up", warn: "wn", info: "", stale: "dn" };
  const rows = Object.entries(groups).map(([label, g]) =>
    `<li><span class="${cls[g.level] || ""}">●</span> ${esc(label)}: ${g.n} holding(s)</li>`).join("");
  const updated = typeof D !== "undefined" && D && D.updated ? D.updated : null;
  const days = updated ? ageDays(updated, Date.now()) : null;
  const fund = days == null
    ? `<span class="dn">Fundamentals date unknown.</span>`
    : `Fundamentals updated ${esc(updated.slice(0, 10))}, ${days.toFixed(0)} day(s) ago${days > 7 ? ` <span class="dn">(older than a week: treat valuation as stale)</span>` : ""}.`;
  return `<div class="card"><h3>Data freshness</h3>
    <ul class="mx2-list">${rows || "<li>No prices yet.</li>"}</ul>
    <p class="k">${fund}</p>
    <p class="k">Market is ${open ? "open" : "closed"}. Charts, patterns and risk come from Yahoo history; the scorecard uses monthly closes.</p></div>`;
}

function chartsPane(box, m) {
  const list = m.build().L.map((x) => x.h.s);
  if (!list.length) { box.innerHTML = '<p class="k">Add holdings to see charts.</p>'; return; }
  if (!list.includes(ST.pick)) ST.pick = list[0];
  box.innerHTML = `<div class="card"><h3>Charts</h3><select onchange="mx2Pick(this.value)">${list.map((s) => `<option ${s === ST.pick ? "selected" : ""}>${esc(s)}</option>`).join("")}</select><div class="mx-chart mx2-zoom">${m.charts(ST.pick)}</div></div>`;
}

function organize() {
  const app = document.getElementById("app");
  if (!app || !eng()) return;
  const blocks = [];
  for (const c of [...app.children]) if (c.classList.contains("mx")) blocks.push(...c.children); else blocks.push(c);
  const root = document.createElement("div");
  root.id = "mx2";
  root.innerHTML = `<div class="row mx2-nav">${SECS.map((s) => `<button class="chip ${ST.sec === s ? "on" : ""}" onclick="mx2Sec('${s}')">${s}</button>`).join("")}</div>`;
  const secs = {};
  for (const s of SECS) {
    const d = document.createElement("div");
    d.className = "mx mx2-sec";
    d.dataset.sec = s;
    d.hidden = s !== ST.sec;
    secs[s] = d;
    root.appendChild(d);
  }
  for (const b of blocks) secs[sectionOf(b)].appendChild(b);
  const m = eng();
  if (typeof H !== "undefined" && H.length) { try { extras(secs, m); } catch (e) { console.error(e); } }
  if (ST.sec === "Charts") { try { chartsPane(secs.Charts, m); } catch (e) { console.error(e); } }
  app.innerHTML = "";
  app.appendChild(root);
}

// ---------- side panel (batches 2 and 3) ----------

function panelHTML(k) {
  const m = eng(), B = m.build(), x = B.L.find((y) => y.h.s === k);
  const head = `<div class="mx2-head"><b>${esc(k)}</b><button class="chip" onclick="mx2Close()">Close</button></div>`;
  if (!x) return head + `<p class="d">${esc(k)} has no data in your holdings yet.</p>`;

  const lots = H.filter((h) => h.s === k), dated = lots.filter((h) => h.d && +new Date(h.d) > 0);
  const cf = dated.map((h) => ({ t: +new Date(h.d), a: -h.q * h.a })).sort((a, b) => a.t - b.t);
  if (cf.length) cf.push({ t: Date.now(), a: x.val });
  const xr = cf.length >= 2 ? xirrOf(cf) : null;
  const undated = lots.length - dated.length;
  const avg = x.h.c / x.h.q, exit = x.stop > 0 ? x.stop : null;
  const toExit = exit ? (x.s.price / exit - 1) * 100 : null;
  const v = x.s;
  const row = (label, val, fmt = (n) => n.toFixed(1)) => `<tr><td>${label}</td><td>${val == null || !isFinite(val) ? "–" : fmt(val)}</td></tr>`;
  const sellValue = x.q * x.s.price;
  const isSell = (x.act === "EXIT" || x.act === "REDUCE") && x.q > 0;
  const brk = Math.max(0, +ST.brk || 0);
  const taxText = isSell && window.dlSellTaxPreview ? window.dlSellTaxPreview(k, x.q, x.s.price) : "";
  const hurdle = isSell ? switchHurdle(sellValue, sellValue, brk, +ST.months || 12) : null;
  const extra = ST.extra === "" ? null : +ST.extra;
  const verdict = hurdle && extra != null && hurdle.perYear != null
    ? `<p><b class="${extra >= hurdle.perYear ? "up" : "dn"}">${extra >= hurdle.perYear ? "Switching clears the hurdle on your estimate." : "Switching does not clear the hurdle on your estimate."}</b></p>` : "";
  const openNow = typeof isOpen === "function" && !!isOpen();
  const fresh = priceFreshness(x.src, openNow);
  const chartHTML = m.charts(k).replace(/mxTf\('(\w)'\)/g, "mx2PanelTf('$1','" + esc(k) + "')");

  return `${head}
  <div id="mx2-panel-body" data-k="${esc(k)}">
    <p class="k">Price ₹${x.s.price.toFixed(1)} (${esc(fresh.label)}) · average ₹${avg.toFixed(1)} · weight ${x.w.toFixed(1)}% · target ${x.tg.toFixed(1)}%</p>
    <div class="mx2-zoom">${chartHTML}</div>
    <h4>Why</h4>
    <p><b>${esc(x.act)}</b>${x.q ? " " + x.q + " shares" : ""}. ${esc(x.why)}</p>
    <p class="k">Monthly: ${x.a.ctx.labels.M} · Weekly: ${x.a.ctx.labels.W} · Daily: ${x.a.ctx.labels.D}</p>
    <h4>Your holding</h4>
    <table class="mx2-tbl">
      ${row("Invested", x.h.c, () => inr(x.h.c))}
      ${row("Value", x.val, () => inr(x.val))}
      ${row("Profit or loss", (x.val / x.h.c - 1) * 100, (n) => pct(n))}
      ${row("XIRR", xr, (n) => pct(n))}
      ${row("Exit level", exit, (n) => "₹" + n.toFixed(1) + (toExit != null ? " (" + pct(-toExit) + " away)" : ""))}
    </table>
    ${undated ? `<p class="k">${undated} lot(s) have no buy date, so they are left out of XIRR. Add the date in Portfolio.</p>` : ""}
    <h4>Valuation and quality</h4>
    <p class="k">From saved Yahoo data, not a fair-value estimate.</p>
    <table class="mx2-tbl">
      ${row("P/E", v.pe)}${row("ROE", v.roe)}${row("Debt to equity", v.de, (n) => n.toFixed(2))}
      ${row("Sales growth", v.salesGrowth)}${row("Profit growth", v.profitGrowth)}${row("Promoter holding", v.promoter)}
      ${row("Score (0 to 100)", v.scores.total, (n) => String(Math.round(n)))}
    </table>
    <h4>Thesis</h4>
    <label>Why I own it<textarea rows="2" onchange="mx2Save(this,'why')">${esc((load("dl_thesis", {})[k] || {}).why || "")}</textarea></label>
    <label>Review on<input type="date" value="${esc((load("dl_thesis", {})[k] || {}).review || "")}" onchange="mx2Save(this,'review')"></label>
    <h4>Notes</h4>
    <textarea rows="3" onchange="mx2Save(this,'note')">${esc(load("dl_notes", {})[k] || "")}</textarea>
    ${isSell ? `<h4>Before you sell</h4>
      <p>Sell ${x.q} shares, about ${inr(sellValue)}. Estimated charges ${inr(hurdle.charges)} at zero brokerage (${hurdle.pctCost.toFixed(2)}% round trip with a replacement).</p>
      <p class="k">${taxText || "Tax estimate needs your buy dates in Portfolio."}</p>
      <div class="row"><label>Brokerage per order (₹)<input type="number" min="0" value="${brk}" onchange="mx2Set('brk',this.value)"></label></div>
      <h4>Is switching worth it?</h4>
      <p>Switching pays only if the replacement beats this stock by more than <b>${hurdle.perYear == null ? "–" : hurdle.perYear.toFixed(2) + "%"} a year</b> over ${ST.months} months, after charges. Tax is not in this figure; check the estimate above.</p>
      <div class="row"><label>Expected extra return a year (%)<input type="number" value="${ST.extra}" onchange="mx2Set('extra',this.value)"></label>
      <label>Months you would hold it<input type="number" min="1" value="${ST.months}" onchange="mx2Set('months',this.value)"></label></div>
      ${verdict}` : `<p class="k">Sell charges and switching checks appear here when the rules suggest a sale.</p>`}
  </div>`;
}

function openPanel(k) {
  ST.panel = k;
  let el = document.getElementById("mx2-panel");
  if (!el) { el = document.createElement("div"); el.id = "mx2-panel"; el.className = "mx2-panel"; document.body.appendChild(el); }
  el.innerHTML = panelHTML(k);
  el.hidden = false;
}

// ---------- handlers ----------

window.mx2Sec = (s) => { ST.sec = s; render(); };
window.mx2Pick = (s) => { ST.pick = s; render(); };
window.mx2Close = () => { ST.panel = null; const el = document.getElementById("mx2-panel"); if (el) el.hidden = true; };
window.mx2PanelTf = (v, k) => { window.mxTf(v); openPanel(k); };
window.mx2Set = (f, v) => { ST[f] = v; if (ST.panel) openPanel(ST.panel); };
window.mx2Save = (el, field) => {
  const k = el.closest("#mx2-panel-body").dataset.k;
  if (field === "note") { const n = load("dl_notes", {}); n[k] = el.value; save("dl_notes", n); }
  else { const t = load("dl_thesis", {}); t[k] = { ...(t[k] || {}), [field]: el.value }; save("dl_thesis", t); }
};
window.mx2Export = () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(load("dl_calls", []), null, 2)], { type: "application/json" }));
  a.download = "dalallens-call-journal.json";
  a.click();
};
window.mx2Notify = () => {
  try { Notification.requestPermission().then(() => render()).catch(() => render()); } catch (e) { render(); }
};
window.mx2GoalSave = () => {
  const target = Math.max(0, +document.getElementById("g-target").value || 0);
  const date = document.getElementById("g-date").value || "";
  const monthly = Math.max(0, +document.getElementById("g-monthly").value || 0);
  const ret = +document.getElementById("g-ret").value;
  save("dl_goal", { target, date, monthly, ret: isFinite(ret) ? ret : 10 });
  if (monthly > 0 && window.mxSet) window.mxSet("cash", monthly); // also re-renders
  else render();
};
window.mx2GoalNeed = () => {
  const g = load("dl_goal", null), B = eng().build();
  if (!g || !g.date) return;
  const months = Math.max(0, (Date.parse(g.date) - Date.now()) / (30.4375 * 864e5));
  const P = goalPlan({ value: B.total, target: +g.target, months, monthly: +g.monthly || 0, annual: +g.ret || 0 });
  if (P.need == null) return;
  g.monthly = Math.ceil(P.need);
  save("dl_goal", g);
  if (window.mxSet) window.mxSet("cash", g.monthly); else render();
};

// Tapping a holding opens the side panel instead of expanding the row in place.
document.addEventListener("click", (e) => {
  const s = e.target && e.target.closest ? e.target.closest("#mxlist summary") : null;
  if (!s) return;
  const b = s.querySelector("b");
  if (!b) return;
  e.preventDefault();
  openPanel(b.textContent.trim());
}, true);

// Styles.
const css = document.createElement("style");
css.textContent = `
#mx2 .mx2-nav{margin-bottom:10px;flex-wrap:wrap}
#mx2 .mx2-sec[hidden]{display:none!important}
#mx2 .mx2-list li{margin:8px 0}
#mx2 .mx2-tbl{width:100%;font-size:14px}
#mx2 .mx2-tbl td{padding:4px 2px;border-bottom:1px solid var(--bd)}
#mx2 .mx2-tbl td:last-child{text-align:right}
#mx2 .card svg{display:block;margin:6px 0}
#mx2 .card .row label{flex:1;min-width:150px}
.mx2-zoom{overflow:auto;touch-action:pan-x pan-y pinch-zoom;border:1px solid var(--bd);border-radius:10px;padding:4px;margin:8px 0}
.mx2-zoom svg{min-width:520px}
#mx2-panel{position:fixed;z-index:60;top:0;right:0;bottom:0;width:min(460px,100vw);background:var(--card);border-left:1px solid var(--bd);overflow:auto;padding:14px 14px calc(14px + env(safe-area-inset-bottom,0px));box-shadow:-8px 0 24px #0005;-webkit-overflow-scrolling:touch;overscroll-behavior:contain}
#mx2-panel[hidden]{display:none}
#mx2-panel textarea,#mx2-panel input{width:100%}
#mx2-panel label{display:block;margin:8px 0}
.mx2-head{display:flex;justify-content:space-between;align-items:center;position:sticky;top:-14px;background:var(--card);padding:0 0 8px;z-index:1}
@media (max-width:700px){
  #mx2-panel{top:auto;left:0;right:0;bottom:0;width:auto;max-height:86vh;border-left:0;border-top:1px solid var(--bd);border-radius:16px 16px 0 0}
  #mx2 table{font-size:13px}
}`;
document.head.appendChild(css);

// Last wrapper: runs after every other module has rendered My Analysis.
const prevRender = render;
render = function () {
  prevRender();
  if (tab === "My Analysis") organize();
};

// Pure helpers, exposed for the test harness only.
window.mx2Pure = { xirrOf, journalStep, changes, costs, switchHurdle, alertsFor, progressSeries, goalPlan, scorecard, addMonths, priceFreshness, ageDays };
})();
