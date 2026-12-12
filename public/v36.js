// v36: trade-based analytics. Real XIRR from every cash flow, booked vs open profit, concentration, holdings export.
(()=>{
const px=s=>dlPx(s)||(deep(s)&&!deep(s).err?deep(s).price:get(s)?.price)||0,DAY=864e5,cash=v=>(v<0?"−":"")+"₹"+f(Math.abs(v),0),pc=v=>v==null?"–":f(v*100,1)+"%";
const xirr=F=>{F=F.filter(x=>x.a);if(F.length<2||!F.some(x=>x.a<0)||!F.some(x=>x.a>0))return null;const t0=Math.min(...F.map(x=>x.t));if((Math.max(...F.map(x=>x.t))-t0)/DAY<30)return null;
 const n=r=>F.reduce((s,x)=>s+x.a/Math.pow(1+r,(x.t-t0)/DAY/365),0);let lo=-.95,hi=20;if(n(lo)*n(hi)>0)return null;for(let i=0;i<100;i++){const m=(lo+hi)/2;n(lo)*n(m)<=0?hi=m:lo=m}return(lo+hi)/2};
window.dlExportHold=()=>{const T=ls("dl_trades")||[],B=dlBuild(T,ls("dl_tax")),c="Symbol,Qty,Avg price,Buy date\n"+B.hold.map(h=>[h.s,h.q,h.a,h.d].join(",")).join("\n"),a=document.createElement("a");a.href=URL.createObjectURL(new Blob([c],{type:"text/csv"}));a.download="holdings.csv";a.click()};
const card=()=>{const T=ls("dl_trades")||[];if(!T.length)return"";const B=dlBuild(T,ls("dl_tax")),now=Date.now(),by={},all=[];
 T.forEach(t=>{const x={t:t.d,a:(t.buy?-1:1)*t.q*t.p};(by[t.s]||=[]).push(x);all.push(x)});
 let inv=0,val=0;const rows=B.hold.map(h=>{const p=px(h.s),v=h.q*p,c=h.q*h.a,b=B.booked[h.s]||{};inv+=c;val+=v;return{h,p,v,c,re:(b.intra||0)+(b.st||0)+(b.lt||0),x:p?xirr([...by[h.s],{t:now,a:v}]):null}}).sort((a,b)=>b.v-a.v);
 const booked=Object.values(B.booked).reduce((n,b)=>n+b.intra+b.st+b.lt,0),W=rows.map(r=>val?r.v/val:0),top5=W.slice(0,5).reduce((n,w)=>n+w,0),eff=1/(W.reduce((n,w)=>n+w*w,0)||1),big=rows.filter((r,i)=>W[i]>.12).map(r=>r.h.s);
 return`<div class="card"><h3>Portfolio analytics from your trades</h3><div class="g3"><div><span class="k">Open profit</span><b class="${val>=inv?"up":"dn"}">${cash(val-inv)}</b><span class="k">${pc(inv?(val-inv)/inv:null)} on ${cash(inv)}</span></div><div><span class="k">Booked profit</span><b class="${booked>=0?"up":"dn"}">${cash(booked)}</b><span class="k">Before charges</span></div><div><span class="k">XIRR, all trades</span><b>${pc(xirr([...all,{t:now,a:val}]))}</b><span class="k">Annualised</span></div></div>
 <p class="d">Top 5 stocks are ${f(top5*100,0)}% of the portfolio. It behaves like about ${f(eff,1)} equal-sized holdings.${big.length?` Above 12% each: ${big.map(esc).join(", ")}.`:""}</p>
 <div class="tw"><table><tr><th>Stock</th><th>Units</th><th>Avg</th><th>LTP</th><th>Value</th><th>Weight</th><th>Open P&amp;L</th><th>Booked</th><th>XIRR</th></tr>${rows.map((r,i)=>`<tr><td>${esc(r.h.s)}</td><td>${f(r.h.q,2)}</td><td>${f(r.h.a,2)}</td><td>${r.p?f(r.p,2):"–"}</td><td>${cash(r.v)}</td><td>${f(W[i]*100,1)}%</td><td class="${r.v>=r.c?"up":"dn"}">${r.p?cash(r.v-r.c):"–"}</td><td class="${r.re>=0?"up":"dn"}">${cash(r.re)}</td><td>${pc(r.x)}</td></tr>`).join("")}</table></div>
 <p class="d">XIRR uses your real purchase and sale dates and amounts, so it is only meaningful after a few months. Bonus shares carry nil cost.</p><button class="btn" onclick="dlExportHold()">Export holdings CSV</button></div>`};
const r0=render;render=function(){r0();if(tab==="Portfolio")$("app")?.insertAdjacentHTML("afterbegin",card())};
})();
render();
