// Trading cost and tax model used by the track-record scripts (pure functions, no network).
// Slippage depends on how easily a stock trades: turnover is the average daily traded value in ₹ crore.
// These are planning assumptions, not broker quotes. Change them here, and the scripts record the values used.
export const COST_MODEL = {
  fixedRoundTripPct: 0.10,          // brokerage, STT, stamp duty and exchange charges, both sides together
  slippageBands: [                  // [minimum turnover in ₹ crore, slippage per side in %]
    [50, 0.05], [10, 0.15], [1, 0.40], [0, 1.00],
  ],
  shortTermTaxPct: 20,              // applied to positive net returns only (conservative for holds under 12 months)
};

export function slippagePerSide(turnoverCr) {
  const t = Number(turnoverCr);
  if (!Number.isFinite(t) || t < 0) return COST_MODEL.slippageBands.at(-1)[1];
  for (const [min, s] of COST_MODEL.slippageBands) if (t >= min) return s;
  return COST_MODEL.slippageBands.at(-1)[1];
}

// Round-trip cost in percentage points for a stock with this turnover.
export function roundTripCostPct(turnoverCr) {
  return COST_MODEL.fixedRoundTripPct + 2 * slippagePerSide(turnoverCr);
}

// Gross % return -> net of costs -> net of tax (tax only on gains).
export function afterCostAndTax(grossPct, turnoverCr) {
  const net = grossPct - roundTripCostPct(turnoverCr);
  return net > 0 ? net * (1 - COST_MODEL.shortTermTaxPct / 100) : net;
}

export function describeModel() {
  const bands = COST_MODEL.slippageBands.map(([m, s], i, a) =>
    (i === 0 ? "≥ ₹" + m + " cr" : "₹" + m + "–" + a[i - 1][0] + " cr") + ": " + s + "% a side").join("; ");
  return "Round trip = " + COST_MODEL.fixedRoundTripPct + "% fixed + 2 × slippage (" + bands + "). Tax " +
    COST_MODEL.shortTermTaxPct + "% on gains (short-term). Not a broker quote.";
}
