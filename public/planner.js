// Plan tab: portfolio health check, goal and SIP planner, and a rebalance / new-money allocator.
// Rules of thumb and simple maths from your own holdings. Educational, not advice.
(function(g){
const r0=n=>Math.round(n);
// ---- pure maths (also used by the tests) ----
function sip(o){ // goal in today's money -> monthly SIP needed. o:{goal,years,rate,infl,lump,stepUp}
 const n=Math.round(o.years*12),m=Math.pow(1+o.rate/100,1/12)-1,fvGoal=o.goal*Math.pow(1+(o.infl||0)/100,o.years),su=(o.stepUp||0)/100;
 const fv=s=>{let v=(o.lump||0)*Math.pow(1+m,n),c=s;for(let i=1;i<=n;i++){v=(v+c)*(1+m);if(i%12===0)c*=1+su}return v};
 if(fv(0)>=fvGoal)return{monthly:0,fvGoal,invested:o.lump||0,end:fv(0),n};
 let lo=0,hi=fvGoal;for(let k=0;k<60;k++){const mid=(lo+hi)/2;fv(mid)<fvGoal?lo=mid:hi=mid}
 const s=Math.ceil(hi);let inv=o.lump||0,c=s;for(let i=1;i<=n;i++){inv+=c;if(i%12===0)c*=1+su}
 return{monthly:s,fvGoal,invested:inv,end:fv(s),n}}
function health(rows){ // rows [{s,val,sector}]
 const tot=rows.reduce((a,x)=>a+x.val,0);if(!(tot>0))return null;
 const w=rows.map(x=>({...x,w:x.val/tot*100})).sort((a,b)=>b.w-a.w),sec={};w.forEach(x=>{const k=x.sector||"Unknown";sec[k]=(sec[k]||0)+x.w});
 const secs=Object.entries(sec).map(([n,v])=>({n,w:v})).sort((a,b)=>b.w-a.w),top5=w.slice(0,5).reduce((a,x)=>a+x.w,0),hhi=w.reduce((a,x)=>a+(x.w/100)**2,0);
 const checks=[
  {t:"10 or more stocks",ok:w.length>=10,note:w.length+" stocks"},
  {t:"No single stock above 15%",ok:w[0].w<=15,note:"Largest: "+w[0].s+" "+w[0].w.toFixed(1)+"%"},
  {t:"Top 5 stocks together at most 60%",ok:top5<=60,note:"Top 5: "+top5.toFixed(0)+"%"},
  {t:"At least 5 sectors",ok:secs.filter(x=>x.n!=="Unknown").length>=5,note:secs.length+" sectors"},
  {t:"No sector above 30%",ok:secs[0].w<=30,note:"Largest: "+secs[0].n+" "+secs[0].w.toFixed(0)+"%"}];
 return{total:tot,w,secs,top5,effN:1/hhi,checks,score:checks.filter(c=>c.ok).length}}
// target: "equal" | "current". mode: "buy" (only add new money) | "full" (sells allowed).
function rebalance(rows,o){ // rows [{s,val,price}]
 const tot=rows.reduce((a,x)=>a+x.val,0),nt=tot+(o.money||0),n=rows.length;
 const tw=rows.map(x=>o.target==="current"?x.val/tot:1/n),tv=tw.map(w=>w*nt),gap=rows.map((x,i)=>tv[i]-x.val);
 let amt;
 if(o.mode==="full")amt=gap.slice();
 else{const pos=gap.map(v=>Math.max(0,v)),S=pos.reduce((a,v)=>a+v,0),m=o.money||0;
  amt=S>0?pos.map(v=>v*Math.min(1,m/S)):gap.map(()=>0);
  if(S>0&&m>S){const extra=m-S;amt=amt.map((v,i)=>v+extra*tw[i])}else if(S===0&&m>0)amt=tw.map(w=>w*m)}
 const out=rows.map((x,i)=>{const sh=Math.trunc(amt[i]/x.price);return{s:x.s,cur:x.val/tot*100,tgt:tw[i]*100,shares:sh,amount:sh*x.price}});
 const spent=out.reduce((a,x)=>a+x.amount,0);return{rows:out,leftover:(o.money||0)-spent,total:tot}}
g.DLPlan=Object.assign(g.DLPlan||{},{sip,health,rebalance});
if(typeof document==="undefined"||typeof TABS==="undefined")return;
// ---- tab ----
if(!TABS.includes("Plan"))TABS.push("Plan");ICON["Plan"]="🧭";
const esc=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c])),inr=n=>"₹"+Math.round(n).toLocaleString("en-IN");
let P={rows:null,busy:false,err:""};
const sv=()=>{try{return JSON.parse(localStorage.getItem("dl_plan"))||{}}catch(e){return{}}},put=o=>{try{localStorage.setItem("dl_plan",JSON.stringify({...sv(),...o}))}catch(e){}};
async function load(){
 P.busy=true;P.err="";
 try{const hs=(typeof H!=="undefined"?H:[]).filter(h=>h.q>0);
  const [u,l]=await Promise.all([fetch("universe.json").then(r=>r.json()).catch(()=>[]),hs.length?fetch("/api/ltp?symbols="+encodeURIComponent(hs.map(h=>h.s).join(","))).then(r=>r.json()).catch(()=>({})):{}]);
  const sec=Object.fromEntries(u.map(x=>[x.symbol,x.sector])),q=(l&&l.quotes)||{};
  P.rows=hs.map(h=>{const price=q[h.s]&&q[h.s].price>0?q[h.s].price:h.a;return{s:h.s,price,val:h.q*price,sector:sec[h.s]||""}});
  if(hs.length&&!Object.keys(q).length)P.err="Live prices could not be loaded, so your buy prices are used."}
 catch(e){P.err="Could not load your holdings data."}
 P.busy=false;if(tab==="Plan")render()}
function page(){
 const s=sv(),h=P.rows&&P.rows.length?health(P.rows):null;
 const hc=h?`<p class="d">Portfolio value ${inr(h.total)} across ${h.w.length} stocks. Effective number of stocks ${h.effN.toFixed(1)} (a measure of real diversification).</p>`+h.checks.map(c=>`<p style="margin:6px 0">${c.ok?"✅":"⚠️"} ${esc(c.t)} <span class="d">· ${esc(c.note)}</span></p>`).join("")+
  `<p><b>Score ${h.score} of ${h.checks.length}.</b> <span class="d">These are common rules of thumb, not requirements.</span></p><p class="d">By sector: ${h.secs.slice(0,6).map(x=>esc(x.n)+" "+x.w.toFixed(0)+"%").join(", ")}</p>`
  :`<p class="d">${P.busy?"Loading your holdings…":"Add holdings in Portfolio to see your health check."}</p>`;
 return`<div class="card"><h3 style="margin:0">Plan</h3><p class="d">Three tools to build and keep a portfolio: a health check, a goal planner and a rebalancer. Educational, not advice.</p>${P.err?`<p class="dn">${esc(P.err)}</p>`:""}</div>
 <div class="card"><h3>1. Portfolio health check</h3>${hc}</div>
 <div class="card"><h3>2. Goal and SIP planner</h3><div class="row" style="flex-wrap:wrap;gap:8px">
 <label>Goal today (₹)<br><input id="pg" type="number" value="${s.goal||5000000}"></label><label>Years<br><input id="py" type="number" value="${s.years||15}"></label>
 <label>Expected return %<br><input id="pr" type="number" step="0.5" value="${s.rate||12}"></label><label>Inflation %<br><input id="pi" type="number" step="0.5" value="${s.infl||6}"></label>
 <label>Lump sum now (₹)<br><input id="pl" type="number" value="${s.lump||0}"></label><label>Yearly SIP increase %<br><input id="ps" type="number" value="${s.step||10}"></label></div>
 <p><button class="btn" id="pc">Calculate</button></p><div id="po"></div></div>
 <div class="card"><h3>3. Rebalance or invest new money</h3><div class="row" style="flex-wrap:wrap;gap:8px">
 <label>New money (₹)<br><input id="pm" type="number" value="${s.money||50000}"></label><label>Target mix<br><select id="pt"><option value="current">Keep my current mix</option><option value="equal">Equal weight</option></select></label>
 <label>Method<br><select id="pd"><option value="buy">Only buy (no selling)</option><option value="full">Full rebalance (may sell)</option></select></label></div>
 <p><button class="btn" id="pb">Show plan</button></p><div id="pw"></div></div>`}
function bind(){
 const v=i=>+document.getElementById(i).value;
 document.getElementById("pc").onclick=()=>{
  const o={goal:v("pg"),years:v("py"),rate:v("pr"),infl:v("pi"),lump:v("pl"),stepUp:v("ps")};
  if(!(o.goal>0&&o.years>0&&o.rate>-50)){document.getElementById("po").innerHTML='<p class="dn">Enter a goal, years and a return.</p>';return}
  put({goal:o.goal,years:o.years,rate:o.rate,infl:o.infl,lump:o.lump,step:o.stepUp});
  const rs=[o.rate-3,o.rate,o.rate+3].filter(x=>x>0).map(x=>({r:x,...sip({...o,rate:x})}));
  document.getElementById("po").innerHTML=`<p class="d">Your goal of ${inr(o.goal)} today needs about <b>${inr(rs[0]?sip({...o}).fvGoal:0)}</b> in ${o.years} years at ${o.infl}% inflation.</p><table style="width:100%"><tr><th align="left">If returns are</th><th align="right">Monthly SIP</th><th align="right">You invest</th></tr>`+
   rs.map(x=>`<tr><td>${x.r}% a year</td><td align="right"><b>${inr(x.monthly)}</b></td><td align="right">${inr(x.invested)}</td></tr>`).join("")+`</table><p class="d">SIP starts at the amount shown and rises ${o.stepUp}% every year. Markets do not return a steady rate, so treat the lower row as a safety margin.</p>`};
 document.getElementById("pb").onclick=()=>{
  if(!P.rows||!P.rows.length){document.getElementById("pw").innerHTML='<p class="d">Add holdings in Portfolio first.</p>';return}
  const o={money:v("pm"),target:document.getElementById("pt").value,mode:document.getElementById("pd").value};put({money:o.money});
  const r=rebalance(P.rows.filter(x=>x.price>0),o);
  document.getElementById("pw").innerHTML=`<table style="width:100%"><tr><th align="left">Stock</th><th align="right">Now</th><th align="right">Target</th><th align="right">Action</th></tr>`+
   r.rows.map(x=>`<tr><td>${esc(x.s)}</td><td align="right">${x.cur.toFixed(1)}%</td><td align="right">${x.tgt.toFixed(1)}%</td><td align="right">${x.shares>0?`<span class="up">Buy ${x.shares}</span>`:x.shares<0?`<span class="dn">Sell ${-x.shares}</span>`:"Hold"}${x.shares&&window.DLBasket?` <button class="chip" onclick="DLBasket.add({sym:'${esc(x.s)}',side:'${x.shares>0?"BUY":"SELL"}',qty:${Math.abs(x.shares)},price:${(P.rows.find(z=>z.s===x.s)||{}).price||0},type:'LIMIT',src:'Plan rebalance'});this.textContent='In basket ✓'">＋ Basket</button>`:""}</td></tr>`).join("")+
   `</table><p class="d">Whole shares only. Unused cash about ${inr(Math.max(0,r.leftover))}. Prices are live or your buy price. Taxes and charges are not included.</p>`};
}
const r1=render;render=function(){if(tab==="Plan"){nav();$("app").innerHTML=page();bind();if(!P.rows&&!P.busy)load();return}r1()};
})(globalThis);
