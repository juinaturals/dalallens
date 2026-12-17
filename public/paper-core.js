// Paper trading maths (pure, long only). Charges are a flat 0.1% per side, an estimate.
(function (g) {
  const FEE = 0.001, fresh = (cash = 1000000) => ({ start: cash, cash, pos: {}, log: [], realised: 0 });
  function trade(a, side, s, q, price, extra = {}) {
    if (!Number.isInteger(q) || q < 1 || !(price > 0)) return "Enter a whole quantity of 1 or more.";
    const p = a.pos[s] || { q: 0, avg: 0 }, fee = q * price * FEE;
    let pl = null;
    if (side === "BUY") {
      if (q * price + fee > a.cash) return "Not enough practice cash.";
      a.cash -= q * price + fee;
      a.pos[s] = { ...p, avg: (p.q * p.avg + q * price + fee) / (p.q + q), q: p.q + q, ...extra };
    } else {
      if (q > p.q) return "You hold only " + p.q + ".";
      pl = q * (price - p.avg) - fee; a.cash += q * price - fee; a.realised += pl;
      if (q === p.q) delete a.pos[s]; else a.pos[s] = { ...p, q: p.q - q };
    }
    a.log.push({ t: Date.now(), side, s, q, price, pl });
    return "";
  }
  // Sells the whole position when the stop-loss or target is reached.
  function triggers(a, prices) {
    return Object.entries(a.pos).filter(([s, p]) => prices[s] > 0 && ((p.sl && prices[s] <= p.sl) || (p.tg && prices[s] >= p.tg)))
      .map(([s, p]) => { trade(a, "SELL", s, p.q, prices[s]); return s; });
  }
  g.DLPaper = { fresh, trade, triggers };
})(globalThis);
