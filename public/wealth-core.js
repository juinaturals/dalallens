// Whole-wealth maths (pure): several portfolios (self, spouse, HUF ...), stocks, ETFs, mutual funds, gold, debt and cash.
//   value(asset, price)           current value of one holding
//   classify(asset)               equity | debt | gold | cash | other (hybrid funds are split, see SPLIT)
//   summarize(assets, prices)     totals by portfolio, asset class, and household-level holding
//   checks(sum, opts)             concentration warnings across the whole household
//   rebalance(sum, targets, o)    what to move between asset classes, and which holdings to use
// Stocks held in two portfolios count as one holding for concentration (household exposure).
// Mutual funds and ETFs are NOT looked through to the stocks inside them: that data is not in the portal.
// Educational only. Taxes and charges are not included.
(function (root) {
  "use strict";
  const CLASSES = ["equity", "debt", "gold", "cash", "other"];
  const LABEL = { equity: "Equity", debt: "Debt", gold: "Gold and silver", cash: "Cash and liquid", other: "Other" };
  const TYPES = { stock: "Stock", etf: "ETF", mf: "Mutual fund", gold: "Gold (physical, SGB, digital)", debt: "Debt (FD, PPF, bonds)", cash: "Cash", other: "Other" };
  const SPLIT = { hybrid: { equity: 0.65, debt: 0.35 } };   // balanced or aggressive hybrid, unless the person sets a class
  const num = (v) => (typeof v === "number" && isFinite(v) ? v : null);
  const r0 = (v) => Math.round(v);

  // Exchange-traded funds that a broker app (Kite, INDmoney ...) lists beside shares. A listed symbol is matched by exact name, never by a
  // word inside it, because GOLDIAM, GOLDTECH and GOLDSTAR are ordinary companies, not gold.
  const GOLD_ETF = /^(GOLDBEES|GOLDCASE|GOLDETF|GOLDIETF|GOLDSHARE|AXISGOLD|HDFCGOLD|KOTAKGOLD|SBIGETS|AONEGOLD|LICMFGOLD|SETFGOLD|BSLGOLDETF|IVZINGOLD|GOLD1|QGOLDHALF|SILVERBEES|SILVERCASE|SILVERIETF|SILVERETF|AONESILVER|SILVER1)$|^SGB/;
  const CASH_ETF = /^(LIQUID[A-Z0-9]*|ABSLLIQUID|AONELIQUID|CASHIETF|GROWWLIQID)$/;
  const DEBT_ETF = /^(EBBETF\d+[A-Z0-9]*|LTGILTBEES|GILT5YBEES|NETFGILT5Y|NETFLTGILT|SDLBEES|BHARATBOND[A-Z0-9]*)$/;
  function etfInfo(sym) {
    const s = String(sym || "").trim().toUpperCase().replace(/\.NS$/, "");
    if (!s) return null;
    if (GOLD_ETF.test(s)) return { etf: true, cls: "gold" };
    if (CASH_ETF.test(s)) return { etf: true, cls: "cash" };
    if (DEBT_ETF.test(s)) return { etf: true, cls: "debt" };
    if (/(BEES|ETF|IETF)$/.test(s)) return { etf: true, cls: "equity" };
    return null;
  }
  // Best guess from the type and name. The person can always override it (asset.cls).
  function classify(a) {
    if (a.cls && (CLASSES.includes(a.cls) || a.cls === "hybrid")) return a.cls;
    if ((a.type === "stock" || a.type === "etf") && a.sym) { const e = etfInfo(a.sym); if (e) return e.cls; }
    const n = (String(a.name || "") + " " + String(a.sym || "")).toLowerCase();
    if (a.type === "stock") return "equity";
    if (a.type === "gold") return "gold";
    if (a.type === "debt") return "debt";
    if (a.type === "cash") return "cash";
    if (a.type === "other") return "other";
    if (/gold|silver|sgb|augmont/.test(n)) return "gold";
    if (/liquid|overnight|money market|ultra short|cash/.test(n)) return "cash";
    if (/arbitrage/.test(n)) return "debt";
    if (/gilt|g-?sec|bond|debt|income|duration|credit risk|corporate|banking and psu|banking & psu|psu|floater|target maturity|sdl|fixed|treasury|10 ?yr/.test(n)) return "debt";
    if (/hybrid|balanced|advantage|equity savings|multi.?asset/.test(n)) return "hybrid";
    return "equity";   // index, large/mid/small cap, flexi, ELSS, sector ETFs
  }
  function value(a, price) {
    const u = num(a.units), p = num(price) > 0 ? price : (num(a.px) > 0 ? a.px : null);
    return u > 0 && p ? u * p : null;
  }
  // assets: [{id, pf, type, sym, code, name, units, cost, px, pxAt, cls}], prices: { id -> price }, portfolios: [{id, name}]
  function summarize(assets, prices, portfolios) {
    const rows = [], unpriced = [];
    for (const a of assets || []) {
      const v = value(a, prices && prices[a.id]);
      if (v == null) { unpriced.push(a); continue; }
      const cost = num(a.cost) != null ? a.cost * a.units : null, c = classify(a);
      const parts = SPLIT[c] || { [c]: 1 };
      rows.push({ ...a, val: v, invested: cost, cls2: c, parts });
    }
    const total = rows.reduce((t, x) => t + x.val, 0);
    const byClass = Object.fromEntries(CLASSES.map((k) => [k, 0]));
    const byPf = {}, key = {};
    for (const x of rows) {
      for (const [k, f] of Object.entries(x.parts)) byClass[k] += x.val * f;
      byPf[x.pf] = (byPf[x.pf] || 0) + x.val;
      // household holding: same stock / ETF / fund across portfolios is one position
      const hk = x.type + ":" + (x.sym || x.code || x.name);
      const h = key[hk] || (key[hk] = { key: hk, type: x.type, sym: x.sym || "", code: x.code || "", name: x.name || x.sym || "", val: 0, pfs: {}, cls2: x.cls2, sector: x.sector || "" });
      h.val += x.val; h.pfs[x.pf] = (h.pfs[x.pf] || 0) + x.val;
    }
    const holdings = Object.values(key).sort((a, b) => b.val - a.val).map((h) => ({ ...h, w: total ? h.val / total * 100 : 0 }));
    const pct = (v) => (total ? v / total * 100 : 0);
    return {
      total, rows, unpriced, holdings,
      byClass: CLASSES.map((k) => ({ cls: k, label: LABEL[k], val: byClass[k], w: pct(byClass[k]) })),
      byPortfolio: (portfolios || []).map((p) => ({ id: p.id, name: p.name, val: byPf[p.id] || 0, w: pct(byPf[p.id] || 0) })),
      invested: rows.reduce((t, x) => t + (x.invested || 0), 0), investedKnown: rows.every((x) => x.invested != null),
    };
  }

  const DEFAULT_LIMITS = { stock: 10, fund: 25, top5: 40, sector: 30, classOver: 10, portfolio: 80 };
  // Warnings across the whole household. Each: { level: "high"|"medium", text }.
  function checks(sum, opts) {
    const L = { ...DEFAULT_LIMITS, ...((opts && opts.limits) || {}) }, targets = opts && opts.targets, out = [];
    if (!sum || !(sum.total > 0)) return out;
    const f1 = (v) => v.toFixed(1);
    for (const h of sum.holdings) {
      if (h.type === "stock" && h.w > L.stock) {
        const pfs = Object.keys(h.pfs).length;
        out.push({ level: h.w > L.stock * 1.5 ? "high" : "medium", kind: "stock", sym: h.sym, text: h.name + " is " + f1(h.w) + "% of your total wealth" + (pfs > 1 ? " across " + pfs + " portfolios" : "") + " (limit " + L.stock + "%)." });
      } else if ((h.type === "mf" || h.type === "etf") && h.w > L.fund && h.cls2 === "equity") {
        out.push({ level: "medium", kind: "fund", text: h.name + " is " + f1(h.w) + "% of your total wealth (limit " + L.fund + "% for one fund)." });
      }
    }
    const stocks = sum.holdings.filter((h) => h.type === "stock").sort((a, b) => b.val - a.val), top5 = stocks.slice(0, 5).reduce((t, h) => t + h.w, 0);
    if (stocks.length >= 5 && top5 > L.top5) out.push({ level: "medium", kind: "top5", text: "Your five largest direct stocks are " + f1(top5) + "% of your total wealth (limit " + L.top5 + "%)." });
    const sec = {};
    for (const h of stocks) { const s = h.sector || "Unknown"; sec[s] = (sec[s] || 0) + h.w; }
    for (const [s, w] of Object.entries(sec)) if (s !== "Unknown" && w > L.sector) out.push({ level: "medium", kind: "sector", text: s + " is " + f1(w) + "% of your total wealth through direct stocks (limit " + L.sector + "%). Funds are not counted here." });
    if (targets) for (const c of sum.byClass) { const t = targets[c.cls]; if (t != null && c.w > t + L.classOver) out.push({ level: "medium", kind: "class", text: c.label + " is " + f1(c.w) + "% against a target of " + t + "%." }); }
    for (const p of sum.byPortfolio) if (sum.byPortfolio.length > 1 && p.w > L.portfolio) out.push({ level: "medium", kind: "portfolio", text: p.name + " holds " + f1(p.w) + "% of the household's wealth. That is a planning point (succession, tax slabs, clubbing), not a market risk." });
    if (sum.unpriced.length) out.push({ level: "medium", kind: "unpriced", text: sum.unpriced.length + " holding" + (sum.unpriced.length > 1 ? "s have" : " has") + " no price and " + (sum.unpriced.length > 1 ? "are" : "is") + " left out of every figure here: " + sum.unpriced.slice(0, 5).map((a) => a.name || a.sym).join(", ") + "." });
    return out.sort((a, b) => (a.level === "high" ? 0 : 1) - (b.level === "high" ? 0 : 1));
  }

  // targets: { equity: 60, debt: 25, gold: 10, cash: 5 } (percent, should add to 100)
  // o: { money (new cash to invest), mode: "buy" (new money only, no selling) | "full" }
  function rebalance(sum, targets, o) {
    o = o || {};
    const tsum = CLASSES.reduce((t, k) => t + (num(targets && targets[k]) || 0), 0);
    if (!sum || !(sum.total > 0)) return { ok: false, error: "Add some holdings first." };
    if (Math.abs(tsum - 100) > 0.5) return { ok: false, error: "The targets add up to " + tsum + "%. They must add up to 100%." };
    const money = Math.max(0, num(o.money) || 0), newTotal = sum.total + money;
    const cls = sum.byClass.map((c) => { const tv = newTotal * ((targets[c.cls] || 0) / 100); return { ...c, target: targets[c.cls] || 0, targetVal: tv, gap: tv - c.val }; });
    let moves;
    if (o.mode === "full") moves = cls.map((c) => ({ cls: c.cls, label: c.label, amount: r0(c.gap) }));
    else {
      const pos = cls.map((c) => Math.max(0, c.gap)), S = pos.reduce((a, b) => a + b, 0);
      moves = cls.map((c, i) => ({ cls: c.cls, label: c.label, amount: r0(S > 0 ? pos[i] * Math.min(1, money / S) : 0) }));
    }
    // which holdings to use inside each class
    const picks = [];
    for (const m of moves) {
      if (!m.amount || Math.abs(m.amount) < 1) continue;
      const inCls = sum.holdings.filter((h) => h.cls2 === m.cls);
      if (m.amount < 0) {
        // sell the most over-weight first; direct stocks above the limit come first
        const order = [...inCls].sort((a, b) => b.w - a.w);
        let left = -m.amount;
        for (const h of order) { if (left <= 0) break; const take = Math.min(left, h.val); picks.push({ cls: m.cls, key: h.key, name: h.name, type: h.type, sym: h.sym, code: h.code, side: "SELL", amount: r0(take) }); left -= take; }
      } else if (inCls.length) {
        // add to what you already hold, spreading by the smallest positions first so no single holding grows past the stock limit
        const room = (h) => (h.type === "stock" ? Math.max(0, newTotal * DEFAULT_LIMITS.stock / 100 - h.val) : Infinity);
        const order = [...inCls].sort((a, b) => a.val - b.val); let left = m.amount;
        const per = m.amount / order.length;
        for (const h of order) { const put = Math.min(per, room(h)); if (put > 0) { picks.push({ cls: m.cls, key: h.key, name: h.name, type: h.type, sym: h.sym, code: h.code, side: "BUY", amount: r0(put) }); left -= put; } }
        if (left > 1) picks.push({ cls: m.cls, key: "", name: "Another " + m.label.toLowerCase() + " holding", type: "", side: "BUY", amount: r0(left), note: "Your current holdings in this class are at their limit, so choose another instrument." });
      } else picks.push({ cls: m.cls, key: "", name: "You hold nothing in " + m.label.toLowerCase(), type: "", side: "BUY", amount: m.amount, note: "Choose an instrument yourself (for example an index fund, a gold ETF or a liquid fund)." });
    }
    return { ok: true, classes: cls, moves, picks, money, newTotal, leftover: Math.max(0, r0(money - moves.filter((m) => m.amount > 0).reduce((t, m) => t + m.amount, 0))) };
  }

  // ---- fund file import (Zerodha Console / Coin holdings, INDmoney or a CAS export saved as CSV) ----
  function csvSplit(text) {
    const rows = []; let r = [], c = "", q = false; const t = String(text || "").replace(/^\uFEFF/, "");
    for (let i = 0; i < t.length; i++) {
      const ch = t[i];
      if (q) { if (ch === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; }
      else if (ch === '"') q = true;
      else if (ch === "," || ch === "\t" || ch === ";") { r.push(c); c = ""; }
      else if (ch === "\n" || ch === "\r") { if (ch === "\r" && t[i + 1] === "\n") i++; r.push(c); c = ""; if (r.some((x) => x.trim())) rows.push(r); r = []; }
      else c += ch;
    }
    r.push(c); if (r.some((x) => x.trim())) rows.push(r);
    return rows;
  }
  // Returns { rows: [{ name, isin, units, avg }], skippedEtf, error }. Listed symbols (GOLDBEES, NIFTYBEES ...) are skipped: they are already in
  // the Portfolio tab as shares, and counting them again here would double them.
  function parseFundCsv(text) {
    const all = csvSplit(text), norm = (h) => String(h || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    const hi = all.findIndex((r) => r.some((c) => /isin|scheme|fund|symbol|instrument/.test(norm(c))) && r.some((c) => /unit|quantity|qty|balance/.test(norm(c))));
    if (hi < 0) return { rows: [], skippedEtf: 0, error: "I could not find a header row with a fund name and units. Use the holdings file from Console or INDmoney." };
    const h = all[hi].map(norm), find = (...res) => { for (const re of res) { const i = h.findIndex((x) => re.test(x)); if (i >= 0) return i; } return -1; };
    const iN = find(/^(schemename|fundname|scheme|fund|symbol|instrument|security|name)/), iI = find(/isin/),
      iU = find(/quantityavail/, /^units/, /unitsheld/, /^quantity$/, /^qty/, /balance/), iA = find(/average(price|nav|cost)/, /^avg(price|nav|cost)/, /buyprice|purchasenav/),
      iV = find(/invested|costvalue|totalcost|purchasevalue|buyvalue/);
    if (iN < 0 || iU < 0) return { rows: [], skippedEtf: 0, error: "The file has no fund-name or units column." };
    const num = (v) => { const n = parseFloat(String(v == null ? "" : v).replace(/[₹,\s]/g, "")); return Number.isFinite(n) ? n : null; };
    const rows = []; let skippedEtf = 0;
    for (const r of all.slice(hi + 1)) {
      const name = String(r[iN] || "").trim(), isin = iI >= 0 ? String(r[iI] || "").trim().toUpperCase() : "", units = num(r[iU]);
      if (!name || !(units > 0)) continue;
      if (isin && !/^INF/.test(isin)) continue;              // a share, not a fund
      if (!/\s/.test(name)) { skippedEtf++; continue; }       // one word: an exchange symbol, so already a Portfolio-tab holding
      let avg = iA >= 0 ? num(r[iA]) : null; const inv = iV >= 0 ? num(r[iV]) : null;
      if (!(avg > 0) && inv > 0) avg = inv / units;
      rows.push({ name, isin, units, avg: avg > 0 ? Math.round(avg * 10000) / 10000 : null });
    }
    return { rows, skippedEtf, error: rows.length ? "" : "No mutual fund rows found in the file." };
  }
  const api = { parseFundCsv, CLASSES, LABEL, TYPES, DEFAULT_LIMITS, etfInfo, classify, value, summarize, checks, rebalance };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.DLWealthCore = api;
})(typeof window !== "undefined" ? window : globalThis);
