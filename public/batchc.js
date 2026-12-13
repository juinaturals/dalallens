// Batch C: FIFO-aware sale and rebalancing cost, plus a data-date line. Rates are estimates.
(()=>{
 const P={s:"",q:0};
 const ledger=T=>dlTax.ledger(T),settings=()=>dlTax.settings(),heldOverYear=(a,b)=>dlTax.heldOverYear(a,b);
 const inr=x=>"₹"+Math.round(x).toLocaleString("en-IN");
 const trades=()=>{try{return JSON.parse(localStorage.getItem("dl_trades"))||[]}catch(e){return[]}};
 const qtyOf=a=>a.reduce((n,l)=>n+l.q,0);
 function lotsFor(s,held,open){
  const ok=a=>a&&Math.abs(qtyOf(a)-held)<0.001;
  if(ok(open[s]))return open[s];
  const own=H.filter(h=>h.s===s&&Date.parse(h.d)).map(h=>({q:h.q,p:h.a,d:Date.parse(h.d)})).sort((a,b)=>a.d-b.d);
  return ok(own)?own:null;
 }
 function sale(lots,q,price){
  let left=q,st=0,lt=0,wait=0,save=0;const cfg=settings(),now=Date.now();
  for(const l of lots){
   const n=Math.min(left,l.q);if(n<=0)break;left-=n;
   const g=n*(price-l.p);
   if(heldOverYear(l.d,now))lt+=g;else{st+=g;if(g>0){const d=new Date(l.d);d.setUTCFullYear(d.getUTCFullYear()+1);wait=Math.max(wait,Math.floor((d-now)/864e5)+1);save+=g*(cfg.st-cfg.lt)/100*(1+cfg.cess/100)}}
  }
  const v=q*price,fee=v*(0.0000297+0.000001),charges=v*0.001+fee*1.18+16; // STT, exchange, SEBI, GST, DP charge
  return{v,st,lt,wait,save,charges};
 }
 const taxOf=(st,lt)=>{const c=settings();return(Math.max(0,st)*c.st+Math.max(0,lt-Math.max(0,-st)-c.exemption)*c.lt)/100*(1+c.cess/100)};
 function booked(matches){ // gains already realised this financial year
  const n=new Date(),from=Date.UTC(n.getMonth()>2?n.getFullYear():n.getFullYear()-1,3,1),r={st:0,lt:0};
  for(const m of matches)if(m.d>=from&&r[m.term]!=null)r[m.term]+=m.gain;
  return r;
 }
 function card(){
  const T=trades(),L=T.length?ledger(T):{openLots:{},matches:[]},by={};
  for(const h of H)by[h.s]=(by[h.s]||0)+h.q;
  const px=s=>get(s)?.price,names=Object.keys(by).filter(px),total=names.reduce((t,s)=>t+by[s]*px(s),0);
  if(!total)return"";
  const b=booked(L.matches),skip=Object.keys(by).filter(s=>!px(s));
  let st=b.st,lt=b.lt,charges=0,value=0;const rows=[];
  const line=(s,q)=>{const lots=lotsFor(s,by[s],L.openLots);if(!lots)return{html:`<tr><td>${esc(s)}</td><td>${q}</td><td colspan="4">Buy dates missing or quantity differs from the tradebook</td></tr>`};
   const x=sale(lots,q,px(s));return{x,html:`<tr><td>${esc(s)}</td><td>${q}</td><td>${inr(x.v)}</td><td>${inr(x.st)}</td><td>${inr(x.lt)}</td><td>${x.wait?`${x.wait} days: up to ${inr(x.save)} less tax`:"–"}</td></tr>`}};
  for(const s of names){const c=window.dlCall?.(s);if(!c||!["TRIM","EXIT"].includes(c.act)||!c.q)continue;
   const r=line(s,Math.min(c.q,by[s]));rows.push(r.html);if(r.x){st+=r.x.st;lt+=r.x.lt;charges+=r.x.charges;value+=r.x.v}}
  const tax=Math.max(0,taxOf(st,lt)-taxOf(b.st,b.lt)),buy=value*0.00118,cost=tax+charges+buy;
  if(!names.includes(P.s)){P.s=names[0];P.q=0}
  const q=Math.min(by[P.s],Math.max(0,P.q)),one=q?line(P.s,q):null;
  const head=`<tr><th>Stock</th><th>Sell</th><th>Value</th><th>Short-term gain</th><th>Long-term gain</th><th>If you wait</th></tr>`;
  return`<div class="card tw" id="bccard"><h3>Cost of today’s trims and exits</h3>${rows.length?`<table>${head}${rows.join("")}</table><p><b>Estimated cost ${inr(cost)}</b>: extra tax ${inr(tax)}, sale charges ${inr(charges)}, reinvesting ${inr(buy)}.</p>`:`<p class="d">No trim or exit today.</p>`}
  <h4>Check a sale</h4><div class="row"><label>Stock<select onchange="bcSet('s',this.value)">${names.map(s=>`<option ${s===P.s?"selected":""}>${esc(s)}</option>`).join("")}</select></label><label>Shares (you hold ${by[P.s]})<input type="number" min="0" value="${q||""}" onchange="bcSet('q',this.value)"></label></div>
  ${one?`<table>${head}${one.html}</table>${one.x?`<p class="d">Extra tax ${inr(Math.max(0,taxOf(b.st+one.x.st,b.lt+one.x.lt)-taxOf(b.st,b.lt)))}, charges ${inr(one.x.charges)}.</p>`:""}`:""}
  <p class="k">Demat shares are sold oldest first (FIFO), so you cannot choose which lot goes.${skip.length?` Left out, no price: ${esc(skip.join(", "))}.`:""} Estimate only; brokerage, slippage and surcharge are excluded. Confirm with your tax adviser.</p></div>`;
 }
 window.bcSet=(k,v)=>{P[k]=k==="q"?Math.floor(+v||0):v;const e=$("bccard");if(e)e.outerHTML=card()};
 window.bcPure={sale,taxOf};
 const prev=window.mx2Extra;
 window.mx2Extra=secs=>{if(prev)prev(secs);try{if(secs.Actions&&H.length)secs.Actions.insertAdjacentHTML("beforeend",card())}catch(e){console.error(e)}};
 setInterval(()=>{const app=$("app");if(!app||typeof D==="undefined"||!D?.updated)return;
  let e=$("bcfresh");if(!e){e=document.createElement("p");e.id="bcfresh";e.className="k";app.before(e)}
  const days=Math.floor((Date.now()-Date.parse(D.updated))/864e5),t=`Scores, ratios and returns use the data file of ${D.updated.slice(0,10)}${days>3?` (${days} days old: stale)`:""}. Live prices are dated separately.`;
  if(e.textContent!==t)e.textContent=t},3000);
})();
// Phone fix: let wide tables scroll inside their card instead of stretching the page.
document.head.insertAdjacentHTML("beforeend","<style>#mx2,#mx2 *:not(table,thead,tbody,tr,td,th,svg,svg *){min-width:0}#mx2 .card{overflow-x:auto;max-width:100%}</style>");
