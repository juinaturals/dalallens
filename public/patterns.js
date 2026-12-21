// Batch 2 and 3: pattern detection and a per-stock backtest of each pattern.
// Rule-based and causal: a pivot is only used once its confirming bar has closed, so the backtest never looks ahead.
// Patterns: double bottom, double top, head and shoulders, inverse head and shoulders.
// Input: a series { t, o, h, l, c, v } (arrays, t = unix seconds, one bar per period: day, week or month).
(function () {
  const TOL = 0.03;        // two bottoms or tops within 3 percent
  const HORIZON = 40;      // bars to wait for the target or stop after a breakout

  // Zig-zag: swing highs and lows, each confirmed only after price has moved `pct` away from it.
  function zigzag(H, L, pct) {
    const P = [];
    const n = H.length;
    if (n < 3) return P;
    let trend = 1, ext = { i: 0, p: H[0] };
    for (let i = 1; i < n; i++) {
      if (trend > 0) {
        if (H[i] >= ext.p) ext = { i, p: H[i] };
        else if (L[i] <= ext.p * (1 - pct)) { P.push({ i: ext.i, conf: i, p: ext.p, t: "H" }); trend = -1; ext = { i, p: L[i] }; }
      } else {
        if (L[i] <= ext.p) ext = { i, p: L[i] };
        else if (H[i] >= ext.p * (1 + pct)) { P.push({ i: ext.i, conf: i, p: ext.p, t: "L" }); trend = 1; ext = { i, p: H[i] }; }
      }
    }
    return P;
  }

  // Patterns whose last pivot is Q[last]. Q holds confirmed pivots only, alternating H and L.
  function findAt(Q, close) {
    const out = [];
    const n = Q.length;
    if (n < 3) return out;
    const last = Q[n - 1];
    const mk = (type, bias, piv, neck, stop, target) => ({
      type, bias, pivots: piv, neck, stop, target,
      endI: last.i, endConf: last.conf,
      breakout: bias === "bull" ? close > neck : close < neck,
    });
    if (last.t === "L") {
      const H = Q[n - 2], L1 = Q[n - 3];
      if (L1.t === "L" && H.t === "H") {
        const low = Math.min(L1.p, last.p), height = H.p - low;
        if (Math.abs(L1.p - last.p) / low <= TOL && height / H.p >= 0.05)
          out.push(mk("double_bottom", "bull", [L1, H, last], H.p, low, H.p + height));
      }
    } else {
      const L = Q[n - 2], H1 = Q[n - 3];
      if (H1.t === "H" && L.t === "L") {
        const high = Math.max(H1.p, last.p), height = high - L.p;
        if (Math.abs(H1.p - last.p) / high <= TOL && height / high >= 0.05)
          out.push(mk("double_top", "bear", [H1, L, last], L.p, high, L.p - height));
      }
    }
    if (n >= 5) {
      const [a, b, c, d, e] = Q.slice(n - 5);
      if (last.t === "H" && a.t === "H" && c.t === "H" && b.t === "L" && d.t === "L") {
        // head c is the highest peak, shoulders a and e are similar
        if (c.p > a.p && c.p > e.p && Math.abs(a.p - e.p) / Math.max(a.p, e.p) <= 0.05) {
          const neck = (b.p + d.p) / 2, height = c.p - neck;
          out.push(mk("head_shoulders", "bear", [a, b, c, d, e], neck, c.p, neck - height));
        }
      }
      if (last.t === "L" && a.t === "L" && c.t === "L" && b.t === "H" && d.t === "H") {
        if (c.p < a.p && c.p < e.p && Math.abs(a.p - e.p) / Math.max(a.p, e.p) <= 0.05) {
          const neck = (b.p + d.p) / 2, height = neck - c.p;
          out.push(mk("inverse_head_shoulders", "bull", [a, b, c, d, e], neck, c.p, neck + height));
        }
      }
    }
    return out;
  }

  // Patterns ending at any of the last 4 confirmed pivots, so a breakout is still seen after a newer swing.
  function patternsNow(Q, close) {
    const out = [];
    const seen = new Set();
    for (let k = Math.max(2, Q.length - 4); k <= Q.length; k++) {
      if (k < 3) continue;
      for (const p of findAt(Q.slice(0, k), close)) {
        const key = p.type + ":" + p.endI;
        if (!seen.has(key)) { seen.add(key); out.push(p); }
      }
    }
    return out;
  }

  const NAMES = { double_bottom: "Double bottom", double_top: "Double top", head_shoulders: "Head and shoulders", inverse_head_shoulders: "Inverse head and shoulders" };
  const WINDOW = { D: 120, W: 30, M: 12 }; // how recent a pattern must be to count as "current", in bars

  // Backtest: every breakout of every pattern in this series, and what happened in the next HORIZON bars.
  function backtest(s, pivots) {
    const n = s.c.length;
    const signals = [];
    const seen = new Set();
    let k = 0;
    const Q = [];
    for (let i = 0; i < n; i++) {
      while (k < pivots.length && pivots[k].conf <= i) Q.push(pivots[k++]);
      if (Q.length < 3) continue;
      for (const p of patternsNow(Q, s.c[i])) {
        const key = p.type + ":" + p.endI;
        if (seen.has(key) || !p.breakout) continue;
        seen.add(key);
        const entry = s.c[i];
        let result = null, ret = null;
        for (let j = i + 1; j < Math.min(n, i + 1 + HORIZON); j++) {
          const hitT = p.bias === "bull" ? s.h[j] >= p.target : s.l[j] <= p.target;
          const hitS = p.bias === "bull" ? s.l[j] <= p.stop : s.h[j] >= p.stop;
          if (hitS) { result = "stop"; ret = (p.stop - entry) / entry; break; }   // stop first if both happen in one bar
          if (hitT) { result = "target"; ret = (p.target - entry) / entry; break; }
        }
        if (!result) { const last = Math.min(n - 1, i + HORIZON); result = "timeout"; ret = (s.c[last] - entry) / entry; }
        if (p.bias === "bear") ret = -ret;
        signals.push({ type: p.type, bias: p.bias, t: s.t[i], entry, target: p.target, stop: p.stop, result, ret });
      }
    }
    return signals;
  }

  // Full analysis for one timeframe. opts.window overrides how recent "current" means.
  function analyse(s, tf, opts = {}) {
    if (!s || !s.c || s.c.length < 30) return null;
    const pct = opts.swing || 0.05;
    const pivots = zigzag(s.h, s.l, pct);
    const n = s.c.length;
    const win = opts.window || WINDOW[tf || "D"] || 120;
    // latest: patterns whose last pivot is recent and whose breakout is current or still forming
    const latestAll = patternsNow(pivots, s.c[n - 1]).filter((p) => p.endI >= n - win).sort((x, y) => x.endI - y.endI);
    const latest = latestAll.length ? latestAll[latestAll.length - 1] : null;
    const sig = backtest(s, pivots);
    const byType = {};
    for (const g of sig) {
      (byType[g.type] = byType[g.type] || []).push(g);
    }
    const stats = (arr) => {
      if (!arr || !arr.length) return { n: 0, hits: 0, hitRate: null, avgRet: null };
      const hits = arr.filter((x) => x.result === "target").length;
      return { n: arr.length, hits, hitRate: hits / arr.length, avgRet: arr.reduce((a, x) => a + x.ret, 0) / arr.length };
    };
    const rec = latest ? latest.type : null;
    const lines = [];
    if (latest) {
      lines.push({ price: latest.neck, title: "Neckline", color: "#d9a441", style: 2 });
      lines.push({ price: latest.target, title: "Target", color: "#2563eb", style: 0 });
      lines.push({ price: latest.stop, title: "Stop", color: "#dc2626", style: 0 });
    }
    return {
      latest,
      latestDate: latest ? s.t[latest.endI] : null,
      lines,
      stats: { all: stats(sig), byType: Object.fromEntries(Object.keys(byType).map((k) => [k, stats(byType[k])])), current: rec ? stats(byType[rec]) : null },
      recent: sig.slice(-6).reverse(),
      pivots: pivots.length,
    };
  }

  const pct = (x) => (x == null ? "not enough data" : (x * 100).toFixed(0) + "%");
  const money = (x) => (x == null ? "" : x.toFixed(1));
  const dateOf = (t) => new Date((t + 19800) * 1000).toISOString().slice(0, 10);

  // HTML for the pattern panel. Honest wording: this is a record of past results, not a forecast.
  if (typeof fetch === "function") fetch("pattern-evidence.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).then((j) => { window.PATTERN_EVIDENCE = j; }).catch(() => {});
  function html(a) {
    if (!a) return "";
    const L = a.latest;
    const cur = a.stats.current;
    const lines = [];
    if (!L) {
      lines.push(`<p class="k">No double top or bottom, or head and shoulders, has formed recently on this chart.</p>`);
    } else {
      const status = L.breakout ? "breakout confirmed" : "still forming, waiting for a close beyond the neckline";
      lines.push(`<p><b>${NAMES[L.type]}</b> (${L.bias === "bull" ? "bullish" : "bearish"}), ${dateOf(a.latestDate)}: ${status}.</p>`);
      lines.push(`<p class="k">Neckline ${money(L.neck)} · Target ${money(L.target)} · Stop ${money(L.stop)}</p>`);
      if (cur && cur.n) {
        lines.push(`<p class="k">In the past 10 years this stock had ${cur.n} ${NAMES[L.type].toLowerCase()} breakouts. ${cur.hits} reached the target before the stop (${pct(cur.hitRate)}). Average result ${pct(cur.avgRet)}.</p>`);
      } else {
        lines.push(`<p class="k">Not enough past breakouts of this pattern on this stock to show a record.</p>`);
      }
    }
    const all = a.stats.all;
    if (all.n) lines.push(`<p class="k">All patterns together: ${all.n} breakouts, ${pct(all.hitRate)} reached the target first.</p>`);
    // Market-wide track record of this pattern, next to the signal (public/pattern-evidence.json).
    if (L && window.DLEvidence && window.PATTERN_EVIDENCE) {
      const e = DLEvidence.summary(window.PATTERN_EVIDENCE, NAMES[L.type], L.bias === "bull" ? "bull" : "bear", !!L.breakout);
      if (e.hasRecord) lines.push(`<p class="k"><b>${esc(e.label)}</b></p><p class="k">${esc(e.test)}</p><p class="k">${esc(e.train)}</p>`);
      // Evidence rule (demote-core.js): a pattern type that loses money after costs in the test period is demoted.
      if (window.DLDemote && DLDemote.patternDemoted && DLDemote.patternDemoted(NAMES[L.type], L.bias === "bull" ? "bull" : "bear", !!L.breakout)) lines.push(`<p class="dn"><b>Demoted.</b> This pattern type lost money on average after costs in the test period, so it is not used as a reason to act.</p>`);
    }
    lines.push(`<p class="d">This is a record of past results on this stock, not a forecast. Results before costs. A pattern that worked before can fail again.</p>`);
    return `<div class="card"><h3>Pattern</h3>${lines.join("")}</div>`;
  }

  // Chart pattern scan (merged from detect.js): triangles, flags, triple tops and bottoms, candle shapes,
  // plus the double and head-and-shoulders patterns above. DLPatterns is passed in so names stay private.
  const DET = (function (DLPatterns) {
// Chart and candle pattern detection. Bars: {time,open,high,low,close}. Rule based; levels are pattern geometry, not forecasts.

const max=a=>Math.max(...a),min=a=>Math.min(...a);
const at=(l,i)=>l[0].p+(l[1].p-l[0].p)*(i-l[0].i)/((l[1].i-l[0].i)||1);
function find(b,piv,n,atr){
 const out=[],c=b[n-1].close,i=n-1,Q=piv.filter(p=>p.conf<n);
 const add=(name,dir,shape,up,dn,h,stop)=>{
  if(dir===0){const brk=c>up?1:c<dn?-1:0;out.push({name,dir:brk,shape,confirmed:!!brk,trigger:brk<0?dn:up,target:brk<0?dn-h:up+h,stop:brk<0?up:dn,alt:brk?null:{trigger:dn,target:dn-h}});return}
  const t=dir>0?up:dn,target=t+dir*h;if((c-stop)*dir>0&&(target-c)*dir>0)out.push({name,dir,shape,trigger:t,target,stop,confirmed:(c-t)*dir>0})};
 const H=Q.filter(p=>p.t==="H").slice(-3),L=Q.filter(p=>p.t==="L").slice(-3);
 for(const p of DLPatterns.patternsNow(Q,c)){if(p.endI<n-40)continue;const d=p.bias==="bull"?1:-1;add(DLPatterns.NAMES[p.type],d,[p.pivots],p.neck,p.neck,Math.abs(p.target-p.neck),p.stop)}
 for(const [X,Y,d,name] of [[H,L,-1,"Triple top"],[L,H,1,"Triple bottom"]])if(X.length===3&&Y.length>1&&max(X.map(x=>x.p))/min(X.map(x=>x.p))<1.03){
  const neck=d<0?min(Y.slice(-2).map(y=>y.p)):max(Y.slice(-2).map(y=>y.p)),ext=d<0?max(X.map(x=>x.p)):min(X.map(x=>x.p));add(name,d,[X],neck,neck,Math.abs(ext-neck),ext)}
 if(H.length>1&&L.length>1&&i-min([H.at(-1).i,L.at(-1).i])<60){
  const u=[H[0],H.at(-1)],l=[L[0],L.at(-1)],s=Math.min(u[0].i,l[0].i),move=x=>(x[1].p-x[0].p)/c,a=move(u),z=move(l),w0=at(u,s)-at(l,s),w=at(u,i)-at(l,i);
  if(w0>0&&w>0){const F=.025,fu=Math.abs(a)<F,fl=Math.abs(z)<F,conv=w<w0*.75;
   const k=fu&&fl?["Rectangle",0]:fu&&z>F?["Ascending triangle",1]:fl&&a<-F?["Descending triangle",-1]:a<-F&&z>F?["Symmetrical triangle",0]:a>F&&z>F?(conv?["Rising wedge",-1]:["Rising channel",1]):a<-F&&z<-F?(conv?["Falling wedge",1]:["Falling channel",-1]):null;
   if(k){const up=at(u,i),dn=at(l,i);add(k[0],k[1],[[u[0],{i,p:up}],[l[0],{i,p:dn}]],up,dn,w0,k[1]>0?dn:up)}}}
 for(let len=6;len<=15;len+=3){const s=n-len,p0=s-10;if(p0<0)break;const pole=b[s].close-b[p0].close,f=b.slice(s,n-1),hi=max(f.map(x=>x.high)),lo=min(f.map(x=>x.low));
  if(Math.abs(pole)>5*atr&&hi-lo<Math.abs(pole)*.5){const d=Math.sign(pole);add(d>0?"Bull flag":"Bear flag",d,[[{i:p0,p:b[p0].close},{i:s,p:b[s].close}],[{i:s,p:hi},{i,p:hi}],[{i:s,p:lo},{i,p:lo}]],hi,lo,Math.abs(pole),d>0?lo:hi);break}}
 if(n>60){const s=Math.max(0,n-150),z=b.slice(s,n),third=z.length/3|0;let li=0;for(let k=1;k<third;k++)if(z[k].high>z[li].high)li=k;
  let bi=li;for(let k=li;k<z.length-10;k++)if(z[k].low<z[bi].low)bi=k;let ri=bi;for(let k=bi;k<z.length-3;k++)if(z[k].high>z[ri].high)ri=k;
  const rim=z[li].high,depth=rim-z[bi].low,hl=min(z.slice(ri).map(x=>x.low));
  if(depth/rim>.12&&depth/rim<.4&&bi-li>10&&ri-bi>10&&Math.abs(z[ri].high/rim-1)<.05&&z[ri].high-hl<depth*.5)add("Cup and handle",1,[[{i:s+li,p:rim},{i:s+((li+bi)/2|0),p:rim-depth*.75},{i:s+bi,p:z[bi].low},{i:s+((bi+ri)/2|0),p:rim-depth*.75},{i:s+ri,p:z[ri].high}]],rim,rim,depth,hl)}
 return out;
}
function candles(b){
 const [a,p,x]=b.slice(-3),body=k=>Math.abs(k.close-k.open),rg=k=>k.high-k.low||1e-9,up=k=>k.close>k.open,r=[];if(!a||!x)return r;
 const top=x.high-Math.max(x.open,x.close),bot=Math.min(x.open,x.close)-x.low;
 if(body(x)<rg(x)*.1)r.push("Doji (indecision)");
 else if(bot>body(x)*2&&top<body(x))r.push("Hammer shape");else if(top>body(x)*2&&bot<body(x))r.push("Shooting star shape");
 else if(body(x)>rg(x)*.9)r.push(up(x)?"Bullish marubozu":"Bearish marubozu");
 if(up(x)!==up(p)&&body(x)>body(p)&&Math.max(x.open,x.close)>=Math.max(p.open,p.close)&&Math.min(x.open,x.close)<=Math.min(p.open,p.close))r.push(up(x)?"Bullish engulfing":"Bearish engulfing");
 if(body(p)<body(a)*.4&&up(a)!==up(x)&&(up(x)?x.close>(a.open+a.close)/2:x.close<(a.open+a.close)/2))r.push(up(x)?"Morning star":"Evening star");
 const bull=k=>k.close>k.open,three=[a,p,x];
 if(three.every(bull)&&p.close>a.close&&x.close>p.close&&three.every(k=>body(k)>rg(k)*.5))r.push("Three white soldiers");
 if(three.every(k=>k.close<k.open)&&p.close<a.close&&x.close<p.close&&three.every(k=>body(k)>rg(k)*.5))r.push("Three black crows");
 if(bull(x)!==bull(p)&&body(p)>rg(p)*.5&&body(x)<body(p)*.6&&Math.max(x.open,x.close)<Math.max(p.open,p.close)&&Math.min(x.open,x.close)>Math.min(p.open,p.close))r.push(bull(x)?"Bullish harami":"Bearish harami");
 if(x.high<p.high&&x.low>p.low)r.push("Inside bar");
 const mid=(p.open+p.close)/2;
 if(!bull(p)&&bull(x)&&x.open<p.close&&x.close>mid&&x.close<p.open)r.push("Piercing line");
 if(bull(p)&&!bull(x)&&x.open>p.close&&x.close<mid&&x.close>p.open)r.push("Dark cloud cover");
 return r;
}
function analyse(b){
 const n=b.length;if(n<40)return null;
 const tr=b.slice(-60).map(k=>k.high-k.low),atr=tr.reduce((s,v)=>s+v,0)/tr.length;
 const piv=DLPatterns.zigzag(b.map(k=>k.high),b.map(k=>k.low),Math.max(.004,2*atr/b[n-1].close));
 const list=find(b,piv,n,atr),H=piv.filter(p=>p.t==="H").slice(-2),L=piv.filter(p=>p.t==="L").slice(-2);
 const trend=H.length<2||L.length<2?"Not enough swings":H[1].p>H[0].p&&L[1].p>L[0].p?"Uptrend: higher highs and higher lows":H[1].p<H[0].p&&L[1].p<L[0].p?"Downtrend: lower highs and lower lows":"Sideways or changing";
 // past record of each current pattern on this chart: target before stop within 40 bars
 for(const m of list){let hit=0,tot=0,skip=0;if(m.dir)for(let e=60;e<n-1;e+=2){if(e<skip)continue;const q=find(b,piv,e,atr).find(x=>x.name===m.name&&x.dir===m.dir&&x.confirmed);if(!q)continue;
   for(let k=e;k<Math.min(n,e+40);k++){const bad=m.dir>0?b[k].low<=q.stop:b[k].high>=q.stop,good=m.dir>0?b[k].high>=q.target:b[k].low<=q.target;if(bad||good||k===e+39){tot++;if(good&&!bad)hit++;break}}skip=e+20}
  m.hist={hit,tot}}
 list.sort((x,y)=>y.confirmed-x.confirmed);
 return{trend,list:list.filter((x,i)=>list.findIndex(y=>y.name===x.name)===i),candles:candles(b)};
}
return {analyse};
  })({ zigzag, patternsNow, NAMES });

  const scan = DET.analyse;

  const api = { zigzag, findAt, patternsNow, backtest, analyse, html, NAMES, scan };
  // Old name kept so existing pages keep working: DLDetect.analyse is the same scan.
  if (typeof window !== "undefined") window.DLDetect = { analyse: scan };
  if (typeof window !== "undefined") window.DLPatterns = api;
  if (typeof module !== "undefined") module.exports = api;
})();
