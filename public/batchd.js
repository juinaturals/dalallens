// Batch C: cash-flow valuation with sensitivity ranges, and a tax-aware sell planner.
// Pure maths first (BatchD.*), tested in Node by test/test_batchd.mjs. The card at the bottom uses the portal's data.
// Estimates only: rates, growth and discount rates are assumptions the user can change. Not investment advice.
(()=>{
 const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));

 // ---------- 1. Cash-flow valuation (per share) ----------
 // fcf0: latest free cash flow per share. g: growth for 5 years. gT: long-run growth. r: discount rate.
 function dcf({fcf0,g,gT=0.05,r=0.12,years=5}){
  if(!(r>gT)||!isFinite(fcf0))return null;
  let pv=0,f=fcf0;
  for(let t=1;t<=years;t++){f*=1+g;pv+=f/Math.pow(1+r,t)}
  const tv=f*(1+gT)/(r-gT);
  return pv+tv/Math.pow(1+r,years);
 }
 // Low, base and high: growth ±5 points and discount rate ±2 points, taken together (low = slow growth and high discount)
 function valuationRange({fcf0,g,gT=0.05,r=0.12}){
  const gg=clamp(g,-0.10,0.25);
  const base=dcf({fcf0,g:gg,gT,r}),low=dcf({fcf0,g:clamp(gg-0.05,-0.15,0.25),gT,r:r+0.02}),high=dcf({fcf0,g:clamp(gg+0.05,-0.15,0.25),gT,r:r-0.02});
  if(base==null||low==null||high==null)return null;
  return{low:Math.min(low,base,high),base,high:Math.max(low,base,high),g:gg,gT,r};
 }
 // Robust growth: median of year-on-year changes. Returns null when the history is too short or erratic
 // (a sign change, or a single year moving more than 100%), so the card falls back to an assumption instead of a noisy number.
 function robustGrowth(values){
  const v=(values||[]).filter(x=>isFinite(x));
  if(v.length<3)return null;
  const yoy=[];
  for(let i=1;i<v.length;i++){if(v[i-1]<=0||v[i]<=0)return null;yoy.push(v[i]/v[i-1]-1)}
  if(yoy.some(x=>Math.abs(x)>1))return null;
  const s=[...yoy].sort((a,b)=>a-b),m=s.length%2?s[(s.length-1)/2]:(s[s.length/2-1]+s[s.length/2])/2;
  return m;
 }
 // Growth from history: compound growth between the first and last positive year of free cash flow (oldest first)
 function historicGrowth(values){
  const v=(values||[]).filter(x=>isFinite(x)&&x>0);
  if(v.length<3)return null;
  return Math.pow(v.at(-1)/v[0],1/(v.length-1))-1;
 }

 // ---------- 2. Tax-aware sale ----------
 // lots: [{q,p,d}] with d in ms. rates: {st,lt,exemption,cess} in percent (as in dlTax.settings()). now: ms.
 function taxOfTotals(st,lt,rates){
  let s=st,l=lt;
  if(s<0&&l>0){const off=Math.min(-s,l);l-=off;s+=off}   // short-term loss offsets long-term gains
  const tax=(Math.max(0,s)*rates.st+Math.max(0,l-rates.exemption)*rates.lt)/100;
  return tax*(1+(rates.cess||0)/100);
 }
 const isLT=(d,now)=>(now-d)/864e5>365;
 function sellFIFO(lots,qty,price,now,rates,booked={st:0,lt:0}){
  const order=[...lots].sort((a,b)=>a.d-b.d);
  let left=qty,st=0,lt=0;const pick=[];
  for(const l of order){const n=Math.min(left,l.q);if(n<=0)break;left-=n;pick.push({d:l.d,p:l.p,n});const g=n*(price-l.p);isLT(l.d,now)?lt+=g:st+=g}
  return{picks:pick,tax:taxOfTotals(booked.st+st,booked.lt+lt,rates)-taxOfTotals(booked.st,booked.lt,rates),gain:st+lt,unfilled:left};
 }
 // Greedy: repeatedly take units from the lot that adds the least tax per unit at that point. Exact for small sets in practice.
 function sellTaxAware(lots,qty,price,now,rates,booked={st:0,lt:0}){
  const left=lots.map(l=>({...l,rem:l.q}));
  let need=qty,st=0,lt=0;const pick=new Map();
  while(need>1e-9){
   let best=null;
   for(const l of left){
    if(l.rem<=1e-9)continue;
    const n=Math.min(need,l.rem),g=n*(price-l.p);
    const s2=st+(isLT(l.d,now)?0:g),l2=lt+(isLT(l.d,now)?g:0);
    const cost=(taxOfTotals(booked.st+s2,booked.lt+l2,rates)-taxOfTotals(booked.st+st,booked.lt+lt,rates))/n;
    if(!best||cost<best.cost-1e-12)best={l,n,cost,g};
   }
   if(!best)break;
   best.l.rem-=best.n;need-=best.n;pick.set(best.l,(pick.get(best.l)||0)+best.n);
   if(isLT(best.l.d,now))lt+=best.n*(price-best.l.p);else st+=best.n*(price-best.l.p);
  }
  const picks=[...pick.entries()].map(([l,n])=>({d:l.d,p:l.p,n}));
  return{picks,tax:taxOfTotals(booked.st+st,booked.lt+lt,rates)-taxOfTotals(booked.st,booked.lt,rates),gain:st+lt,unfilled:need};
 }
 // The planner never does worse than first-in-first-out: if the greedy pick is not better, FIFO is used.
 function planSale(lots,qty,price,now,rates,booked){
  const fifo=sellFIFO(lots,qty,price,now,rates,booked),greedy=sellTaxAware(lots,qty,price,now,rates,booked);
  const aware=greedy.tax<=fifo.tax+1e-9?greedy:fifo;
  return{fifo,aware,saving:Math.max(0,fifo.tax-aware.tax),usesFIFO:aware===fifo};
 }

 window.BatchD={dcf,valuationRange,historicGrowth,robustGrowth,taxOfTotals,sellFIFO,sellTaxAware,planSale};
 // ---------- 3. Cards in My Analysis (use the portal's own data) ----------
 const VAL={};   // symbol -> saved company file, or null
 const inr=x=>"₹"+Math.round(x).toLocaleString("en-IN");
 const ps=x=>x==null||!isFinite(x)?"–":Number(x).toFixed(2);
 const valSet=()=>{const v=(()=>{try{return JSON.parse(localStorage.getItem("dl_val"))||{}}catch(e){return{}}})();return{r:+v.r||12,gT:+v.gT||5}};
 async function loadCo(sym){
  if(VAL[sym]!==undefined)return;VAL[sym]=null;
  try{const rec=window.DLDetails?await DLDetails.unpack("/dq/"+encodeURIComponent(sym)+".bin"):null;VAL[sym]=rec||{none:1}}catch(e){VAL[sym]={err:1}}
  if(typeof render==="function"&&typeof tab!=="undefined"&&tab==="My Analysis")render();
 }
 function valueRow(h,price){
  const co=VAL[h.s];
  if(co===undefined){loadCo(h.s);return`<tr><td style="text-align:left">${esc(h.s)}</td><td colspan="6" class="k">loading company file…</td></tr>`}
  const na=msg=>`<tr><td style="text-align:left">${esc(h.s)}</td><td colspan="6" class="k">${msg}</td></tr>`;
  if(!co||co.none||co.err)return na("No saved company file yet. It appears after the quarterly update.");
  // Free cash flow: yearly series (crore) if saved, otherwise the latest single figure from the company info (rupees)
  const fcfA=co.annual&&co.annual.cashflow&&co.annual.cashflow.freeCashFlow;
  let yrs=[],vals=[],latestRs;
  if(fcfA&&Object.keys(fcfA).length){yrs=Object.keys(fcfA).sort();vals=yrs.map(y=>fcfA[y]);latestRs=vals.at(-1)*1e7}
  else if(co.info&&co.info.freeCashflow!=null){latestRs=co.info.freeCashflow}
  if(latestRs==null)return na("Free cash flow not saved for this stock.");
  // Shares: stated count, otherwise market value divided by price
  const I=co.info||{},shares=I.sharesOutstanding||(I.marketCap&&price>0?I.marketCap/price:null)||(I.netIncomeToCommon&&I.trailingEps>0?I.netIncomeToCommon/I.trailingEps:null)||(I.totalRevenue&&I.revenuePerShare>0?I.totalRevenue/I.revenuePerShare:null);
  if(!shares)return na("Share count not saved for this stock, so no per-share value.");
  if(!(latestRs>0))return na("Free cash flow is negative in the latest year, so a cash-flow valuation is not meaningful here.");
  const hist=vals.length>=3?robustGrowth(vals):null,g=hist!=null?Math.max(-0.10,Math.min(0.25,hist)):0.08,st=valSet();
  const noisy=vals.length>=3&&hist==null;
  const fcf0=latestRs/shares,v=valuationRange({fcf0,g,gT:st.gT/100,r:st.r/100});
  if(!v)return na("Discount rate must be above long-run growth.");
  const up=price>0?(v.base/price-1)*100:null;
  return`<tr><td style="text-align:left"><b>${esc(h.s)}</b><div class="k">${hist!=null?`growth ${ps(g*100)}% a year${hist!==g?" (capped; history says "+ps(hist*100)+"%)":" (median of yearly changes)"}, from ${yrs.length} years`:(noisy?"growth assumed 8%: the yearly cash flow is too erratic to trust":"growth assumed 8% (not enough history)")}</div></td><td>${inr(price)}</td><td>₹${ps(v.low)}</td><td><b>₹${ps(v.base)}</b></td><td>₹${ps(v.high)}</td><td class="${up==null?"":up>=0?"up":"dn"}">${up==null?"–":(up>=0?"+":"")+ps(up)+"%"}</td><td>${I.targetMeanPrice?"₹"+ps(I.targetMeanPrice):"–"}</td></tr>`;
 }
 function valueCard(){
  const st=valSet(),hs=[...new Map(H.map(h=>[h.s,h])).values()].sort((a,b)=>(b.q*(get(a.s)?.price||a.a))-(a.q*(get(b.s)?.price||b.a))).slice(0,12);
  if(!hs.length)return"";
  const rows=hs.map(h=>valueRow(h,get(h.s)?.price||h.a)).join("");
  return`<div class="card" id="valcard"><h3>Valuation range from cash flow</h3>
   <p class="d">Per share: a low, base and high value from each company's saved free cash flow, with five years of growth and a long-run growth rate after that. The range moves growth by 5 points and the discount rate by 2 points. These are estimates from past numbers, not forecasts.</p>
   <div class="row"><label class="k">Discount rate %<input id="val_r" type="number" step="0.5" value="${st.r}" style="width:90px" onchange="batchdSet('r',this.value)"></label><label class="k">Long-run growth %<input id="val_g" type="number" step="0.5" value="${st.gT}" style="width:90px" onchange="batchdSet('gT',this.value)"></label></div>
   <div class="tw" style="margin-top:8px"><table><tr><th style="text-align:left">Stock</th><th>Price</th><th>Low</th><th>Base</th><th>High</th><th>Base vs price</th><th>Analysts' average</th></tr>${rows}</table></div>
   <p class="k">Compare the base with the analysts' average target from the company file. Large gaps need a reason, not a shrug. Only the 12 largest holdings are shown. "Base vs price" above 0 means the base estimate is above today's price. Confirm with the company's results before acting.</p></div>`;
 }
 window.batchdSet=(k,v)=>{const o=(()=>{try{return JSON.parse(localStorage.getItem("dl_val"))||{}}catch(e){return{}}})();o[k]=+v||0;localStorage.setItem("dl_val",JSON.stringify(o));if(typeof render==="function")render()};

 // Sell planner: pick a holding and a quantity, see first-in-first-out against the tax-aware choice of lots
 const PL={s:"",q:""};
 window.planSet=(k,v)=>{PL[k]=v;if(typeof render==="function")render()};
 function plannerCard(){
  const rates=(typeof dlTax!=="undefined"&&dlTax.settings)?dlTax.settings():{st:20,lt:12.5,exemption:125000,cess:4};
  const syms=[...new Set(H.map(h=>h.s))].sort();
  let T=[];try{const x=JSON.parse(localStorage.getItem("dl_trades"));T=Array.isArray(x)?x:[]}catch(e){}
  const L=(T.length&&typeof dlTax!=="undefined"&&dlTax.ledger)?dlTax.ledger(T):{openLots:{},matches:[]};
  const form=`<div class="row"><label class="k">Stock<input list="pl_syms" value="${esc(PL.s)}" style="width:120px" onchange="planSet('s',this.value.toUpperCase())"><datalist id="pl_syms">${syms.map(s=>`<option>${esc(s)}</option>`).join("")}</datalist></label><label class="k">Quantity to sell<input type="number" min="1" value="${esc(PL.q)}" style="width:110px" onchange="planSet('q',this.value)"></label></div>`;
  if(!PL.s||!(+PL.q>0))return`<div class="card" id="plancard"><h3>Sell planner: which lots to sell</h3><p class="d">Choose the lots that cost the least tax, using your real open lots. First-in-first-out is the usual default, and this shows whether another choice pays less tax.</p>${form}</div>`;
  const lots=(L.openLots&&L.openLots[PL.s]||[]).map(l=>({q:l.q,p:l.p,d:l.d})).filter(l=>l.q>0&&l.d);
  const price=get(PL.s)?.price;
  if(!price)return`<div class="card" id="plancard"><h3>Sell planner</h3>${form}<p class="d">No price for ${esc(PL.s)} yet.</p></div>`;
  if(!lots.length)return`<div class="card" id="plancard"><h3>Sell planner</h3>${form}<p class="d">No dated lots for ${esc(PL.s)}. Import your tradebook in Portfolio so each purchase has a date.</p></div>`;
  const q=Math.min(+PL.q,lots.reduce((a,l)=>a+l.q,0));
  const now=Date.now(),fy=(()=>{const n=new Date(),from=Date.UTC(n.getMonth()>2?n.getFullYear():n.getFullYear()-1,3,1);return from})();
  const booked={st:0,lt:0};(L.matches||[]).forEach(m=>{if(m.d>=fy&&(m.term==="lt"||m.term==="st"))booked[m.term]+=m.gain});
  const pl=planSale(lots,q,price,now,rates,booked);
  const row=(name,x)=>`<tr><td style="text-align:left"><b>${name}</b></td><td>${ps(x.picks.reduce((a,p)=>a+p.n,0))}</td><td>${x.picks.map(p=>`${ps(p.n)} @ ₹${ps(p.p)} (${new Date(p.d).toISOString().slice(0,10)})`).join("<br>")||"–"}</td><td>${inr(x.tax)}</td></tr>`;
  return`<div class="card" id="plancard"><h3>Sell planner: which lots to sell</h3>${form}
   <p class="d">Selling ${ps(q)} of ${esc(PL.s)} at ₹${ps(price)}. Gains already booked this financial year are included.</p>
   <div class="tw"><table><tr><th style="text-align:left">Method</th><th>Units</th><th style="text-align:left">Lots used</th><th>Estimated tax</th></tr>${row("First-in-first-out",pl.fifo)}${row(pl.usesFIFO?"Tax-aware (same as first-in-first-out)":"Tax-aware",pl.aware)}</table></div>
   <p class="d"><b>${pl.saving>0?`Estimated saving ${inr(pl.saving)}.`:"No saving from changing lots here."}</b> Estimate only: rates come from your tax settings, and charges are not included. Confirm with a tax adviser.</p></div>`;
 }
 // Attach to My Analysis: valuation in Risk, sell planner in Actions. Chains with other cards.
 const prevExtra=window.mx2Extra;
 window.mx2Extra=(secs)=>{
  if(typeof prevExtra==="function")prevExtra(secs);
  try{
   if(secs&&secs.Actions)secs.Actions.insertAdjacentHTML("beforeend",plannerCard());
   if(secs&&secs.Risk&&typeof H!=="undefined"&&H.length)secs.Risk.insertAdjacentHTML("beforeend",valueCard());
  }catch(e){console.error(e)}
 };

})();
