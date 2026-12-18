// Order-flow estimates from candles (free data has no trade-by-trade feed). Each bar's volume is
// split by where it closed inside its range, so these are estimates, not true buyer/seller counts.
(function (g) {
  const delta = (b) => b.map((x) => (x.high > x.low ? (x.volume * (2 * x.close - x.high - x.low)) / (x.high - x.low) : 0));
  const cvd = (b) => { let s = 0; return delta(b).map((d) => (s += d)); };
  g.DLFlow = { delta, cvd };
})(globalThis);
