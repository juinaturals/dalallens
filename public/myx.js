// My Analysis, rebuilt: health score, action queue, money planner and a weight-against-target map.
(()=>{
const S={cash:0,view:"all",q:"",open:new Set(),mode:"bal"};
const MODES={con:["Cautious",0.7,20],bal:["Balanced",1,25],agg:["Aggressive",1.3,30]};
const SC=()=>MODES[S.mode][2];
// Per-stock ceiling: only holdings above the ceiling are trimmed, back to one point below it. Long-held winners under it stay.
// One trim rule for the whole app: a holding is trimmed only when it is above the ceiling, and trimmed back to one point below it.
const trimCeil=()=>+ls("dl_ceil")||+ls("dl_cap")||10, trimTarget=()=>trimCeil()-1;
window.trimCeil=trimCeil;
try{const m=localStorage.getItem("dl_mx_mode");if(MODES[m])S.mode=m}catch(e){}
try{S.cash=+localStorage.getItem("dl_mx_cash")||0}catch(e){}
const css=document.createElement("style");css.textContent=`
.mx{display:grid;gap:12px}.mx .card{margin:0;border-radius:14px}
.mx-hero{display:flex;flex-wrap:wrap;gap:20px;align-items:center;background:linear-gradient(135deg,#0d2b2a,#123f4a);color:#f2f7f7;border-radius:18px;padding:20px}
.mx-ring{width:128px;height:128px;border-radius:50%;display:grid;place-items:center;flex:none}
.mx-ring div{width:100px;height:100px;border-radius:50%;background:#10343a;display:grid;place-items:center;align-content:center}
.mx-ring b{font-size:34px;line-height:1}.mx-kpi{display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:12px;flex:1;min-width:220px}
.mx-kpi span{display:block;font-size:12px;opacity:.75}.mx-kpi b{font-size:19px}
.mx-part{display:grid;grid-template-columns:120px 1fr 34px;gap:8px;align-items:center;font-size:13px;margin:6px 0}
.mx-bar{position:relative;height:8px;border-radius:8px;background:var(--bd)}.mx-bar i{position:absolute;left:0;top:0;bottom:0;border-radius:8px;background:var(--ac)}
.mx-bar u{position:absolute;top:-3px;width:2px;height:14px;background:var(--tx)}
.mx-row{border-left:5px solid var(--bd);padding:10px 12px;background:var(--card);border-radius:10px;border-top:1px solid var(--bd);border-right:1px solid var(--bd);border-bottom:1px solid var(--bd)}
.mx-row summary{cursor:pointer;display:grid;grid-template-columns:1fr auto;gap:6px 10px}.mx-row summary .mx-bar{grid-column:1/-1}
.mx-EXIT,.mx-REDUCE{border-left-color:var(--dn)}.mx-REVIEW{border-left-color:var(--wn)}.mx-TOP{border-left-color:var(--up)}
.mx-act{font-weight:700}.mx input[type=number]{width:140px}`;
document.head.appendChild(css);
const inr=v=>"₹"+f(Math.round(v)),ORDER={EXIT:0,REDUCE:1,REVIEW:2,"TOP UP":3,HOLD:4};
window.mxSet=(k,v)=>{S[k]=v;if(k==="cash"||k==="mode")try{localStorage.setItem("dl_mx_"+k,v)}catch(e){}render()};
window.mxOpen=(k,el)=>{const o=el.open;if(o===S.open.has(k))return;o?S.open.add(k):S.open.delete(k);const e=el.querySelector(".mx-chart");if(e)e.innerHTML=o?charts(k):""};
window.mxTf=v=>{S.tf=v;render()};
// Monthly history for seasonal patterns.
const HIS={};
function season(k){
 if(!(k in HIS)){HIS[k]=null;fetch("/api/history/"+encodeURIComponent(k)).then(r=>r.ok?r.json():Promise.reject()).then(h=>HIS[k]=h.monthly||[]).catch(()=>HIS[k]=[]).finally(()=>render())}
 if(!HIS[k])return'<p class="k">Loading seasonal history…</p>';
 const m=new Map();for(const[t,c]of HIS[k])if(c>0){const d=new Date((t+19800)*1000);m.set(d.getUTCFullYear()*12+d.getUTCMonth(),c)}
 const now=new Date(),cur=now.getFullYear()*12+now.getMonth(),R=Array.from({length:12},()=>[]);
 for(const[i,c]of m)if(i<cur&&m.has(i-1))R[i%12].push((c/m.get(i-1)-1)*100);
 if(R.filter(a=>a.length>=5).length<6)return'<p class="k">Not enough years of history for seasonal patterns.</p>';
 const av=R.map(a=>a.length>=5?a.reduce((t,v)=>t+v,0)/a.length:null),mx=Math.max(1,...av.map(v=>Math.abs(v||0))),N="JFMAMJJASOND",next=[0,1,2].map(j=>(now.getMonth()+j)%12);
 return`<h4>Seasonal pattern by month</h4><svg viewBox="0 0 360 110" width="100%">${av.map((v,i)=>{const h=v==null?0:Math.abs(v)/mx*40;return`<rect x="${i*30+5}" y="${v>=0?50-h:50}" width="20" height="${h}" rx="3" fill="var(${v>=0?"--up":"--dn"})" opacity="${next.includes(i)?1:0.45}"/><text x="${i*30+15}" y="106" font-size="10" text-anchor="middle" fill="var(--mu)">${N[i]}</text>`}).join("")}</svg>
 <p class="k">${next.map(i=>av[i]==null?"":`${["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][i]}: average ${f(av[i],1)}%, up in ${Math.round(R[i].filter(v=>v>0).length/R[i].length*100)}% of ${R[i].length} years`).filter(Boolean).join("<br>")}<br>Source: Yahoo monthly history. Past months are a weak guide on their own.</p>`;
}
// Candles with averages, support and resistance, then the patterns found on that timeframe.

// Shared chart engine for the My Analysis side panel (replaces the SVG once the chart library loads; the SVG stays as fallback).
function mxLW(k,tf){
 const el=document.querySelector('.mx-lw[data-k="'+k+'"]');
 if(!el||!window.DLChart)return;
 const a=deep(k),z=a?.tf?.D?.series;
 if(!z?.c?.length||!z.t?.length)return;
 const daily=z.t.map((t,i)=>({t,o:z.o[i],h:z.h[i],l:z.l[i],c:z.c[i],v:(z.v||[])[i]||0}));
 const bars=(tf&&tf!=="D")?DLChart.aggregate(daily,tf):daily;
 DLChart.mount(el,bars,{symbol:k,tf:tf||"D",tfChips:false,height:300,overlays:{sma50:true,sma200:true,vol:false}}).catch(()=>{});
}
function charts(k){
 const a=deep(k);if(!a)return'<p class="k">Loading chart…</p>';if(a.err)return'<p class="k">No chart data.</p>';
 S.tf=S.tf||"D";const t=a.tf[S.tf],z=t.series;
 const tabs=`<div class="row">${[["D","Daily"],["W","Weekly"],["M","Monthly"]].map(([v,n])=>`<button class="chip ${S.tf===v?"on":""}" onclick="mxTf('${v}')">${n}</button>`).join("")}</div>`;
 if(!z?.c?.length)return tabs+'<p class="k">Not enough history for this timeframe.</p>'+season(k);
 const Q=quote(k),day=v=>new Date(v*1000+19800000).toISOString().slice(0,10),today=new Date(Date.now()+19800000).toISOString().slice(0,10);
 let{o,h,l,c}=z;
 // Only today's daily candle is updated; a candle is never invented.
 if(S.tf==="D"&&Q.p>0&&z.t?.length&&day(z.t.at(-1))===today){c=[...c.slice(0,-1),Q.p];h=[...h.slice(0,-1),Math.max(h.at(-1),Q.p)];l=[...l.slice(0,-1),Math.min(l.at(-1),Q.p)]}
 const n=c.length,lo=Math.min(...l,Q.p||Infinity),hi=Math.max(...h,Q.p||0),X=i=>4+i*(632/n),Y=v=>200-(v-lo)/(hi-lo||1)*192,w=632/n;
 const candles=c.map((cl,i)=>{const col=cl>=o[i]?"var(--up)":"var(--dn)";return`<path d="M${X(i)+w/2} ${Y(h[i])}V${Y(l[i])}" stroke="${col}"/><rect x="${X(i)+w*0.15}" y="${Y(Math.max(cl,o[i]))}" width="${w*0.7}" height="${Math.max(1,Math.abs(Y(cl)-Y(o[i])))}" fill="${col}"/>`}).join("");
 const ma=(z.ma||[]).map((m,j)=>`<polyline fill="none" stroke="${["#4a90e2","#e0a847","#8e5bd0"][j%3]}" stroke-width="1.5" points="${m.map((v,i)=>v>0&&v>=lo&&v<=hi?`${X(i)+w/2},${Y(v)}`:"").join(" ")}"/>`).join("");
 const levels=[...t.lev.sup.slice(0,2).map(l=>[l.p,"--up"]),...t.lev.res.slice(0,2).map(l=>[l.p,"--dn"])].filter(([p])=>p>=lo&&p<=hi).map(([p,c])=>`<path d="M4 ${Y(p)}H636" stroke="var(${c})" stroke-dasharray="5 4"/><text x="634" y="${Y(p)-3}" font-size="11" text-anchor="end" fill="var(${c})">${f(p,1)}</text>`).join("");
 const found=[...t.chart,...t.div,...t.candles].slice(0,8).map(p=>`<p class="d"><b class="${/bull|up/i.test(p.dir)||p.dir>0?"up":"dn"}">${esc(p.name)}</b>${p.status?" · "+esc(p.status):""}${p.level?" · level ₹"+f(p.level,1):""}${p.target?" · target ₹"+f(p.target,1):""}<br><span class="k">${esc(p.note||"")}</span></p>`).join("");
 const now=Q.p>0?`<path d="M4 ${Y(Q.p)}H636" stroke="var(--tx)" stroke-width="1"/><text x="6" y="${Y(Q.p)-3}" font-size="11" fill="var(--tx)">now ${f(Q.p,1)}</text>`:"";
 setTimeout(()=>mxLW(k,S.tf),0);
 return`${tabs}<p class="k">Now ₹${f(Q.p,1)} from ${Q.src}. Candles, averages, levels, indicators and patterns: Yahoo history.</p><div class="mx-lw" data-k="${esc(k)}"><svg viewBox="0 0 640 206" width="100%">${candles}${ma}${levels}${now}</svg></div><p class="k">Green dashed: support. Red dashed: resistance. Lines: moving averages.</p><p class="d">RSI ${f(t.rsi)} · MACD ${t.macd.state} · trend strength (ADX) ${f(t.adx)}</p><h4>Patterns found</h4>${found||'<p class="k">No clear pattern now.</p>'}${season(k)}`;
}
// Weight by stock and by sector, today against after the suggested buys and sales.
function compare(B,A){
 const rows=(now,next)=>[...new Set([...Object.keys(next),...Object.keys(now)])].sort((a,b)=>(next[b]||0)-(next[a]||0)||(now[b]||0)-(now[a]||0)).map(k=>`<tr><td>${esc(k)}</td><td>${f(now[k]||0,1)}%</td><td><b>${f(next[k]||0,1)}%</b></td><td><span class="mx-bar" style="display:block;width:90px"><i style="width:${Math.min(100,next[k]||0)}%"></i><u style="left:${Math.min(100,now[k]||0)}%"></u></span></td></tr>`).join("");
 const by=L=>Object.fromEntries(L.map(x=>[x.h.s,x.w])),head=t=>`<tr><th>${t}</th><th>Now</th><th>After</th><th></th></tr>`;
 return`<div class="card tw"><h3>Allocation now and after the plan</h3><table>${head("Sector")}${rows(B.sec,A.sec)}</table><table>${head("Stock")}${rows(by(B.L),by(A.L))}</table><p class="k">The line on each bar is today’s weight. Enter new money above to include new stocks.</p></div>`;
}
// NSE price first while the market is open; the earlier Yahoo / official close / Console logic is the fallback.
let NSE={at:"",t:0,q:{}},nseTried=0;
const fresh=()=>isOpen()&&Date.now()-NSE.t<15*60e3;
const nsePx=s=>fresh()&&NSE.q[s]>0?NSE.q[s]:0;
const basePx=window.dlPx;
window.dlPx=s=>(ls("dl_pxsrc")==="broker"?0:nsePx(s))||(basePx?basePx(s):get(s)?.price||0);
async function nseLoad(){
 if(Date.now()-nseTried<60e3||!H.length)return;nseTried=Date.now();
 const syms=[...new Set([...H.map(h=>h.s),...D.stocks.map(s=>s.symbol)])].slice(0,100);
 try{const r=await fetch("/api/nse/ltp?symbols="+encodeURIComponent(syms.join(",")));if(!r.ok)return;const j=await r.json();
  const moved=JSON.stringify(NSE.q)!==JSON.stringify(j.quotes||{});
  NSE={at:j.at||"",t:Date.parse(String(j.at||"").replace(/ IST$/,""))||0,q:j.quotes||{}};
  const a=document.activeElement;if((tab==="Portfolio"||tab==="My Analysis")&&(!a||!/INPUT|TEXTAREA|SELECT/.test(a.tagName))&&moved)render()}catch(e){}
}
// Which price is used for a stock, and where it came from.
function quote(s){
 if(ls("dl_pxsrc")!=="broker"&&nsePx(s))return{p:NSE.q[s],src:"NSE live, 1 to 3 minutes delayed, "+DLStatus.ageText(NSE.t)};
 const src=window.dlSrc?dlSrc(s):"Yahoo, saved data";
 if(!isOpen()&&!/NSE|Console/.test(src)&&NSE.q[s]>0&&Date.now()-NSE.t<4*864e5)return{p:NSE.q[s],src:"NSE last traded price"};
 return{p:(H.some(h=>h.s===s)?dlPx(s):0)||get(s)?.price||0,src};
}
// Holdings that cannot be priced or analysed are named with the reason, so they never disappear silently.
// Holdings still loading are covered by the "still analysing" line instead.
function missingBanner(B){
  const hard=(B.missingWhy||[]).filter(x=>!x.pending);
  if(!hard.length)return"";
  return `<div class="card" role="alert" style="border-left:4px solid #c5221f"><h3>${hard.length} holding${hard.length>1?"s":""} not in the totals</h3><p class="d">Left out of the value, health score and plan until their data is available.</p><ul>${hard.map(x=>`<li><b>${esc(x.sym)}</b>${x.name?` (${esc(x.name)})`:""}: ${esc(x.why)}</li>`).join("")}</ul></div>`;
}
window.mxMissingBanner=missingBanner;
function priceNote(B){
 const n=B.L.filter(x=>nsePx(x.h.s)).length;
 const bd=window.mx2Badge?window.mx2Badge(n?NSE.t:0,"Prices"):"";
 return n&&ls("dl_pxsrc")!=="broker"?`Prices: NSE for ${n} of ${B.L.length} holdings (as of ${esc(String(NSE.at))}, 1 to 3 minutes delayed); others from the fallback source. ${bd}`:`Prices: ${ls("dl_pxsrc")==="broker"?"your pasted Console prices where newer":isOpen()?"Yahoo (delayed); a current NSE price is not available":"latest close (NSE official where available)"}.`;
}
const refresh=()=>{if(window.dlHq)dlHq();nseLoad()};
setInterval(()=>{if(!document.hidden&&isOpen()&&(tab==="My Analysis"||tab==="Portfolio"))refresh()},60e3);
const r0=render;render=function(){r0();if(tab==="Portfolio")nseLoad()};
function build(){
 const lots={};for(const x of H){const o=lots[x.s]||={s:x.s,q:0,c:0};o.q+=x.q;o.c+=x.q*x.a}
 const all=Object.values(lots).map(h=>({h,s:get(h.s)||need(h.s),a:deep(h.s)}));
  // Price: live quote, then saved price, then analysed price. A holding must not vanish because one field is empty.
  for(const x of all){if(x.s&&!x.s.err){const p=(window.dlPx&&dlPx(x.h.s))||x.s.price||(x.a&&x.a.price);if(p>0)x.s={...x.s,price:p}}}
 const L=all.filter(x=>x.s&&!x.s.err&&x.s.price>0&&x.a&&!x.a.err);
 let pending=all.filter(x=>x.a===null||x.s===null).length;const missing=all.filter(x=>!L.includes(x)).map(x=>x.h.s);
 const missingWhy=all.filter(x=>!L.includes(x)).map(x=>({sym:x.h.s,name:(x.s&&x.s.name)||"",...window.DLStatus.holdReason(x.s,x.a,x.s&&x.s.price)}));
 for(const x of L){const q=quote(x.h.s);x.src=q.p>0?q.src:"Yahoo, saved data, last built "+DLStatus.ageText(window.D&&D.updated);x.s={...x.s,price:q.p||x.s.price}}
 const total=L.reduce((t,x)=>t+(x.val=x.h.q*x.s.price),0),sec={};
 for(const x of L){x.w=x.val/total*100;[x.tier,x.max]=tier(x.s,x.a);x.max=Math.min(CAP,Math.round(x.max*MODES[S.mode][1]*10)/10);x.raw=x.max?x.s.scores.total/Math.max(15,x.a.ctx.volAnn):0;sec[x.s.sector]=(sec[x.s.sector]||0)+x.w}
 const sum=L.reduce((t,x)=>t+x.raw,0)||1;
 for(const x of L){
  const p=x.s.price,wk=x.a.ctx.dirs.W,bear=x.a.rev.bear.grade,set=(a,q,why)=>{x.act=a;x.q=q;x.why=why};
  x.tg=Math.min(x.max,x.raw/sum*100);set("HOLD",0,"Within range. Review after the next result.");
  if(!x.max){
    // A results warning blocks buying, but it does not excuse an oversized position.
    if(wk<0)set("EXIT",x.h.q,"Results warning and weekly downtrend.");
    else if(x.w>trimCeil()&&L.length>1)set("REDUCE",Math.min(x.h.q,Math.ceil((x.w-trimTarget())/100*total/p)),`Above the ${trimCeil()}% per-stock ceiling, and a results warning is open. Trim back toward ${trimTarget()}%, then read the latest result before adding.`);
    else set("REVIEW",0,"Results warning, but the weekly trend has not broken. Read the latest result before deciding.");
  }
  else if(x.w>trimCeil()&&L.length>1)set("REDUCE",Math.min(x.h.q,Math.ceil((x.w-trimTarget())/100*total/p)),`Above the ${trimCeil()}% per-stock ceiling. Trim back toward ${trimTarget()}%.`);
  else if(wk<0&&(bear==="A"||bear==="B")&&!(window.DLDemote&&DLDemote.reversalDemoted&&DLDemote.reversalDemoted("bear",bear)))set("WATCH",0,`Weekly trend down and a topping setup. You are under the ${trimCeil()}% ceiling, so no sale is needed. Set a stop near the recent low.`);
  else if(wk<0)x.why="Weekly trend is down. Do not add yet.";
  else if(x.w<x.tg*0.8&&good(x.s)&&(x.s.sector==="Other"||sec[x.s.sector]<SC())){const q=Math.floor((x.tg-x.w)/100*total/p);if(q)set("TOP UP",q,"Below target weight with a healthy trend. Buy in 3 parts.")}
  if(x.act==="HOLD"&&/^Within range/.test(x.why))x.why=x.w>=x.tg*0.8?`Near its target of ${x.tg.toFixed(1)}% (now ${x.w.toFixed(1)}%).`:!good(x.s)?"Below target, but the company or trend checks do not pass. No top up.":x.s.sector!=="Other"&&sec[x.s.sector]>=SC()?"Below target, but its sector is at the limit. No top up.":"Below target by less than one share.";
  if(/^(GOLDBEES|GOLDCASE|GOLDETF|GOLDIETF|GOLDSHARE|AXISGOLD|HDFCGOLD|KOTAKGOLD|SBIGETS|AONEGOLD|LICMFGOLD|SETFGOLD|BSLGOLDETF|IVZINGOLD|GOLD1|QGOLDHALF|SILVERBEES|SILVERCASE|SILVERIETF|SILVERETF|AONESILVER|SILVER1)$|^SGB/.test(x.h.s)){x.act="HOLD";x.q=0;x.why="Long-term gold: held by policy, not traded on the stock rules. Add on dips per the Gold plan.";}
  // Proof check (proof.js): a buy must be supported by the stock's own price history. Sells are never blocked.
  if(x.act==="TOP UP"&&window.DLProof&&!window.DLGateEnforced){const g=window.DLProof.gate(x.h.s);x.why+=" History check (information only): "+({pass:"passed",caution:"mixed",block:"weak",wait:"not checked yet",nodata:"no data"}[g.state]||g.state)+"."}
  else if(x.act==="TOP UP"&&window.DLProof){const g=window.DLProof.gate(x.h.s);if(g.state==="wait"||g.state==="block"){if(g.state==="wait")pending++;x.act="HOLD";x.q=0;x.why=g.why}else if(g.state==="caution"){x.q=Math.max(1,Math.floor(x.q/3));x.why="Below target weight with a healthy trend. "+g.why}else x.why+=" "+g.why}
  x.stop=x.a.ctx.stopWide;x.risk=x.stop>0&&x.stop<p?(p-x.stop)*x.h.q:0;
 }
 return{L,total,sec,pending,missing,missingWhy,cost:L.reduce((t,x)=>t+x.h.c,0),lots};
}
// Spend new money plus sale proceeds: top-ups first, then new stocks, at most 4% of the portfolio in each.
function planner(B){
 const sales=B.L.filter(x=>x.act==="EXIT"||x.act==="REDUCE").reduce((t,x)=>t+x.q*x.s.price,0);
 let left=S.cash+sales;const out=[],sec={...B.sec},base=B.total+S.cash;
 const buy=(sym,price,amt,tag,sector)=>{if(window.dlGuard&&dlGuard(sym,price))return;if(sector!=="Other")amt=Math.min(amt,Math.max(0,SC()-(sec[sector]||0))/100*base);const q=Math.floor(Math.min(amt,left)/price);if(q<1)return;left-=q*price;sec[sector]=(sec[sector]||0)+q*price/base*100;out.push({sym,q,amt:q*price,tag})};
 B.L.filter(x=>x.act==="TOP UP").sort((a,b)=>b.s.scores.total-a.s.scores.total).forEach(x=>buy(x.h.s,x.s.price,x.q*x.s.price,"top up",x.s.sector));
 const ideas=D.stocks.map(s=>{const q=quote(s.symbol);return q.p>0?{...s,price:q.p,src:q.src}:s}).filter(s=>!B.lots[s.symbol]&&s.price>0&&s.above200&&!s.partial&&s.scores.total>=60&&!s.signals.includes("red_flag")&&good(s)&&(!window.DLProof||/pass|caution|nodata/.test(window.DLProof.gate(s.symbol).state))).sort((a,b)=>(window.dlSteady?dlSteady(b.symbol)-dlSteady(a.symbol):0)||b.scores.total-a.scores.total).filter((s,i,r)=>r.findIndex(y=>y.sector===s.sector)===i).slice(0,6);
 ideas.forEach(s=>buy(s.symbol,s.price,base*Math.min(4*MODES[S.mode][1],CAP)/100,"new",s.sector));
 return{sales,out,left,ideas};
}
function health(B){
 const{L,sec}=B,sumW=c=>L.filter(c).reduce((t,x)=>t+x.w,0),eff=1e4/L.reduce((t,x)=>t+x.w*x.w,0);
 const top=Math.max(0,...Object.entries(sec).filter(e=>e[0]!=="Other").map(e=>e[1]));
 const parts=[["Diversification",Math.min(100,eff/15*100)],["Sector balance",Math.max(0,100-Math.max(0,top-SC())*3)],["Company scores",L.reduce((t,x)=>t+x.w*x.s.scores.total,0)/100],["Weekly trend",sumW(x=>x.a.ctx.dirs.W>=0)],["Within limits",sumW(x=>x.w<=trimCeil())]];
 return{parts,eff,score:Math.round(parts.reduce((t,p)=>t+p[1],0)/parts.length)};
}
// Risk of the current mix, from the daily closes of each holding (today's weights held constant).
function riskStats(L){
 const G=L.map(x=>({x,c:(x.a.tf?.D?.series?.c||[]).filter(v=>v>0)})).filter(g=>g.c.length>60);
 if(!G.length)return null;
 const n=Math.min(...G.map(g=>g.c.length)),W=G.reduce((t,g)=>t+g.x.w,0);
 G.forEach(g=>{const c=g.c.slice(-n);g.r=c.slice(1).map((v,i)=>v/c[i]-1);g.w=g.x.w/W});
 const P=G[0].r.map((_,i)=>G.reduce((t,g)=>t+g.w*g.r[i],0)),mean=a=>a.reduce((t,v)=>t+v,0)/a.length,cov=(a,b)=>{const ma=mean(a),mb=mean(b);return a.reduce((t,v,i)=>t+(v-ma)*(b[i]-mb),0)/(a.length-1)},vp=cov(P,P);
 let val=1,peak=1,dd=0;for(const r of P){val*=1+r;peak=Math.max(peak,val);dd=Math.min(dd,val/peak-1)}
 const share=G.map(g=>({s:g.x.h.s,w:g.w*100,rc:vp?g.w*cov(g.r,P)/vp*100:0})).sort((a,b)=>b.rc-a.rc),pairs=[];
 G.forEach((a,i)=>G.slice(i+1).forEach(b=>{const d=Math.sqrt(cov(a.r,a.r)*cov(b.r,b.r)),k=d?cov(a.r,b.r)/d:0;if(k>=0.6)pairs.push([a.x.h.s,b.x.h.s,k])}));
 return{vol:Math.sqrt(vp*252)*100,dd:dd*100,days:n-1,cover:W,share,pairs:pairs.sort((a,b)=>b[2]-a[2]).slice(0,5)};
}
// The portfolio as it would look after following the plan.
function after(B,P){
 const M={};for(const x of B.L){const q=x.h.q-(x.act==="EXIT"||x.act==="REDUCE"?x.q:0);if(q>0)M[x.h.s]={...x,val:q*x.s.price}}
 for(const o of P.out){const m=M[o.sym];if(m)m.val+=o.amt;else{const s=D.stocks.find(y=>y.symbol===o.sym);if(s)M[o.sym]={h:{s:o.sym},s,val:o.amt,max:Math.min(4*MODES[S.mode][1],CAP),a:{ctx:{dirs:{W:1}}}}}}
 const L=Object.values(M),total=L.reduce((t,x)=>t+x.val,0),sec={};
 if(!total)return null;
 for(const x of L){x.w=x.val/total*100;sec[x.s.sector]=(sec[x.s.sector]||0)+x.w}
 return{L,sec,...health({L,sec})};
}
// Holding period of a suggested sale, from the earliest saved buy date.
function age(sym){
 const d=H.filter(h=>h.s===sym&&h.d).map(h=>+new Date(h.d)).filter(v=>v>0);
 if(!d.length)return"Add the buy date to check short or long-term tax.";
 const days=(Date.now()-Math.min(...d))/864e5;
 return days>365?"Oldest shares held over a year: long-term for tax.":`Held under a year: short-term for tax. Turns long-term in about ${Math.ceil(366-days)} days.`;
}
// ---------- AI analyst ----------
const AI={ok:false,busy:false,text:"",err:"",q:"",sym:""};
const ASK=["Review my portfolio and rank the three biggest problems","Which holdings should I top up, hold or exit, and why?","What could hurt this portfolio most in the next year?","What new sector or type of stock am I missing?"];
function brief(){
 const B=build(),h=health(B);
 return{asOf:new Date().toISOString().slice(0,10),style:MODES[S.mode][0],healthScore:h.score,healthParts:Object.fromEntries(h.parts.map(p=>[p[0],Math.round(p[1])])),focusStock:AI.sym||null,newMoney:S.cash,
  holdings:B.L.map(x=>({symbol:x.h.s,sector:x.s.sector,weightPct:+x.w.toFixed(1),targetPct:+x.tg.toFixed(1),gainPct:+((x.val/x.h.c-1)*100).toFixed(1),score:x.s.scores.total,ruleCall:x.act,ruleReason:x.why,monthly:x.a.ctx.labels.M,weekly:x.a.ctx.labels.W,daily:x.a.ctx.labels.D})),
  newIdeas:planner(B).ideas.map(s=>({symbol:s.symbol,sector:s.sector,score:s.scores.total}))};
}
const question=()=>(AI.sym?`Focus on ${AI.sym}. `:"")+(AI.q.trim()||ASK[0])+" Use only the data given, say what is missing, and reply in plain text.";
window.mxAI=(k,v)=>{AI[k]=v;if(k==="ok"||k==="sym")render()};
window.mxPreset=i=>{AI.q=ASK[i];render()};
window.mxAsk=async()=>{
 if(!AI.ok||AI.busy)return;AI.busy=true;AI.err=AI.text="";render();
 let pass=(sessionStorage.getItem("dl_ai_pass")||"").trim();
 for(let i=0;i<3;i++)try{
  const r=await fetch("/api/ai/research",{method:"POST",headers:{"content-type":"application/json",...(pass?{"x-passcode":pass}:{})},body:JSON.stringify({summary:brief(),question:question().slice(0,400)})});
  const j=await r.json().catch(()=>({}));
  if(r.status===401){
   sessionStorage.removeItem("dl_ai_pass");
   if(i<2){
    const wrong=j.error==="Wrong passcode";
    pass=(prompt(wrong?"Wrong passcode. Try again.":"Enter the AI passcode set for this site.")||"").trim();
    if(!pass){AI.err="Passcode needed.";break}
    sessionStorage.setItem("dl_ai_pass",pass);
    continue;
   }
   AI.err=j.error==="Wrong passcode"?"Wrong passcode. Check the AI_PASSCODE secret in Cloudflare.":"Passcode required.";
   break;
  }
  if(r.ok&&j.text)AI.text=j.text;else AI.err=j.error||"The server returned error "+r.status+". Check that worker.js was deployed.";
  break;
 }catch(e){AI.err="Could not reach the site server. Check your connection.";break}
 AI.busy=false;render();
};
window.mxCopy=async()=>{const t=question()+"\n\nMy portfolio data (JSON):\n"+JSON.stringify(brief());try{await navigator.clipboard.writeText(t);AI.err="";AI.text="Copied. Paste it into any AI chat app."}catch(e){AI.text=t}render()};
function aiBox(B){
 return`<div class="card"><h3>Ask the AI analyst</h3><div class="row">${ASK.map((q,i)=>`<button class="chip" onclick="mxPreset(${i})">${["Review","Top up or exit","Biggest risks","What’s missing"][i]}</button>`).join("")}<select onchange="mxAI('sym',this.value)"><option value="">Whole portfolio</option>${B.L.map(x=>`<option ${AI.sym===x.h.s?"selected":""}>${esc(x.h.s)}</option>`).join("")}</select></div>
 <textarea rows="3" style="width:100%" placeholder="Ask your own question" oninput="mxAI('q',this.value)">${esc(AI.q)}</textarea>
 <label style="flex-direction:row;gap:8px;align-items:flex-start"><input type="checkbox" style="width:auto" ${AI.ok?"checked":""} onchange="mxAI('ok',this.checked)"> Send my holdings summary (symbols, weights, gains, scores) to the AI service.</label>
 <div class="row"><button class="btn" ${AI.ok&&!AI.busy?"":"disabled"} onclick="mxAsk()">${AI.busy?"Thinking…":"Ask AI"}</button><button class="chip" onclick="mxCopy()">Copy for another AI app</button></div>
 ${AI.err?`<p class="dn">${esc(AI.err)}</p>`:""}${AI.text?`<div style="white-space:pre-wrap;line-height:1.55">${esc(AI.text)}</div>`:""}<p class="k">AI can be wrong. It sees only this summary, not news or filings.</p></div>`;
}
window.mxCsv=()=>{const B=build(),rows=[["stock","action","quantity","price","weight","target","exit_level"],...B.L.map(x=>[x.h.s,x.act,x.q,x.s.price,x.w.toFixed(1),x.tg.toFixed(1),x.stop?.toFixed(1)??""])];const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([rows.map(r=>r.join(",")).join("\n")],{type:"text/csv"}));a.download="my-analysis.csv";a.click()};
window.mxFilter=v=>{S.q=v;const e=$("mxlist");if(e)e.innerHTML=list(build())};
function list(B){
 const scale=Math.max(1,...B.L.map(x=>Math.max(x.w,x.tg)));
 return B.L.filter(x=>(S.view==="all"||(S.view==="act")===(x.act!=="HOLD"))&&x.h.s.toLowerCase().includes(S.q.toLowerCase())).sort((a,b)=>ORDER[a.act]-ORDER[b.act]||b.w-a.w).map(x=>`<details class="mx-row mx-${x.act.split(" ")[0]}" ${S.open.has(x.h.s)?"open":""} ontoggle="mxOpen('${esc(x.h.s)}',this)"><summary><span><b>${esc(x.h.s)}</b> ${pc((x.val/x.h.c-1)*100)}</span><span class="mx-act">${x.act}${x.q?" "+x.q:""}</span><span class="mx-bar"><i style="width:${x.w/scale*100}%"></i><u style="left:${x.tg/scale*100}%"></u></span><span class="k">${f(x.w,1)}% now, target ${f(x.tg,1)}%</span><span class="k">${x.tier}</span></summary>
 <p>${x.why}</p>${x.act==="EXIT"||x.act==="REDUCE"?`<p class="k">${age(x.h.s)}</p>`:""}<p class="k">Price ₹${f(x.s.price,1)} (${x.src}) ${window.mx2Badge?window.mx2Badge(/NSE/.test(x.src)?NSE.t:0,"Price"):""} · average ₹${f(x.h.c/x.h.q,1)} · score ${x.s.scores.total} (from Yahoo data)<br>Trend from Yahoo history:<br>Monthly: ${x.a.ctx.labels.M}<br>Weekly: ${x.a.ctx.labels.W}<br>Daily: ${x.a.ctx.labels.D}<br>${x.stop>0?`Exit level ₹${f(x.stop,1)} (${f((1-x.stop/x.s.price)*100,1)}% below)`:""}</p><button class="chip" data-s="${esc(x.h.s)}" onclick="openStock(this.dataset.s)">Open full research</button><div class="mx-chart">${S.open.has(x.h.s)?charts(x.h.s):""}</div></details>`).join("")||'<p class="d">Nothing matches this filter.</p>';
}
myTab=function(){
 if(!H.length)return'<div class="card">Import your holdings in the Portfolio tab first.</div>';
 refresh();
 const B=build();
 if(!B.L.length)return`<div class="card">${B.pending?"Analysing your portfolio…":"No data for your holdings right now. Try again shortly."}</div>`;
 const h=health(B),P=planner(B),col=h.score>=70?"#47c47a":h.score>=50?"#e0a847":"#ef6b5b",pl=(B.total/B.cost-1)*100,risk=B.L.reduce((t,x)=>t+x.risk,0),n=B.L.filter(x=>x.act!=="HOLD").length;
 const R=riskStats(B.L),A=after(B,P);
 const kpi=(k,v)=>`<div><span>${k}</span><b>${v}</b></div>`,chip=(v,t)=>`<button class="chip ${S.view===v?"on":""}" onclick="mxSet('view','${v}')">${t}</button>`;
 return`<div class="mx">
 <p class="k">${priceNote(B)}</p>
 <div class="mx-hero"><div class="mx-ring" style="background:conic-gradient(${col} ${h.score*3.6}deg,#ffffff22 0)"><div><b>${h.score}</b><small>health</small></div></div>
 <div class="mx-kpi">${kpi("Value",inr(B.total))}${kpi("Profit or loss",(pl>=0?"+":"")+f(pl,1)+"%")}${kpi("Need attention",n+" of "+B.L.length)}${kpi("Loss if all exit levels hit",inr(risk))}${kpi("Effective stocks",f(h.eff,1))}</div></div>
 ${B.pending?`<p class="wn">Still analysing ${B.pending} stock(s). Figures will change.</p>`:""}
 <div class="row">${Object.entries(MODES).map(([k,m])=>`<button class="chip ${S.mode===k?"on":""}" onclick="mxSet('mode','${k}')">${m[0]}</button>`).join("")}<span class="k">Sector limit ${SC()}%</span></div>
 <div class="card"><h3>What makes up your health score</h3>${A?`<p>Now <b>${h.score}</b>, after the plan <b class="${A.score>=h.score?"up":"dn"}">${A.score}</b></p>`:""}${h.parts.map(([k,v],i)=>`<div class="mx-part"><span>${k}</span><span class="mx-bar"><i style="width:${v}%"></i>${A?`<u style="left:${A.parts[i][1]}%"></u>`:""}</span><b>${Math.round(v)}</b></div>`).join("")}<p class="k">The line shows the score after the plan.</p></div>
 <div class="card"><h3>Money planner</h3><label>New money to invest (₹) <input type="number" min="0" value="${S.cash||""}" onchange="mxSet('cash',Math.max(0,+this.value||0))"></label>
 <p class="d">Available: ${inr(S.cash)} new + ${inr(P.sales)} from suggested sales (before tax and charges). ${window.mx2Badge?window.mx2Badge(NSE.t,"Prices"):""}</p>
 ${P.out.map(o=>`<p><b>${esc(o.sym)}</b>: buy ${o.q} (${inr(o.amt)}), ${o.tag}</p>`).join("")||`<p class="d">${S.cash+P.sales?"No buy fits your limits right now. Keep the cash.":"Enter an amount to see how to split it."}</p>`}${P.out.length?`<p class="k">Left as cash: ${inr(P.left)}</p>`:""}
 ${P.ideas.length?`<p class="k">New names passing the checks: ${P.ideas.map(s=>esc(s.symbol)).join(", ")}</p>`:""}</div>
 ${A?compare(B,A):""}
 ${P.ideas.length?`<div class="card"><h3>Charts for suggested stocks</h3></div>${P.ideas.map(i=>`<details class="mx-row" ${S.open.has(i.symbol)?"open":""} ontoggle="mxOpen('${esc(i.symbol)}',this)"><summary><b>${esc(i.symbol)}</b><span class="k">${esc(i.sector)} · score ${i.scores.total} · ₹${f(i.price,1)} (${i.src||"Yahoo, saved data"})</span></summary><div class="mx-chart">${S.open.has(i.symbol)?charts(i.symbol):""}</div></details>`).join("")}`:""}
 ${aiBox(B)}
 <div class="card"><h3>Your holdings</h3><div class="row">${chip("all","All")}${chip("act","Needs action")}${chip("hold","Hold")}<input placeholder="Search" value="${esc(S.q)}" oninput="mxFilter(this.value)"><button class="chip" onclick="mxCsv()">Export CSV</button></div><p class="k">Bar shows current weight; the line marks the target. Tap a stock for details.</p></div>
 <div id="mxlist" class="mx">${list(B)}</div>
 ${R?`<div class="card"><h3>Risk of your current mix</h3><p>Typical yearly swing <b>${f(R.vol,1)}%</b> · worst fall in the period <b class="dn">${f(R.dd,1)}%</b></p><h4>Where the risk comes from</h4>${R.share.slice(0,6).map(r=>`<div class="mx-part"><span>${esc(r.s)}</span><span class="mx-bar"><i style="width:${Math.max(0,Math.min(100,r.rc))}%;${r.rc>r.w*1.3?"background:var(--dn)":""}"></i></span><b>${Math.round(r.rc)}%</b></div>`).join("")}<p class="k">Red means a stock adds much more risk than its share of money.</p>${R.pairs.length?`<h4>Stocks that move together</h4>${R.pairs.map(([a,b,c])=>`<p class="d">${esc(a)} and ${esc(b)}: ${f(c,2)}</p>`).join("")}`:""}<p class="k">From ${R.days} trading days, covering ${f(R.cover,0)}% of your value. Past movement does not limit future losses.</p></div>`:""}
 <div class="card"><h3>Where the data comes from</h3><p class="d">Current price: NSE live (1 to 3 minutes delayed) in market hours and NSE’s closing or last traded price after hours, with Yahoo if NSE does not answer.<br>Charts, patterns, seasonality, risk and correlation: Yahoo history.<br>Company financials and scores: Yahoo.</p></div>
 <p class="k">Rule-based guidance, not registered investment advice. Check the live price and tax before trading.</p></div>`;
};
// Hook for mx2.js (sections, side panel, journal). Read-only access to the engine.
window.mxInternals={planner,build,health,charts,riskStats,quote,AI,nseAt:()=>NSE.at};
if(tab==="My Analysis")render();
})();

/* ---- My Analysis extras (mx2) ---- */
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
// v89: My Analysis redraws are merged into one per frame and keep the scroll position, to stop flicker.
(() => {
const SECS = ["Overview", "Actions", "Risk", "Charts", "AI"];
const ORD = { EXIT: 0, REDUCE: 1, REVIEW: 2, "TOP UP": 3 };
// Estimated charges (rates may change; check your broker's contract note).
const RATES = { sttSell: 0.001, sttBuy: 0.001, stampBuy: 0.00015, exch: 0.0000297, sebi: 0.000001, gst: 0.18 };
// Which calls the scorecard checks: buys are right if the stock beats Nifty, exits and trims if it lags.
const RULE_KIND = { "TOP UP": "buy", EXIT: "sell", REDUCE: "sell" };
const HORIZONS = [3, 6, 12];
// Batch G: long-term gold is added on dips, never stopped out. Matched by name.
const GOLD_RE = /^(GOLDBEES|GOLDCASE|GOLDETF|GOLDIETF|GOLDSHARE|AXISGOLD|HDFCGOLD|KOTAKGOLD|SBIGETS|AONEGOLD|LICMFGOLD|SETFGOLD|BSLGOLDETF|IVZINGOLD|GOLD1|QGOLDHALF|SILVERBEES|SILVERCASE|SILVERIETF|SILVERETF|AONESILVER|SILVER1)$|^SGB/;   // exact ETF names: a company called GOLDIAM is not gold
const MACRO_RULES = { dollarPct: 1.5, yieldPp: 0.2, brentPct: 8, inrPct: 1 };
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
    if (st > 0 && p > 0 && !GOLD_RE.test(x.h.s)) {
      if (p < st) {
        // The engine can still say HOLD below the exit level. Say so instead of hiding it.
        // Decision: an exit level is a warning, never an automatic sale.
        out.push({ key: `exit:${x.h.s}:${day}`, sev: 1, s: x.h.s, text: `Warning: below exit level ₹${st.toFixed(1)} (price ₹${p.toFixed(1)}). No automatic sale. Rule call: ${x.act}. Review the thesis before acting.` });
      }
      else if (p < st * 1.03) out.push({ key: `near:${x.h.s}:${day}`, sev: 2, s: x.h.s, text: `Warning: within 3% of the exit level ₹${st.toFixed(1)} (price ₹${p.toFixed(1)}). No automatic sale.` });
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

// Ideas and Reversals log their calls in dl_log. Map them onto the journal's action names so one scorecard counts both.
const IDEA_KIND = { Add: "TOP UP", Possible: "TOP UP", Idea: "TOP UP", Early: "TOP UP", Book: "WATCH", TRIM: "REDUCE", EXIT: "EXIT" };
function combinedCalls(journal, ideasLog, dayOf = (ms) => new Date(ms + 19800000).toISOString().slice(0, 10)) {
  const fromIdeas = (ideasLog || []).filter((c) => IDEA_KIND[c.type] && c.price > 0 && c.at).map((c) => ({
    d: dayOf(c.at), s: c.s, act: IDEA_KIND[c.type], price: c.price, src: "ideas",
  }));
  return [...(journal || []), ...fromIdeas].sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
}

// Gold sizing from the whole portfolio: the gap to the target weight, split evenly across the dip rungs.
function goldGap(total, goldVal, targetPct) { return Math.max(0, (targetPct / 100) * total - goldVal); }
function goldRungAmount(gap, rungs, halve, headwinds) { return rungs ? (gap / rungs) * (halve && headwinds >= 2 ? 0.5 : 1) : 0; }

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

// Batch G: dip ladder for a long-term holding. Levels sit below the 52-week high. fired = rungs already bought.
function goldLadder(price, refHigh, ladder, fired) {
  const rungs = ladder.map((pc) => {
    const level = refHigh * (1 - pc / 100);
    const done = fired.includes(pc);
    return { pct: pc, level, done, hit: !done && price <= level };
  });
  const next = rungs.find((r) => !r.done) || null;
  return { rungs, next, hit: rungs.filter((r) => r.hit) };
}
// A rung re-arms only after the price has recovered 5% above its level.
function rearm(price, refHigh, ladder, fired) {
  return fired.filter((pc) => !(price >= refHigh * (1 - pc / 100) * 1.05));
}
// Percent change over the last n sessions, or null if there is not enough data.
function trendOf(c, n) {
  if (!c || c.length <= n) return null;
  const a = c[c.length - 1 - n], b = c[c.length - 1];
  return a > 0 ? (b / a - 1) * 100 : null;
}
// Change in points over the last n sessions (for yields).
function ptsOf(c, n) {
  if (!c || c.length <= n) return null;
  return c[c.length - 1] - c[c.length - 1 - n];
}
// Macro factors for gold, read from one month of moves. Context only, not a signal.
function macroReadings(s, n = 21) {
  const out = [];
  const dol = trendOf(s.dollar && s.dollar.c, n);
  if (dol != null) out.push({ factor: "US dollar index", value: pct(dol), effect: dol > MACRO_RULES.dollarPct ? "headwind" : dol < -MACRO_RULES.dollarPct ? "tailwind" : "neutral", note: "A stronger dollar usually weighs on gold priced in dollars." });
  const y = ptsOf(s.yield && s.yield.c, n);
  if (y != null) out.push({ factor: "US 10-year yield", value: (y >= 0 ? "+" : "") + y.toFixed(2) + " pts", effect: y > MACRO_RULES.yieldPp ? "headwind" : y < -MACRO_RULES.yieldPp ? "tailwind" : "neutral", note: "Higher yields (rate-hike expectations) raise the cost of holding gold, which pays no interest." });
  const br = trendOf(s.brent && s.brent.c, n);
  if (br != null) out.push({ factor: "Brent crude", value: pct(br), effect: br > MACRO_RULES.brentPct ? "mixed" : "neutral", note: "Oil spikes can raise inflation fears (pushing yields up) and add hedging demand for gold. The net effect is unclear." });
  const inr = trendOf(s.inr && s.inr.c, n);
  if (inr != null) out.push({ factor: "USD/INR", value: pct(inr), effect: inr > MACRO_RULES.inrPct ? "mixed" : "neutral", note: "A weaker rupee raises gold in rupees, which helps your holding but makes new buying dearer." });
  const g = trendOf(s.gold && s.gold.c, 63);
  if (g != null) out.push({ factor: "Gold in dollars (3 months)", value: pct(g), effect: "context", note: "Trend context only. It does not predict the next move." });
  return out;
}

// Batch A2: a date for every figure. Pure helpers, so they can be tested.
function ageLabel(ms, now = Date.now()) {
  if (!(ms > 0)) return "date unknown";
  const d = Math.floor((now - ms) / 864e5);
  return d <= 0 ? "today" : d === 1 ? "1 day old" : `${d} days old`;
}
function asOfDate(ms) { return ms > 0 ? new Date(ms + 19800000).toISOString().slice(0, 10) : "unknown"; }
function parseNseAt(s) { const t = Date.parse(String(s || "").replace(/ IST$/, "")); return t > 0 ? t : 0; }
const badge = (ms, what) => `<span class="mx2-badge">${esc(what)}: ${ms > 0 ? asOfDate(ms) + ", " + ageLabel(ms) : "date unknown"}</span>`;
// The engine (myx.js) draws its own figures with this badge.
window.mx2Badge = (ms, what) => badge(ms, what);
// Latest bar date of a series of [seconds, value] pairs, in milliseconds (0 if empty).
const lastBarMs = (pairs) => (pairs && pairs.length ? pairs[pairs.length - 1][0] * 1000 : 0);
const nseMsNow = () => { const m = eng(); return m && m.nseAt ? parseNseAt(m.nseAt()) : 0; };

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

let CALD = null, CALF = false, NIFTY = null, NFETCH = false, MACRO = null, MFETCH = false;
function macroSeries() {
  if (MACRO) return MACRO;
  if (!MFETCH) {
    MFETCH = true;
    fetch("/api/macro").then((r) => (r.ok ? r.json() : Promise.reject())).then((j) => { MACRO = j || {}; render(); })
      .catch(() => { MACRO = {}; render(); });
  }
  return null;
}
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
    <p class="k">Health score: ${hist[0].score} on ${esc(hist[0].d)}, ${hist.at(-1).score} on ${esc(hist.at(-1).d)}. ${badge(Date.parse(hist.at(-1).d), "Daily log")}</p></div>`;
}

function alertsCard(list, nseMs) {
  const perm = typeof Notification === "undefined" || !("Notification" in window) ? "unsupported" : Notification.permission;
  return `<div class="card mx2-alerts"><h3>Alerts</h3>${list.length
    ? `<ul class="mx2-list">${list.map((a) => `<li><b>${esc(a.s)}</b> · ${esc(a.text)}</li>`).join("")}</ul>`
    : `<p class="k">No alerts. Exit levels are at least 3% away and no result is due within a week.</p>`}
    <p class="k">Alerts show while this page is open. For a real stop-loss, place it with your broker. Prices: ${badge(nseMs, "NSE prices")}</p>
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
    result = `<p><b class="${P.onTrack ? "up" : "dn"}">${P.onTrack ? "On track" : "Short"}</b>: at an assumed ${esc(String(g.ret))}% a year, the portfolio and monthly money would reach about ${inr(P.fv)} by ${esc(g.date)}, against ${inr(+g.target)}. ${badge(nseMsNow(), "Value uses prices")}</p>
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
  const entries = combinedCalls(journal, load("dl_log", [])).filter((e) => RULE_KIND[e.act]);
  if (!entries.length) return `<div class="card"><h3>Call scorecard</h3><p class="k">No buy, top-up, trim or exit calls yet, from My Analysis, Ideas or Reversals. Each call is checked at 3, 6 and 12 months.</p></div>`;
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
  const src = entries.reduce((t, e) => { t[e.src || "my"] = (t[e.src || "my"] || 0) + 1; return t; }, {});
  return `<div class="card"><h3>Call scorecard (one record)</h3>
    <p class="k">${entries.length} calls: ${src.my || 0} from My Analysis, ${src.ideas || 0} from Ideas and Reversals.</p>
    <table class="mx2-tbl">${HORIZONS.map(line).join("")}</table>
    <p class="k">A buy or top-up is right if the stock beat Nifty over the period. A trim or exit is right if it lagged Nifty. Calls are priced at the logged price. Monthly closes are used for the check, so results are approximate.</p>
    <p class="k">One record for every call the app makes. Ideas and Reversals now feed this same scorecard. ${badge(Math.max(0, ...entries.map((e) => lastBarMs(HIST[e.s]))), "Monthly closes")}</p></div>`;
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
  const gcfg = { target: 10, ladder: [5, 10, 15], halve: true, ...load("dl_gold_cfg", {}) };
  const mac = macroSeries();
  const readings = mac ? macroReadings(mac) : null;
  const headwinds = readings ? readings.filter((r) => r.effect === "headwind").length : 0;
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
    <p class="k">${badge(nseMsNow(), "Prices")}</p>
    ${ch ? ch.map((l) => `<p class="k">${esc(l)}</p>`).join("") : `<p class="k">${prev === null ? "First visit on this device, so nothing to compare yet." : "No changes."}</p>`}`;
  secs.Overview.prepend(top);
  const al = document.createElement("div");
  al.innerHTML = alertsCard(alerts, nseMsNow());
  secs.Overview.prepend(al.firstElementChild);

  const gd = document.createElement("div");
  gd.innerHTML = goalCard(B);
  secs.Overview.append(gd.firstElementChild);

  const pr = document.createElement("div");
  pr.innerHTML = progressCard(hist);
  secs.Overview.append(pr.firstElementChild);

  const gc = document.createElement("div");
  gc.innerHTML = goldCard(B, gcfg, headwinds);
  secs.Actions.append(gc.firstElementChild);
  const mc = document.createElement("div");
  mc.innerHTML = macroCard(readings, mac);
  secs.Risk.append(mc.firstElementChild);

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

// Batch G: the long-term gold plan. Dip levels, average cost, and a record of dip buys.
function goldCard(B, cfg, headwinds) {
  const golds = B.L.filter((x) => GOLD_RE.test(x.h.s));
  const goldVal = golds.reduce((t, x) => t + x.val, 0), wNow = B.total ? (goldVal / B.total) * 100 : 0;
  const gap = goldGap(B.total, goldVal, cfg.target), rung = goldRungAmount(gap, cfg.ladder.length, cfg.halve, headwinds);
  const summary = wNow >= cfg.target
    ? `<p>Gold is <b>${wNow.toFixed(1)}%</b> of your portfolio, at or above the ${cfg.target}% target. No dip buys needed; hold.</p>`
    : `<p>Gold is <b>${wNow.toFixed(1)}%</b> of your portfolio. Target ${cfg.target}%. Gap <b>${inr(gap)}</b>. Each dip level buys about <b>${inr(rung)}</b> in total${cfg.halve && headwinds >= 2 ? " (halved: macro headwinds)" : ""}.</p>`;
  const form = `<div class="row"><label>Target gold share of portfolio (%)<input id="gd-tgt" type="number" min="0" max="30" step="0.5" value="${cfg.target}"></label>
    <label>Dip levels below 52-week high (%)<input id="gd-lad" value="${esc(cfg.ladder.join(","))}"></label></div>
    <p class="k">Guideline: most long-term plans hold roughly 5 to 15 percent in gold. Pick your own target; this is not advice.</p>
    <label><input type="checkbox" id="gd-half" ${cfg.halve ? "checked" : ""} style="width:auto"> Halve the amount when two or more macro factors are headwinds</label>
    <button class="chip" onclick="mx2GoldSave()">Save gold plan</button>`;
  if (!golds.length) return `<div class="card"><h3>Gold plan</h3>${summary}<p class="k">No gold holding found. Gold and silver ETFs are matched by their NSE symbol (GOLDBEES, SILVERBEES, SGB ...).</p>${form}</div>`;
  const rows = golds.map((x) => {
    const sym = x.h.s, px = x.s.price, ser = x.a && x.a.tf && x.a.tf.D && x.a.tf.D.series;
    const highs = ser && ser.h ? ser.h.slice(-252) : [];
    const refHigh = highs.length ? Math.max(...highs) : x.s.high52;
    if (!refHigh || !px) return `<p class="k">${esc(sym)}: waiting for price history.</p>`;
    const all = load("dl_gold_fired", {});
    const before = all[sym] || [];
    const fired = rearm(px, refHigh, cfg.ladder, before);
    if (JSON.stringify(fired) !== JSON.stringify(before)) { all[sym] = fired; save("dl_gold_fired", all); }
    const L = goldLadder(px, refHigh, cfg.ladder, fired);
    const avg = x.h.c / x.h.q;
    const amt = goldVal > 0 ? rung * (x.val / goldVal) : 0;
    const hit = L.hit[0];
    const units = amt ? Math.floor(amt / px) : 0;
    const action = hit
      ? `<p><b class="up">Level reached: ₹${hit.level.toFixed(1)} (−${hit.pct}% from the 52-week high).</b> ${units ? `Suggested buy: ${units} units (about ${inr(units * px)}).` : "Set an amount above to get a suggested size."}</p>
         ${units ? `<button class="chip" onclick="mx2GoldBought('${esc(sym)}',${hit.pct},${px},${units})">Mark bought</button>` : ""}`
      : L.next
        ? `<p>Next add level ₹${L.next.level.toFixed(1)} (−${L.next.pct}% from the 52-week high), ${((px / L.next.level - 1) * 100).toFixed(1)}% below the price.</p>`
        : `<p>All dip levels are used. They reset after a 5% recovery above each level.</p>`;
    const logged = load("dl_gold_buys", []).filter((b) => b.s === sym);
    const lq = logged.reduce((t, b) => t + b.q, 0), lcost = logged.reduce((t, b) => t + b.q * b.price, 0);
    return `<div class="mx2-gold"><b>${esc(sym)}</b> · price ₹${px.toFixed(1)} ${badge(/NSE/.test(x.src) ? nseMsNow() : 0, "Price")} · 52-week high ₹${refHigh.toFixed(1)} · average ₹${avg.toFixed(1)} (${pct((px / avg - 1) * 100)} vs average)
      ${action}
      <p class="k">${logged.length ? `Logged dip buys: ${logged.length}, ${lq} units at an average of ₹${(lcost / lq).toFixed(1)}. ` : ""}Record each buy in Portfolio too, so your average stays right.</p></div>`;
  }).join("");
  return `<div class="card"><h3>Gold plan (long-term: add on dips, no stop-loss)</h3>${summary}${rows}${form}
    <p class="k">Dip levels are rules you set, not forecasts. Gold is not traded on the stock exit rules. Nothing is bought automatically.</p></div>`;
}

// Batch G: macro factors for gold. Context for when to add, not a buy or sell signal.
function macroCard(readings, mac) {
  if (!readings) return `<div class="card"><h3>Gold factors</h3><p class="k">Loading macro data…</p></div>`;
  if (!readings.length) return `<div class="card"><h3>Gold factors</h3><p class="k">Macro data not available right now.</p></div>`;
  const hw = readings.filter((r) => r.effect === "headwind").length, tw = readings.filter((r) => r.effect === "tailwind").length;
  const cls = { headwind: "dn", tailwind: "up", mixed: "wn", neutral: "", context: "" };
  return `<div class="card"><h3>Gold factors (one month unless noted)</h3>
    <table class="mx2-tbl">${readings.map((r) => `<tr><td>${esc(r.factor)} <span class="k">${esc(r.value)}</span></td><td><b class="${cls[r.effect] || ""}">${esc(r.effect)}</b></td></tr>`).join("")}</table>
    ${readings.map((r) => `<p class="k">${esc(r.factor)}: ${esc(r.note)}</p>`).join("")}
    <p class="k">${badge(mac && mac.gold && mac.gold.t ? mac.gold.t.at(-1) * 1000 : 0, "Macro data")}</p>
    <p><b>${hw} headwind(s), ${tw} tailwind(s).</b> Context for when to add, not a signal to buy or sell. Rate decisions by the RBI and the Fed are not in this feed; check them yourself.</p></div>`;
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
  const updated = typeof D !== "undefined" && D && D.updated ? Date.parse(D.updated) : 0;
  const stale = updated > 0 && ageLabel(updated).match(/^(\d+) days/) && +ageLabel(updated).split(" ")[0] > 7;
  const histLast = Math.max(0, ...B.L.map((x) => lastBarMs(HIST[x.h.s])));
  const logLast = (() => { const h = load("dl_mx_hist", []); return h.length ? Date.parse(h[h.length - 1].d) : 0; })();
  return `<div class="card"><h3>Data freshness</h3>
    <ul class="mx2-list">${rows || "<li>No prices yet.</li>"}</ul>
    <p>${badge(nseMsNow(), "NSE prices")} ${badge(updated, "Fundamentals")}${stale ? ` <span class="dn">older than a week: treat valuation as stale</span>` : ""}</p>
    <p>${badge(lastBarMs(NIFTY), "Nifty")} ${badge(MACRO && MACRO.gold ? lastBarMs(MACRO.gold.t ? MACRO.gold.t.map((t, i) => [t, MACRO.gold.c[i]]) : null) : 0, "Gold and macro")}</p>
    <p>${badge(histLast, "Monthly stock history")} ${badge(logLast, "Daily portfolio log")}</p>
    <p class="k">Market is ${open ? "open" : "closed"}. Charts, patterns and risk come from Yahoo history; the scorecard uses monthly closes.</p></div>`;
}

function chartsPane(box, m) {
  const list = m.build().L.map((x) => x.h.s);
  if (!list.length) { box.innerHTML = '<p class="k">Add holdings to see charts.</p>'; return; }
  if (!list.includes(ST.pick)) ST.pick = list[0];
  box.innerHTML = `<div class="card"><h3>Charts</h3><button class="chip" onclick="window.open('chart.html?s='+encodeURIComponent(this.nextElementSibling.value),'_blank')">Open full window</button><select onchange="mx2Pick(this.value)">${list.map((s) => `<option ${s === ST.pick ? "selected" : ""}>${esc(s)}</option>`).join("")}</select><div class="mx-chart mx2-zoom">${m.charts(ST.pick)}</div></div>`;
}

function organize() {
  const app = document.getElementById("app");
  if (!app || !eng()) return;
  const blocks = [];
  for (const c of [...app.children]) { if (c.id === "mx2") continue; if (c.classList.contains("mx")) blocks.push(...c.children); else blocks.push(c); }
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
  // Batch B hook: other cards (for example the portfolio backtest in bt.js) can add themselves to a section.
  if (typeof window.mx2Extra === "function") { try { window.mx2Extra(secs); } catch (e) { console.error(e); } }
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
    <p class="k">Price ₹${x.s.price.toFixed(1)} (${esc(fresh.label)}) ${badge(/NSE/.test(x.src) ? nseMsNow() : 0, "Price")} · average ₹${avg.toFixed(1)} · weight ${x.w.toFixed(1)}% · target ${x.tg.toFixed(1)}%</p>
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
    <p class="k">From saved Yahoo data, not a fair-value estimate. ${badge(typeof D !== "undefined" && D && D.updated ? Date.parse(D.updated) : 0, "Fundamentals")}</p>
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
window.mx2GoldSave = () => {
  const tgt = Math.min(30, Math.max(0, +document.getElementById("gd-tgt").value || 0));
  const lad = String(document.getElementById("gd-lad").value).split(",").map((v) => +v.trim()).filter((v) => v > 0 && v < 90).sort((a, b) => a - b);
  save("dl_gold_cfg", { target: tgt, ladder: lad.length ? lad : [5, 10, 15], halve: !!document.getElementById("gd-half").checked });
  render();
};
window.mx2GoldBought = (sym, rung, price, q) => {
  const all = load("dl_gold_fired", {});
  all[sym] = [...(all[sym] || []), rung];
  save("dl_gold_fired", all);
  const buys = load("dl_gold_buys", []);
  buys.push({ d: today(), s: sym, price, q, rung });
  save("dl_gold_buys", buys.slice(-500));
  render();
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
.mx2-badge{display:inline-block;font-size:11px;opacity:.8;border:1px solid var(--bd);border-radius:6px;padding:1px 6px;margin:2px 4px 2px 0}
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

// Last wrapper. Other tabs render as before. My Analysis redraws are merged into one per frame
// (many loaders call render() in a burst) and the scroll position is kept, so the page does not jump or flash.
const prevRender = render;
let mxFramePending = false;
render = function () {
  if (tab !== "My Analysis") return prevRender();
  if (mxFramePending) return;
  mxFramePending = true;
  requestAnimationFrame(() => {
    mxFramePending = false;
    const y = window.scrollY;
    const before = document.getElementById("mx2");
    prevRender();
    // If an earlier wrapper skipped the redraw (throttled, tab hidden, typing), #app still holds the old
    // organized page. Organizing it again would nest a second copy inside the first, so leave it as it is.
    if (before && before.isConnected) return;
    if (tab === "My Analysis") { organize(); window.scrollTo(0, y); }
  });
};

// Pure helpers, exposed for the test harness only.
window.mx2Pure = { ageLabel, asOfDate, parseNseAt, combinedCalls, goldGap, goldRungAmount, goldLadder, rearm, trendOf, ptsOf, macroReadings, alertsFor, xirrOf, journalStep, changes, costs, switchHurdle, alertsFor, progressSeries, goalPlan, scorecard, addMonths, priceFreshness, ageDays };
})();

// Portfolio and My Analysis: one banner in its own element above the screen, so the view re-rendering cannot remove it.
function showHoldBanner(){
  let el=document.getElementById("dl-banner");
  if(!el){el=document.createElement("div");el.id="dl-banner";const app=document.getElementById("app");if(app)app.parentNode.insertBefore(el,app)}
  let html="";
  if((tab==="Portfolio"||tab==="My Analysis")&&window.mxInternals){try{html=window.mxMissingBanner(mxInternals.build())}catch(e){console.error("Holdings banner:",e)}}
  el.innerHTML=html;
}
{const rPortBanner=render;render=function(){rPortBanner();showHoldBanner()}}
// Data for a holding can arrive after the tab has rendered, so refresh the banner while the page is visible.
setInterval(()=>{if(!document.hidden)showHoldBanner()},3000);
