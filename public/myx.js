// My Analysis, rebuilt: health score, action queue, money planner and a weight-against-target map.
(()=>{
const S={cash:0,view:"all",q:"",open:new Set(),mode:"bal"};
const MODES={con:["Cautious",0.7,20],bal:["Balanced",1,25],agg:["Aggressive",1.3,30]};
const SC=()=>MODES[S.mode][2];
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
 return`${tabs}<p class="k">Now ₹${f(Q.p,1)} from ${Q.src}. Candles, averages, levels, indicators and patterns: Yahoo history.</p><svg viewBox="0 0 640 206" width="100%">${candles}${ma}${levels}${now}</svg><p class="k">Green dashed: support. Red dashed: resistance. Lines: moving averages.</p><p class="d">RSI ${f(t.rsi)} · MACD ${t.macd.state} · trend strength (ADX) ${f(t.adx)}</p><h4>Patterns found</h4>${found||'<p class="k">No clear pattern now.</p>'}${season(k)}`;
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
 if(ls("dl_pxsrc")!=="broker"&&nsePx(s))return{p:NSE.q[s],src:"NSE live, 1 to 3 minutes delayed"};
 const src=window.dlSrc?dlSrc(s):"Yahoo, saved data";
 if(!isOpen()&&!/NSE|Console/.test(src)&&NSE.q[s]>0&&Date.now()-NSE.t<4*864e5)return{p:NSE.q[s],src:"NSE last traded price"};
 return{p:(H.some(h=>h.s===s)?dlPx(s):0)||get(s)?.price||0,src};
}
function priceNote(B){
 const n=B.L.filter(x=>nsePx(x.h.s)).length;
 return n&&ls("dl_pxsrc")!=="broker"?`Prices: NSE for ${n} of ${B.L.length} holdings (as of ${esc(String(NSE.at))}, 1 to 3 minutes delayed); others from the fallback source.`:`Prices: ${ls("dl_pxsrc")==="broker"?"your pasted Console prices where newer":isOpen()?"Yahoo (delayed); a current NSE price is not available":"latest close (NSE official where available)"}.`;
}
const refresh=()=>{if(window.dlHq)dlHq();nseLoad()};
setInterval(()=>{if(!document.hidden&&isOpen()&&(tab==="My Analysis"||tab==="Portfolio"))refresh()},60e3);
const r0=render;render=function(){r0();if(tab==="Portfolio")nseLoad()};
function build(){
 const lots={};for(const x of H){const o=lots[x.s]||={s:x.s,q:0,c:0};o.q+=x.q;o.c+=x.q*x.a}
 const all=Object.values(lots).map(h=>({h,s:get(h.s)||need(h.s),a:deep(h.s)})),L=all.filter(x=>x.s&&!x.s.err&&x.s.price>0&&x.a&&!x.a.err);
 const pending=all.filter(x=>x.a===null||x.s===null).length,missing=all.filter(x=>!L.includes(x)).map(x=>x.h.s);
 for(const x of L){const q=quote(x.h.s);x.src=q.p>0?q.src:"Yahoo, saved data";x.s={...x.s,price:q.p||x.s.price}}
 const total=L.reduce((t,x)=>t+(x.val=x.h.q*x.s.price),0),sec={};
 for(const x of L){x.w=x.val/total*100;[x.tier,x.max]=tier(x.s,x.a);x.max=Math.min(CAP,Math.round(x.max*MODES[S.mode][1]*10)/10);x.raw=x.max?x.s.scores.total/Math.max(15,x.a.ctx.volAnn):0;sec[x.s.sector]=(sec[x.s.sector]||0)+x.w}
 const sum=L.reduce((t,x)=>t+x.raw,0)||1;
 for(const x of L){
  const p=x.s.price,wk=x.a.ctx.dirs.W,bear=x.a.rev.bear.grade,set=(a,q,why)=>{x.act=a;x.q=q;x.why=why};
  x.tg=Math.min(x.max,x.raw/sum*100);set("HOLD",0,"Within range. Review after the next result.");
  if(!x.max)wk<0?set("EXIT",x.h.q,"Results warning and weekly downtrend."):set("REVIEW",0,"Results warning, but the weekly trend has not broken. Read the latest result before deciding.");
  else if(x.w>x.max*1.15&&L.length>1)set("REDUCE",Math.min(x.h.q,Math.ceil((x.w-x.max)/100*total/p)),`Above the ${x.max}% limit for a ${x.tier} holding.`);
  else if(wk<0&&(bear==="A"||bear==="B"))x.h.q>=3?set("REDUCE",Math.floor(x.h.q/3),"Weekly trend down and a topping setup. Trim a third."):set("REVIEW",0,"Weekly trend down and a topping setup. Too few shares to trim a third.");
  else if(wk<0)x.why="Weekly trend is down. Do not add yet.";
  else if(x.w<x.tg*0.8&&good(x.s)&&(x.s.sector==="Other"||sec[x.s.sector]<SC())){const q=Math.floor((x.tg-x.w)/100*total/p);if(q)set("TOP UP",q,"Below target weight with a healthy trend. Buy in 3 parts.")}
  if(/GOLD|SGB/.test(x.h.s)){x.act="HOLD";x.q=0;x.why="Long-term gold: held by policy, not traded on the stock rules. Add on dips per the Gold plan.";}
  x.stop=x.a.ctx.stopWide;x.risk=x.stop>0&&x.stop<p?(p-x.stop)*x.h.q:0;
 }
 return{L,total,sec,pending,missing,cost:L.reduce((t,x)=>t+x.h.c,0),lots};
}
// Spend new money plus sale proceeds: top-ups first, then new stocks, at most 4% of the portfolio in each.
function planner(B){
 const sales=B.L.filter(x=>x.act==="EXIT"||x.act==="REDUCE").reduce((t,x)=>t+x.q*x.s.price,0);
 let left=S.cash+sales;const out=[],sec={...B.sec},base=B.total+S.cash;
 const buy=(sym,price,amt,tag,sector)=>{if(sector!=="Other")amt=Math.min(amt,Math.max(0,SC()-(sec[sector]||0))/100*base);const q=Math.floor(Math.min(amt,left)/price);if(q<1)return;left-=q*price;sec[sector]=(sec[sector]||0)+q*price/base*100;out.push({sym,q,amt:q*price,tag})};
 B.L.filter(x=>x.act==="TOP UP").sort((a,b)=>b.s.scores.total-a.s.scores.total).forEach(x=>buy(x.h.s,x.s.price,x.q*x.s.price,"top up",x.s.sector));
 const ideas=D.stocks.map(s=>{const q=quote(s.symbol);return q.p>0?{...s,price:q.p,src:q.src}:s}).filter(s=>!B.lots[s.symbol]&&s.price>0&&s.above200&&!s.partial&&s.scores.total>=60&&!s.signals.includes("red_flag")&&good(s)).sort((a,b)=>b.scores.total-a.scores.total).filter((s,i,r)=>r.findIndex(y=>y.sector===s.sector)===i).slice(0,6);
 ideas.forEach(s=>buy(s.symbol,s.price,base*Math.min(4*MODES[S.mode][1],CAP)/100,"new",s.sector));
 return{sales,out,left,ideas};
}
function health(B){
 const{L,sec}=B,sumW=c=>L.filter(c).reduce((t,x)=>t+x.w,0),eff=1e4/L.reduce((t,x)=>t+x.w*x.w,0);
 const top=Math.max(0,...Object.entries(sec).filter(e=>e[0]!=="Other").map(e=>e[1]));
 const parts=[["Diversification",Math.min(100,eff/15*100)],["Sector balance",Math.max(0,100-Math.max(0,top-SC())*3)],["Company scores",L.reduce((t,x)=>t+x.w*x.s.scores.total,0)/100],["Weekly trend",sumW(x=>x.a.ctx.dirs.W>=0)],["Within limits",sumW(x=>x.w<=x.max*1.15)]];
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
 <p>${x.why}</p>${x.act==="EXIT"||x.act==="REDUCE"?`<p class="k">${age(x.h.s)}</p>`:""}<p class="k">Price ₹${f(x.s.price,1)} (${x.src}) · average ₹${f(x.h.c/x.h.q,1)} · score ${x.s.scores.total} (from Yahoo data)<br>Trend from Yahoo history:<br>Monthly: ${x.a.ctx.labels.M}<br>Weekly: ${x.a.ctx.labels.W}<br>Daily: ${x.a.ctx.labels.D}<br>${x.stop>0?`Exit level ₹${f(x.stop,1)} (${f((1-x.stop/x.s.price)*100,1)}% below)`:""}</p><button class="chip" data-s="${esc(x.h.s)}" onclick="openStock(this.dataset.s)">Open full research</button><div class="mx-chart">${S.open.has(x.h.s)?charts(x.h.s):""}</div></details>`).join("")||'<p class="d">Nothing matches this filter.</p>';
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
 ${B.pending?`<p class="wn">Still analysing ${B.pending} stock(s). Figures will change.</p>`:""}${B.missing.length?`<p class="wn">Not included yet: ${B.missing.map(esc).join(", ")}</p>`:""}
 <div class="row">${Object.entries(MODES).map(([k,m])=>`<button class="chip ${S.mode===k?"on":""}" onclick="mxSet('mode','${k}')">${m[0]}</button>`).join("")}<span class="k">Sector limit ${SC()}%</span></div>
 <div class="card"><h3>What makes up your health score</h3>${A?`<p>Now <b>${h.score}</b>, after the plan <b class="${A.score>=h.score?"up":"dn"}">${A.score}</b></p>`:""}${h.parts.map(([k,v],i)=>`<div class="mx-part"><span>${k}</span><span class="mx-bar"><i style="width:${v}%"></i>${A?`<u style="left:${A.parts[i][1]}%"></u>`:""}</span><b>${Math.round(v)}</b></div>`).join("")}<p class="k">The line shows the score after the plan.</p></div>
 <div class="card"><h3>Money planner</h3><label>New money to invest (₹) <input type="number" min="0" value="${S.cash||""}" onchange="mxSet('cash',Math.max(0,+this.value||0))"></label>
 <p class="d">Available: ${inr(S.cash)} new + ${inr(P.sales)} from suggested sales (before tax and charges).</p>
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
window.mxInternals={build,health,charts,riskStats,quote,AI,nseAt:()=>NSE.at};
if(tab==="My Analysis")render();
})();
