// Plan tab maths: core-and-satellite plan and a check of your holdings against it.
// Pure functions only (no DOM). Educational rules of thumb, not investment advice.
(function () {
  "use strict";

  // Share of money in broad index funds ("core") by risk level, the most any one stock may take,
  // and how many individual stocks is still easy to follow.
  const RISK = {
    conservative: { label: "Conservative", coreMin: 80, maxStock: 5, maxStocks: 5 },
    balanced: { label: "Balanced", coreMin: 70, maxStock: 8, maxStocks: 8 },
    aggressive: { label: "Growth", coreMin: 50, maxStock: 15, maxStocks: 12 },
  };

  // Index funds treated as "core". Check this list matches the funds you actually hold.
  const CORE_SYMBOLS = ["NIFTYBEES", "JUNIORBEES"];
  const CORE_NOTE = "Core = broad index funds (" + CORE_SYMBOLS.join(", ") + "). Check this list matches the funds you hold.";
  const RATES = [8, 10, 12]; // fixed example returns, not forecasts
  const DISCLAIMER = "Educational only. Not investment advice. Figures are illustrations, not forecasts; returns vary and can be negative.";
  const SECTOR_WARN = 25; // warn when one sector is this % of the whole amount

  const r2 = n => Math.round(n * 100) / 100;

  // Future value of a monthly SIP at an annual rate, paid at the start of each month.
  function sipValue(monthly, years, annualPct) {
    const n = Math.round(years * 12);
    const r = annualPct / 100 / 12;
    if (!n) return 0;
    if (r === 0) return monthly * n;
    return monthly * ((Math.pow(1 + r, n) - 1) / r) * (1 + r);
  }

  // Build the monthly split. stocks: [{sym, sector}] (optional individual stocks).
  function plan(input) {
    const o = input || {};
    const amount = Number(o.amount);
    const years = Number(o.years);
    const cfg = RISK[o.risk];
    if (!(amount >= 500)) return { error: "Enter a monthly amount of at least ₹500." };
    if (!(years >= 1 && years <= 40)) return { error: "Enter a period between 1 and 40 years." };
    if (!cfg) return { error: "Choose a risk level." };

    const seen = new Set();
    const stocks = (Array.isArray(o.stocks) ? o.stocks : [])
      .map(s => ({ sym: String((s && s.sym) || "").trim().toUpperCase(), sector: (s && s.sector) || "Unknown" }))
      .filter(s => s.sym && !seen.has(s.sym) && seen.add(s.sym));

    const warnings = [];
    if (stocks.length > cfg.maxStocks) {
      warnings.push("That is " + stocks.length + " individual stocks. For this risk level, " + cfg.maxStocks + " or fewer is easier to follow.");
    }

    // Split the satellite share equally, capping each stock. Any excess goes to the core.
    const satShare = 100 - cfg.coreMin;
    const perStockPct = stocks.length ? Math.min(cfg.maxStock, satShare / stocks.length) : 0;
    const satellites = stocks.map(s => ({
      sym: s.sym,
      sector: s.sector,
      pct: r2(perStockPct),
      amount: Math.round(amount * perStockPct / 100),
    }));
    const satPct = r2(perStockPct * stocks.length);
    const corePct = r2(100 - satPct);
    if (stocks.length && perStockPct < satShare / stocks.length) {
      warnings.push("Single stocks are capped at " + cfg.maxStock + "% each, so the rest of the money goes to the index funds.");
    }

    const bySector = {};
    satellites.forEach(s => { bySector[s.sector] = (bySector[s.sector] || 0) + s.pct; });
    Object.keys(bySector).forEach(k => {
      if (bySector[k] >= SECTOR_WARN) warnings.push(k + " is " + r2(bySector[k]) + "% of the plan. Consider spreading across sectors.");
    });

    return {
      riskLabel: cfg.label,
      amount,
      years,
      core: { amount: Math.round(amount * corePct / 100), pct: corePct, note: CORE_NOTE },
      satellites,
      warnings,
      projections: RATES.map(annualPct => ({
        annualPct,
        invested: Math.round(amount * 12 * years),
        value: Math.round(sipValue(amount, years, annualPct)),
      })),
      disclaimer: DISCLAIMER,
    };
  }

  // Compare saved holdings with the plan. holds: [{s, q, a}] (symbol, quantity, average cost).
  // prices: {SYMBOL: price}. sectors: {SYMBOL: sector}.
  function gapView(holds, prices, sectors, risk) {
    const cfg = RISK[risk] || RISK.balanced;
    const px = prices || {};
    const sec = sectors || {};
    const byStock = {};
    const unpriced = [];

    (Array.isArray(holds) ? holds : []).forEach(h => {
      const sym = String((h && h.s) || "").toUpperCase();
      const q = Number(h && h.q);
      if (!sym || !(q > 0)) return;
      const price = Number(px[sym]);
      if (!(price > 0)) { if (!unpriced.includes(sym)) unpriced.push(sym); return; }
      byStock[sym] = (byStock[sym] || 0) + q * price;
    });

    const notes = [];
    const total = Object.values(byStock).reduce((a, b) => a + b, 0);
    if (unpriced.length) notes.push("No price yet for: " + unpriced.join(", ") + ". They are not counted.");
    if (!total) {
      notes.push(notes.length ? "Nothing to compare yet." : "No holdings yet. Add holdings in the Portfolio tab to compare them with the plan.");
      return {
        riskLabel: cfg.label, total: 0, notes,
        core: { value: 0, pct: 0, target: cfg.coreMin },
        satellites: { value: 0, pct: 0 },
        perStock: [],
      };
    }

    const coreValue = CORE_SYMBOLS.reduce((a, s) => a + (byStock[s] || 0), 0);
    const satValue = total - coreValue;
    const corePct = coreValue / total * 100;
    const satPct = satValue / total * 100;

    const perStock = Object.keys(byStock)
      .filter(s => !CORE_SYMBOLS.includes(s))
      .map(s => {
        const pct = byStock[s] / total * 100;
        return { sym: s, sector: sec[s] || "Unknown", value: byStock[s], pct, max: cfg.maxStock, over: pct > cfg.maxStock };
      })
      .sort((a, b) => b.value - a.value);

    if (corePct < cfg.coreMin) {
      notes.push("Index funds are " + corePct.toFixed(0) + "% of your priced holdings, below the " + cfg.coreMin + "% target for this risk level.");
    }
    perStock.filter(x => x.over).forEach(x => {
      notes.push(x.sym + " is " + x.pct.toFixed(1) + "% of your priced holdings. The limit for this risk level is " + x.max + "%.");
    });
    if (perStock.length > cfg.maxStocks) {
      notes.push("You hold " + perStock.length + " individual stocks. For this risk level, " + cfg.maxStocks + " or fewer is easier to follow.");
    }

    return {
      riskLabel: cfg.label,
      total,
      core: { value: coreValue, pct: corePct, target: cfg.coreMin },
      satellites: { value: satValue, pct: satPct },
      perStock,
      notes,
    };
  }

  const api = { RISK, CORE_SYMBOLS, plan, gapView, sipValue };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  globalThis.DLBuildPlan = api;
})();
