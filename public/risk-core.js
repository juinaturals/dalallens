// Portfolio risk maths (pure; used by risk.html and tests).
(function (g) {
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const rets = (p) => p.slice(1).map((v, i) => v / p[i] - 1);
  const cov = (a, b) => { const x = mean(a), y = mean(b); return a.reduce((s, v, i) => s + (v - x) * (b[i] - y), 0) / (a.length - 1); };
  const corr = (a, b) => cov(a, b) / Math.sqrt(cov(a, a) * cov(b, b) || 1);
  // hs: [{s,q,px:Map(day->close)}], nifty: Map(day->close). Uses only days every series has.
  function analyse(hs, nifty) {
    const days = [...nifty.keys()].filter((d) => hs.every((h) => h.px.has(d))).sort((a, b) => a - b);
    if (days.length < 60) return null;
    const val = days.map((d) => hs.reduce((s, h) => s + h.q * h.px.get(d), 0));
    const rp = rets(val), rn = rets(days.map((d) => nifty.get(d)));
    let peak = val[0], dd = 0;
    for (const v of val) { peak = Math.max(peak, v); dd = Math.min(dd, v / peak - 1); }
    const last = val.at(-1), R = hs.map((h) => rets(days.map((d) => h.px.get(d))));
    const rows = hs.map((h, i) => {
      const w = (h.q * h.px.get(days.at(-1))) / last;
      return { s: h.s, w, risk: (w * cov(R[i], rp)) / cov(rp, rp), beta: cov(R[i], rn) / cov(rn, rn) };
    }).sort((a, b) => b.risk - a.risk);
    const pairs = [];
    for (let i = 0; i < hs.length; i++) for (let j = i + 1; j < hs.length; j++) {
      const c = corr(R[i], R[j]); if (c > 0.7) pairs.push([hs[i].s, hs[j].s, c]);
    }
    return { days: days.length, value: last, ret: last / val[0] - 1, niftyRet: nifty.get(days.at(-1)) / nifty.get(days[0]) - 1,
      vol: Math.sqrt(cov(rp, rp) * 252), dd, beta: cov(rp, rn) / cov(rn, rn), rows, pairs: pairs.sort((a, b) => b[2] - a[2]).slice(0, 8) };
  }
  g.DLRisk = { analyse };
})(globalThis);
