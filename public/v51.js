// v51: Performance tab. XIRR with dividends, the same money put in Nifty 50 instead, and holding correlation.
(()=>{
let NIF=null,DIV={},PX={},busy=false,done="";
const lots=()=>H.map((h,i)=>({...h,i}));
const json=async u=>{const r=await fetch(u);if(!r.ok)throw 0;return r.json()};
const iso=t=>new Date((t+19800)*1000).toISOString().slice(0,10);
async function load(key){
 if(busy)return;busy=true;
 try{NIF=NIF||await json("/api/nifty")}catch(e){}
 for(const s of [...new Set(H.map(h=>h.s))]){
  if(!(s in DIV))try{const d=await DLDetails.unpack("/dq/"+DLDetails.fn(s)+".bin");DIV[s]=d&&d.corporate?d.corporate.dividends||[]:null}catch(e){DIV[s]=null}
  if(!PX[s])try{const x=await json("/api/stock/"+encodeURIComponent(s)),h=x.hist;PX[s]={p:x.price||h.c.at(-1),m:new Map(h.t.map((t,i)=>[iso(t),h.c[i]]))}}catch(e){}
 }
 busy=false;done=key;if(tab==="Performance")render();
}
// Annual rate that brings dated cash flows to zero (money out negative). Bisection.
function xirr(F){
 if(F.length<2)return null;
 const t0=Math.min(...F.map(x=>+x[0])),npv=r=>F.reduce((a,[d,v])=>a+v/Math.pow(1+r,(d-t0)/315576e5),0);
 let lo=-0.99,hi=10;if(npv(lo)*npv(hi)>0)return null;
 for(let i=0;i<80;i++){const m=(lo+hi)/2;if(npv(lo)*npv(m)<=0)hi=m;else lo=m}
 return lo*100;
}
const niftyOn=d=>{if(!NIF)return null;const t=d/1000;if(t<NIF.t[0])return null;let v=null;for(let i=0;i<NIF.t.length&&NIF.t[i]<=t+86400;i++)if(NIF.c[i]!=null)v=NIF.c[i];return v};
function perf(){
 const now=new Date(),F=[],N=[],skip=[];let cost=0,val=0,units=0,div=0,nval=true;
 for(const h of lots()){
  const d=h.d?new Date(h.d):null,px=PX[h.s]&&PX[h.s].p;
  if(!d||isNaN(d)||d>now||!px){skip.push(h.s);continue}
  const c=h.q*h.a;cost+=c;val+=h.q*px;F.push([d,-c]);
  // Dividends use today's quantity for every ex-date after the buy date.
  for(const[dt,a]of DIV[h.s]||[])if(new Date(dt)>d){F.push([new Date(dt),a*h.q]);div+=a*h.q}
  const n=niftyOn(d);if(n){units+=c/n;N.push([d,-c])}else nval=false;
 }
 if(!F.length)return{skip};
 F.push([now,val]);
 const nl=NIF&&[...NIF.c].reverse().find(x=>x!=null),nv=nval&&nl?units*nl:null;
 if(nv!=null)N.push([now,nv]);
 const young=Math.min(...F.map(x=>+x[0]))>now-315576e5/4;
 return{cost,val,div,skip,young,x:young?null:xirr(F),nv,nx:young||nv==null?null:xirr(N)};
}
function corr(a,b){
 const k=[...a.keys()].filter(d=>b.has(d)).sort(),x=[],y=[];
 for(let i=1;i<k.length;i++){const p=a.get(k[i-1]),q=b.get(k[i-1]),r=a.get(k[i]),s=b.get(k[i]);if(p&&q&&r&&s){x.push(r/p-1);y.push(s/q-1)}}
 if(x.length<60)return null;
 const mx=x.reduce((t,v)=>t+v,0)/x.length,my=y.reduce((t,v)=>t+v,0)/y.length;let n=0,dx=0,dy=0;
 x.forEach((v,i)=>{n+=(v-mx)*(y[i]-my);dx+=(v-mx)**2;dy+=(y[i]-my)**2});
 return dx&&dy?n/Math.sqrt(dx*dy):null;
}
window.pfDate=(i,v)=>{H[i].d=v;ls("dl_holds",H);render()};
function view(){
 if(!H.length)return`<div class="card">Import your holdings in the Portfolio tab first.</div>`;
 const key=H.map(h=>h.s).join();
 if(done!==key){load(key);return`<div class="card">Loading prices and dividends…</div>`}
 const r=perf(),m=v=>v==null?"n/a":"₹"+f(v,0),pct=v=>v==null?"n/a":f(v,1)+"%";
 const tile=(k,v)=>`<div><div class="k">${k}</div><div class="v">${v}</div></div>`;
 const syms=[...new Set(H.map(h=>h.s))].filter(s=>PX[s]),pairs=[];
 syms.forEach((a,i)=>syms.slice(i+1).forEach(b=>{const c=corr(PX[a].m,PX[b].m);if(c!=null&&c>=0.6)pairs.push([a,b,c])}));
 pairs.sort((a,b)=>b[2]-a[2]);
 return`<div class="card"><h3>Your return against Nifty 50</h3>${r.val==null?`<p class="d">Add buy dates below to see this.</p>`:`<div class="grid">${tile("Invested",m(r.cost))}${tile("Value now",m(r.val))}${tile("Dividends",m(r.div))}${tile("Your XIRR",pct(r.x))}${tile("Same money in Nifty",m(r.nv))}${tile("Nifty XIRR",pct(r.nx))}</div>`}
 ${r.young?`<p class="k">XIRR is hidden until your oldest buy is three months old.</p>`:""}
 ${r.skip.length?`<p class="d">⚠ Left out (no buy date or price): ${esc([...new Set(r.skip)].join(", "))}</p>`:""}
 <p class="k">Nifty figures are price only, without dividends, so they are slightly low. One date and average price per stock, so treat XIRR as approximate. Sold shares are not included.</p></div>
 <div class="card tw"><h3>Buy dates</h3><table><tr><th>Stock</th><th>Qty</th><th>Bought on</th></tr>${lots().map(h=>`<tr><td>${esc(h.s)}</td><td>${f(h.q)}</td><td><input type="date" value="${esc(h.d||"")}" onchange="pfDate(${h.i},this.value)"></td></tr>`).join("")}</table></div>
 <div class="card tw"><h3>Stocks that move together</h3><p class="d">Correlation of daily moves over about a year. 0.6 or more means limited diversification between the two.</p>${pairs.length?`<table><tr><th>Pair</th><th>Correlation</th></tr>${pairs.slice(0,10).map(([a,b,c])=>`<tr><td>${esc(a)} and ${esc(b)}</td><td>${f(c,2)}</td></tr>`).join("")}</table>`:`<p class="d">No pair at 0.6 or above among stocks with enough history.</p>`}</div>`;
}
TABV.Performance=view;ICON.Performance="📈";
if(!EXTRA.includes("Performance"))EXTRA.unshift("Performance");
if(!TABS.includes("Performance"))TABS.push("Performance");
nav();
})();
