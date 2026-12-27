// Records the holding calls the app actually shows (window.dlCall, from calls.js) and scores them later.
(() => {
  const C = window.CallScore, KEY = "dl_callrec";
  const SER = {}, ASKED = {};
  const read = () => { try { const v = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(v) ? v : []; } catch (e) { return []; } };
  const today = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);

  // Once: bring in the dated calls the older journal saved on earlier visits.
  function importOnce() {
    try {
      if (localStorage.getItem("dl_callrec_imp")) return;
      const j = JSON.parse(localStorage.getItem("dl_calls") || "[]");
      if (!j.length) return;
      localStorage.setItem(KEY, JSON.stringify(C.importJournal(read(), j, today())));
      localStorage.setItem("dl_callrec_imp", "1");
    } catch (e) { console.error("Call import:", e); }
  }

  // Records only when the analysis is complete and prices are fresh, so a half-loaded screen is never logged.
  // Returns what happened, so the daily job can wait until every holding is analysed.
  function tick() {
    try {
      importOnce();
      if (!H.length || !window.dlCall || !window.mxInternals) return { ok: false, reason: "no holdings" };
      const age = (Date.now() - Date.parse(D && D.updated)) / 864e5;
      if (!(age <= 4)) return { ok: false, reason: "prices are old" };
      const B = mxInternals.build();
      if (!B || B.pending) return { ok: false, reason: "analysing" };
      const calls = [];
      for (const x of B.L) {
        const c = dlCall(x.h.s);
        if (!c || /history is not loaded/.test(c.why)) continue;
        calls.push({ s: x.h.s, act: c.act, price: c.price, stop: c.stop, why: c.why });
      }
      if (!calls.length) return { ok: false, reason: "no calls ready" };
      const rows = read(), next = C.record(rows, calls, today());
      if (next !== rows) localStorage.setItem(KEY, JSON.stringify(next));
      return { ok: true, calls: calls.length, missing: B.missing.length };
    } catch (e) { console.error("Call record:", e); return { ok: false, reason: "error" }; }
  }

  // Daily closes, adjusted for splits. Returns null while loading.
  function load(key, url) {
    if (SER[key]) return SER[key];
    if (!ASKED[key]) {
      ASKED[key] = true;
      fetch(url).then((r) => (r.ok ? r.json() : Promise.reject())).then((j) => { SER[key] = { t: j.t || [], c: j.c || [] }; render(); })
        .catch(() => { SER[key] = { t: [], c: [] }; });
    }
    return null;
  }
  const seriesFor = (s) => load(s, "/api/series/" + encodeURIComponent(s));
  const niftyFor = () => load("^NIFTY", "/api/nifty");

  const pc = (v) => (v >= 0 ? "+" : "") + v.toFixed(1) + "%";
  // Replay of the trend input on the stored 10-year prices of the current holdings.
  let RP = null;
  const packed = async (s) => {
    const r = await fetch(window.DLHist.urlFor(s));
    if (!r.ok) return null;
    const b = await window.DLHistory.decodeHistory(await r.arrayBuffer());
    return { t: b.map((x) => x.d), o: b.map((x) => x.o), h: b.map((x) => x.h), l: b.map((x) => x.l), c: b.map((x) => x.c), v: b.map((x) => x.v) };
  };
  async function runReplay() {
    if (RP && RP.busy) return;
    RP = { busy: true }; render();
    try {
      const nifty = await packed("^NSEI"), all = [];
      let used = 0, skipped = 0;
      for (const s of [...new Set(H.map((h) => h.s))]) {
        const bars = await packed(s).catch(() => null);
        const got = bars ? C.replay(bars, nifty, (b) => Engine.analyse(b)) : [];
        if (got.length) { used++; all.push(...got); } else skipped++;
        await new Promise((r) => setTimeout(r, 0)); // keep the screen responsive
      }
      RP = { rows: C.replaySummary(all), used, skipped, total: all.length, end: nifty.t.at(-1) };
    } catch (e) { console.error("Replay:", e); RP = { error: true }; }
    render();
  }
  function replayBox() {
    const head = "<h4>Trend rule on past prices</h4>";
    const button = '<button class="chip" onclick="dlCallScore.replay()">Run on my holdings</button>';
    if (!RP) return head + '<p class="k">A test of one input to the calls (the weekly trend) over the last 36 month ends. Results appear at once.</p>' + button;
    if (RP.busy) return head + '<p class="k">Working through your holdings…</p>';
    if (RP.error || !RP.total) return head + '<p class="k">Stored price history could not be read.</p>' + button;
    const name = { 1: "Trend up", 0: "Sideways", "-1": "Trend down" };
    return head + `<table class="mx2-tbl">${RP.rows.filter((r) => r.n).map((r) => `<tr><td>${name[r.dir]}</td><td>${r.n} samples · next 3 months ${pc(r.avg)} vs Nifty · ${Math.round(r.beat)}% beat Nifty</td></tr>`).join("")}</table>
      <p class="k">${RP.used} holdings, stored prices to ${new Date(RP.end * 1000).toISOString().slice(0, 10)}${RP.skipped ? `, ${RP.skipped} without enough history` : ""}. This is not your call record: it leaves out company scores, position size and the other checks. You picked these stocks knowing how they did, so compare the rows with each other, not with zero. The periods overlap, so there is less evidence than the sample count suggests.</p>`;
  }

  function card() {
    const rows = read(), head = '<div class="card" id="dlscore"><h3>Call scorecard: your holdings</h3>';
    if (!rows.length) return head + '<p class="k">No calls recorded yet. Recording starts once your holdings have finished analysing.</p>' + replayBox() + "</div>";
    const t = today();
    let nifty = niftyFor(), loading = !nifty;
    for (const s of new Set(rows.map((r) => r.s))) if (!seriesFor(s)) loading = true;
    const of = (s) => SER[s] || null;
    const S = C.score(rows, of, nifty, t);
    let body = "";
    if (loading) body = '<p class="k">Loading price history…</p>';
    else {
      const open = C.soFar(rows, of, nifty, t);
      body += "<h4>Current calls so far</h4>" + (open.length
        ? `<table class="mx2-tbl">${open.map((r) => `<tr><td><b>${esc(r.s)}</b> ${esc(r.a)}<br><span class="k">since ${r.d}</span></td><td>${pc(r.ret)} · ${pc(r.excess)} vs Nifty</td></tr>`).join("")}</table><p class="k">Still running, so not graded.</p>`
        : '<p class="k">Appears after the next trading day’s close.</p>');
      for (const hz of C.HORIZONS) {
        let hits = 0, graded = 0;
        const lines = Object.entries(S[hz].by).map(([a, g]) => {
          hits += g.hits; graded += g.graded;
          return `<tr><td>${esc(a)}</td><td>${C.verdict(g.hits, g.graded)} · average ${pc(g.avg)} vs Nifty</td></tr>`;
        }).join("");
        const all = graded ? `<tr><td><b>All graded</b></td><td><b>${C.verdict(hits, graded)}</b></td></tr>` : "";
        const first = C.addMonths(rows[0].d, hz);
        body += `<h4>After ${hz} month${hz > 1 ? "s" : ""}${hz === 1 ? " (early look)" : ""}</h4>` +
          (lines ? `<table class="mx2-tbl">${all}${lines}</table>` : `<p class="k">${first >= t ? "First check after " + first + "." : "No result yet."}</p>`) +
          (S[hz].nodata ? `<p class="k">${S[hz].nodata} call(s) could not be checked: price history is missing.</p>` : "");
      }
    }
    const old = rows.filter((r) => r.src === "j").length;
    const recent = rows.slice(-10).reverse().map((r) => `<tr><td>${r.d}</td><td><b>${esc(r.s)}</b> ${esc(r.a)} at ₹${r.p}</td></tr>`).join("");
    return head + `<p>${rows.length} calls on record since ${rows[0].d}${old ? `, ${old} of them from your earlier journal (taken before the buy checks)` : ""}.</p>${body}
      ${replayBox()}
      <details><summary>Latest calls</summary><table class="mx2-tbl">${recent}</table></details>
      <p class="k">Top up is right if the stock beat Nifty by more than ${C.COST}%. Trim or exit is right if it lagged Nifty by more than ${C.COST}%. Hold, review, gold and silver are not graded. The likely range is a 95% estimate and is optimistic when calls overlap in time. To record on days you do not open the app, set up the daily record job (see OPERATIONS.md).</p>
      <button class="chip" onclick="dlCallScore.export()">Export CSV</button></div>`;
  }

  function exportCsv() {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([C.csv(read())], { type: "text/csv" }));
    a.download = "dalallens-calls-" + today() + ".csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  const summary = () => { const r = read(); return r.length ? `<p class="k">${r.length} calls on record since ${r[0].d}. Results: My Analysis → Overview.</p>` : ""; };

  window.dlCallScore = { card, summary, seriesFor, niftyFor, tick, replay: runReplay, export: exportCsv };
  setTimeout(tick, 8000);
  setInterval(() => { if (!document.hidden) tick(); }, 30000);
})();
