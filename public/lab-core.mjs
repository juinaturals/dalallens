// Strategy Lab maths. Uses the same runStrategy as the nightly backtest, so there is one set of rules.
export function simulate(b, S, { run, indicators }, { capital = 100000, riskPct = 1, costPct = 0.3, from = null } = {}) {
  const P = b.c.length, last = b.c[P - 1];
  // One flat placeholder bar stands for "the next open", so today's signals show up as pending orders.
  const add = (a, v) => [...a, v];
  const bb = { t: add(b.t, b.t[P - 1] + 86400), o: add(b.o, last), h: add(b.h, last), l: add(b.l, last), c: add(b.c, last) };
  const x = indicators(bb);
  let k = from ? b.t.findIndex((t) => day(t) >= from) : 200;
  if (k < 0) k = P;
  const R = { ...S, entry: (x, i) => i >= k && S.entry(x, i) };
  let cash = capital, peak = capital, maxDD = 0;
  const trades = [];
  for (const t of run(bb, R, costPct, x)) {
    const stop = S.stopAtr ? t.entryPx - S.stopAtr * x.atr14[t.entryI - 1] : null;
    const perShare = stop != null ? t.entryPx - stop : t.entryPx;
    const qty = Math.max(0, Math.floor(Math.min((cash * riskPct / 100) / perShare, cash / (t.entryPx * (1 + costPct / 100)))));
    const status = t.entryI === P ? "buy next open" : t.exitI === P ? (t.reason === "end" ? "open" : "sell next open") : "closed";
    const pl = status === "buy next open" ? 0 : qty * (t.exitPx - t.entryPx) - qty * t.entryPx * costPct / 100;
    cash += pl; peak = Math.max(peak, cash); maxDD = Math.min(maxDD, cash / peak - 1);
    trades.push({ ...t, qty, stop, pl, status, late: t.entryI >= Math.floor(P * 0.7) });
  }
  const done = trades.filter((t) => t.status === "closed");
  const holdFrom = from ? k + 1 : k;
  return {
    trades, profit: cash - capital, retPct: (cash / capital - 1) * 100, maxDD: maxDD * 100,
    closed: done.length, winRate: done.length ? done.filter((t) => t.pl > 0).length / done.length * 100 : null,
    latePL: trades.filter((t) => t.late).reduce((s, t) => s + t.pl, 0),
    holdPct: holdFrom < P ? (last / b.o[holdFrom] - 1) * 100 - costPct : null,
  };
}
export const day = (t) => new Date(t * 1000).toISOString().slice(0, 10); // candle times are already shifted to IST
