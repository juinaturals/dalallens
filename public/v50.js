// v50: Risk desk. Portfolio health, sector limits, stress test, target weights, and a thesis + exit journal.
// Fixed rules on saved data and your holdings. Not investment advice.
(()=>{
const SECCAP=25;
let DD=null,OK=false,P=null;
const load=()=>P||(P=Promise.all([DLResearch.load(),DLDetails.unpack("/dd.bin")]).then(([a,b])=>{if(a&&b&&b.rows){DD=b;OK=true}else P=null}).catch(()=>{P=null}));
const day=s=>{const r=DD&&DD.rows[s];if(!r)return{};const o={};DD.cols.forEach((c,i)=>o[c]=r[i]);return o};
const J=()=>{try{return JSON.parse(localStorage.getItem("dl_thesis"))||{}}catch(e){return{}}};
window.thSave=(s,k,v)=>{const j=J();(j[s]||(j[s]={}))[k]=v;try{localStorage.setItem("dl_thesis",JSON.stringify(j))}catch(e){alert("Could not save the note in this browser.")}render()};
function book(){
 const m={};for(const h of H){const o=m[h.s]||(m[h.s]={s:h.s,q:0,a:0});o.a=(o.a*o.q+h.a*h.q)/(o.q+h.q);o.q+=h.q}
 const R=Object.values(m).map(l=>{const d=day(l.s),x=window.dlFS(l.s)||{},p=d.px||l.a;
  return{...l,p,live:!!d.px,v:l.q*p,x,d,sec:x.secName||"Unknown",beta:d.beta>0?d.beta:null}});
 const total=R.reduce((t,r)=>t+r.v,0);R.forEach(r=>r.w=total?r.v/total*100:0);
 R.sort((a,b)=>b.w-a.w);return{R,total};
}
// Target weight: higher score and lower beta get more; capped per stock and per sector. The uncapped rest is cash.
function targets(R){
 const raw=r=>r.x.sc==null?null:r.x.ver==="AVOID"?0:r.x.ver==="WEAK"?r.x.sc/2:r.x.sc/Math.max(0.6,r.beta||1);
 const rated=R.filter(r=>r.x.sc!=null),pool=rated.reduce((t,r)=>t+r.w,0),sum=rated.reduce((t,r)=>t+raw(r),0);
 R.forEach(r=>r.tw=raw(r)==null?r.w:sum?Math.min(CAP,raw(r)/sum*pool):0);
 const sec={};R.forEach(r=>sec[r.sec]=(sec[r.sec]||0)+r.tw);
 R.forEach(r=>{if(r.sec!=="Unknown"&&r.x.sc!=null&&sec[r.sec]>SECCAP)r.tw*=SECCAP/sec[r.sec]});
}
function view(){
 if(!H.length)return`<div class="card">Import your holdings in the Portfolio tab first.</div>`;
 if(!OK){load().then(()=>{if(OK&&tab==="Risk desk")render()});return`<div class="card">Loading… (needs the research data from the nightly update)</div>`}
 const{R,total}=book();targets(R);
 const avg=k=>{const g=R.filter(r=>k(r)!=null),w=g.reduce((t,r)=>t+r.w,0);return w?g.reduce((t,r)=>t+k(r)*r.w,0)/w:null};
 const beta=avg(r=>r.beta),score=avg(r=>r.x.sc),qual=avg(r=>r.x.q),top5=R.slice(0,5).reduce((t,r)=>t+r.w,0);
 const up=R.filter(r=>r.d.a200==1).reduce((t,r)=>t+r.w,0),weak=R.filter(r=>/WEAK|AVOID/.test(r.x.ver)).reduce((t,r)=>t+r.w,0);
 const sec={};R.forEach(r=>sec[r.sec]=(sec[r.sec]||0)+r.w);
 const n=(v,d=0)=>v==null?"n/a":f(v,d);
 const tile=(k,v,bad)=>`<div><div class="k">${k}</div><div class="v ${bad?"dn":""}">${v}</div></div>`;
 const missing=R.filter(r=>!r.live).map(r=>r.s),flags=[];
 if(R.length<10)flags.push("Fewer than 10 stocks: one bad result can hurt a lot.");
 if(R.length>30)flags.push("More than 30 stocks: hard to track each one.");
 if(top5>60)flags.push(`Top 5 holdings are ${f(top5,0)}% of the money.`);
 for(const[s,w]of Object.entries(sec))if(s!=="Unknown"&&w>SECCAP)flags.push(`${s} is ${f(w,0)}%, above the ${SECCAP}% sector limit.`);
 if(weak>10)flags.push(`${f(weak,0)}% sits in weak-rated companies.`);
 if(missing.length)flags.push(`No market price for ${missing.join(", ")}; buy price used.`);
 const j=J();
 return`<div class="card"><h3>Portfolio health</h3><div class="grid">${tile("Value","₹"+f(total,0))}${tile("Stocks",R.length)}${tile("Top 5",f(top5,0)+"%",top5>60)}${tile("Score",n(score),score<50)}${tile("Quality",n(qual),qual<50)}${tile("Beta",n(beta,2),beta>1.2)}${tile("Above 200-day",f(up,0)+"%",up<50)}</div>
 ${flags.map(t=>`<p class="d">⚠ ${esc(t)}</p>`).join("")}</div>
 <div class="card tw"><h3>Sector exposure</h3><table><tr><th>Sector</th><th>Weight</th></tr>${Object.entries(sec).sort((a,b)=>b[1]-a[1]).map(([s,w])=>`<tr><td>${esc(s)}</td><td class="${w>SECCAP&&s!=="Unknown"?"dn":""}">${f(w,1)}%</td></tr>`).join("")}</table></div>
 <div class="card tw"><h3>Stress test</h3><p class="d">Estimated loss if the market falls, using each stock’s beta (1 where unknown). Real falls can be worse.</p><table><tr><th>Market fall</th><th>Your estimated loss</th></tr>${[5,10,20,35].map(m=>`<tr><td>${m}%</td><td class="dn">₹${f(R.reduce((t,r)=>t+r.v*Math.min(1,m/100*(r.beta||1)),0),0)}</td></tr>`).join("")}</table></div>
 <div class="card tw"><h3>Rebalance guide</h3><p class="d">Targets favour higher score and lower beta, with ${CAP}% per stock and ${SECCAP}% per sector. Gaps under 1.5 points are ignored. Check tax before selling.</p><table><tr><th>Stock</th><th>Now</th><th>Target</th><th>Action</th></tr>${R.map(r=>{const gap=r.tw-r.w,q=Math.min(gap<0?r.q:1e12,Math.floor(Math.abs(gap)/100*total/r.p)),weakR=/WEAK|AVOID/.test(r.x.ver);
  const act=Math.abs(gap)<1.5||!q||!r.live?"Keep":gap<0?`Sell ${q}`:weakR||r.d.a200!=1?"Wait (do not add yet)":`Buy ${q}`;
  return`<tr class="r" onclick="openStock('${esc(r.s)}')"><td><b>${esc(r.s)}</b></td><td>${f(r.w,1)}%</td><td>${f(r.tw,1)}%</td><td>${act}</td></tr>`}).join("")}</table><p class="k">Unallocated by targets: ${f(Math.max(0,100-R.reduce((t,r)=>t+r.tw,0)),0)}% (keep as cash or find new stocks in Research).</p></div>
 <div class="card tw"><h3>Thesis and exit journal</h3><p class="d">Write why you own each stock and the price that proves you wrong. Saved only in this browser.</p><table><tr><th>Stock</th><th>Why I own it</th><th>Exit below ₹</th><th>Status</th></tr>${R.map(r=>{const t=j[r.s]||{},hit=t.stop>0&&r.live&&r.p<t.stop;
  return`<tr><td><b>${esc(r.s)}</b></td><td><input value="${esc(t.why||"")}" onchange="thSave('${esc(r.s)}','why',this.value)"></td><td><input type="number" style="width:90px" value="${esc(String(t.stop||""))}" onchange="thSave('${esc(r.s)}','stop',+this.value)"></td><td class="${hit?"dn":""}">${hit?"Exit level broken: review":!t.why?"No thesis yet":"OK"}</td></tr>`}).join("")}</table></div>`;
}
TABV["Risk desk"]=view;ICON["Risk desk"]="🛡️";
if(!EXTRA.includes("Risk desk"))EXTRA.unshift("Risk desk");
if(!TABS.includes("Risk desk"))TABS.push("Risk desk");
nav();
})();
