// v49: "Your next step" at the top of every stock page, and a "My plan" tab sorting holdings by horizon.
// Fixed rules on the research score (fs.bin), daily prices (dd.bin) and your holdings. Not investment advice.
(()=>{
let FSD=null,DD=null,P=null;
const load=()=>P||(P=Promise.all([DLResearch.load(),DLDetails.unpack("/dd.bin")]).then(([a,b])=>{
  FSD=a;if(b&&b.rows){DD=b}}).catch(()=>{P=null}));
const day=s=>{const r=DD&&DD.rows[s];if(!r)return{};const o={};DD.cols.forEach((c,i)=>o[c]=r[i]);return o};
const lots=()=>{const m={};for(const h of H){const o=m[h.s]||(m[h.s]={s:h.s,q:0,a:0});o.a=(o.a*o.q+h.a*h.q)/(o.q+h.q);o.q+=h.q}return Object.values(m)};
function plan(sym){
 const x=window.dlFS(sym),d=day(sym),p=d.px,all=lots(),h=all.find(l=>l.s===sym);
 if(!x||!p)return null;
 const total=all.reduce((t,l)=>t+l.q*(day(l.s).px||l.a),0);
 const w=h&&total?h.q*p/total*100:0, gain=h?(p/h.a-1)*100:null;
 const up=d.a200===1||d.a200===true, weak=x.ver==="AVOID"||x.ver==="WEAK", good=x.ver==="BUY"||x.ver==="ACC";
 const room=total?Math.max(0,total*CAP/100-(h?h.q*p:0)):BUD;
 const n=Math.floor(Math.min(BUD,room||0)/p);
 const bucket=x.ver==="NA"?"Not rated":weak?"Exit / avoid":x.hl>=68?"Long term":x.hm>=68?"Medium term":x.hs>=68?"Short term":"Watch only";
 let act,why,cls="";
 if(x.ver==="NA"){act=h?"HOLD: check results yourself":"NO CALL";why="Company statements are not saved, so it cannot be judged."}
 else if(h){
  if(weak&&!up){const q=x.ver==="AVOID"?h.q:Math.ceil(h.q/2);act=`${q===h.q?"EXIT":"REDUCE"}: sell ${q}`;cls="dn";why="Weak business numbers and price below the 200-day average. Do not average down."}
  else if(w>CAP&&all.length>1){const q=Math.min(h.q,Math.ceil((h.q*p-total*CAP/100)/p));act=`TRIM: sell ${q}`;cls="wn";why=`It is ${f(w,1)}% of your portfolio, above your ${CAP}% limit.`}
  else if(weak){act="HOLD, do not add";cls="wn";why="Company numbers are weak. Sell half if price falls below the 200-day average."}
  else if(d.rsi>=72&&gain>=20&&bucket!=="Long term"){act=`BOOK PART: sell ${Math.ceil(h.q/4)}`;cls="wn";why="It has run up fast after a good gain and is not a long-term grade stock."}
  else if(good&&up&&n>0){act=`ADD up to ${n}`;cls="up";why=x.ver==="ACC"||d.rsi>70?"Good company. Buy in parts on dips, not all at once.":"Strong numbers and healthy trend. Buy in 2 to 3 parts."}
  else{act="HOLD";why=x.ver==="WATCH"?"Good business, but wait for the trend or valuation to improve before adding.":"No strong reason to add or sell."}
 }else{
  if(good&&n>0){act=`BUY in parts: up to ${n}`;cls="up";why="Start with one third; add on dips."}
  else if(x.ver==="WATCH"){act="WAIT";cls="wn";why="Good business; wait for price above the 200-day average or a cheaper level."}
  else if(weak){act="DO NOT BUY";cls="dn";why="Weak numbers or risk flags."}
  else{act="WAIT";why=good?"Already at your size limit or budget too small for one share.":"Nothing strong enough to buy now."}
 }
 return{sym,x,h,p,w,gain,bucket,act,why,cls,up};
}
const rd=v=>v==null?"n/a":v>=68?"Favourable":v>=50?"Neutral":"Unfavourable";
function card(sym){
 const r=plan(sym);
 if(!r)return`<div class="card" id="mycard"><h3>Your next step</h3><p class="d">${DD&&FSD?"No score or price for this stock yet.":"Loading, or research data is not built yet."}</p></div>`;
 return`<div class="card" id="mycard"><h3>Your next step</h3><div style="font-size:20px;font-weight:700" class="${r.cls}">${r.act}</div><p class="d">${r.why}</p>
 <p><b>Best fit: ${r.bucket}</b> <span class="k">· Short: ${rd(r.x.hs)} · Medium: ${rd(r.x.hm)} · Long: ${rd(r.x.hl)}</span></p>
 <p class="k">${r.h?`You hold ${f(r.h.q)} @ ₹${f(r.h.a,1)} · now ₹${f(r.p,1)} (${f(r.gain,1)}%) · ${f(r.w,1)}% of portfolio`:`Not in your portfolio · price ₹${f(r.p,1)}`} · Last close. Fixed rules, not advice.</p></div>`;
}
window.DLPlan={plan,load,lots};
const dr0=spDraw;
spDraw=function(){
 dr0();const k=SP.sym,e=$("spc");
 if(e&&!$("mycard"))e.insertAdjacentHTML("beforebegin",card(k));
 load().then(()=>{const el=$("mycard");if(el&&SP&&SP.sym===k)el.outerHTML=card(k)});
};
function view(){
 if(!H.length)return`<div class="card">Import your holdings in the Portfolio tab first.</div>`;
 if(!DD||!FSD){load().then(()=>{if(tab==="My plan"&&DD&&FSD)render()});return`<div class="card">Loading… (needs the research data from the nightly update)</div>`}
 const R=lots().map(l=>plan(l.s)||{sym:l.s,bucket:"Not rated",act:"No data",why:"",w:0});
 return["Long term","Medium term","Short term","Watch only","Exit / avoid","Not rated"].map(b=>{
  const g=R.filter(r=>r.bucket===b).sort((a,c)=>c.w-a.w);
  return g.length?`<div class="card tw"><h3>${b} · ${f(g.reduce((t,r)=>t+r.w,0),0)}% of portfolio</h3><table><tr><th>Stock</th><th>Next step</th><th>Why</th></tr>${g.map(r=>`<tr class="r" data-s="${esc(r.sym)}" onclick="openStock(this.dataset.s)"><td><b>${esc(r.sym)}</b></td><td class="${r.cls||""}"><b>${r.act}</b></td><td class="k" style="white-space:normal">${r.why}</td></tr>`).join("")}</table></div>`:""}).join("");
}
TABV["My plan"]=view;ICON["My plan"]="🧭";
if(!EXTRA.includes("My plan"))EXTRA.unshift("My plan");
if(!TABS.includes("My plan"))TABS.push("My plan");
nav();
})();
