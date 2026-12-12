// v52: Finder. Your own screening rules and score weights, a market check, and an action plan (new entry, top up, hold, reduce).
(()=>{
const DEF={w:{q:25,g:25,s:15,v:20,m:15},r:{mc:1000,tov:5,sc:60,pe:"",roe:"",de:"",pg:"",r6m:"",off:"",trend:"1"}};
const clone=o=>JSON.parse(JSON.stringify(o));
let C=clone(DEF),SAVED={},LIVE={},NIF=null,D=null,DD=null,P=null,busy=false;
try{Object.assign(C,JSON.parse(localStorage.getItem("dl_finder"))||{});SAVED=JSON.parse(localStorage.getItem("dl_finder_sets"))||{}}catch(e){}
const keep=()=>{try{localStorage.setItem("dl_finder",JSON.stringify(C));localStorage.setItem("dl_finder_sets",JSON.stringify(SAVED))}catch(e){}};
const json=async u=>{const r=await fetch(u);if(!r.ok)throw 0;return r.json()};
const load=()=>P||(P=Promise.all([DLResearch.load(),DLDetails.unpack("/dd.bin"),DLPlan.load(),json("/api/nifty").catch(()=>null)]).then(([a,b,_,n])=>{D=a;DD=b;NIF=n;if(!D||!DD||!DD.rows)P=null}).catch(()=>{P=null}));
const day=s=>{const r=DD.rows[s];if(!r)return{};const o={};DD.cols.forEach((c,i)=>o[c]=r[i]);return o};
// Market check: Nifty against its 200-day average, and the share of stocks above theirs.
function market(){
 const c=NIF?NIF.c.filter(x=>x!=null):[],avg=c.length>=200?c.slice(-200).reduce((a,b)=>a+b,0)/200:null;
 const k=DD.cols.indexOf("a200"),all=Object.values(DD.rows).map(r=>r[k]).filter(x=>x!=null),br=all.length?all.filter(x=>x==1).length/all.length*100:null;
 const up=avg?c.at(-1)>avg:null;
 const state=up==null||br==null?"Unknown":up&&br>=50?"Healthy":!up&&br<40?"Weak":"Mixed";
 return{state,br,gap:avg?(c.at(-1)/avg-1)*100:null,size:state==="Healthy"?1:state==="Weak"?0.33:0.5};
}
const score=x=>{let t=0,w=0;for(const k in C.w)if(x[k]!=null&&C.w[k]>0){t+=x[k]*C.w[k];w+=+C.w[k]}return w?t/w:null};
function screen(){
 const r=C.r,num=v=>v===""||v==null?null:+v,out=[];
 for(const x of D.all){
  if(x.ver==="NA"||x.ver==="AVOID")continue;
  const d=day(x.sym),sc=score(x),off=d.hi52&&d.px?(1-d.px/d.hi52)*100:null;
  const min=[[x.mc,r.mc],[x.tov,r.tov],[sc,r.sc],[x.roe,r.roe],[x.pg,r.pg],[d.r6m,r.r6m]];
  const max=[[x.pe,r.pe],[x.de,r.de],[off,r.off]];
  if(min.some(([v,l])=>num(l)!=null&&!(v!=null&&v>=num(l))))continue;
  if(max.some(([v,l])=>num(l)!=null&&!(v!=null&&v<=num(l))))continue;
  if(r.trend==="1"&&d.a200!=1)continue;
  out.push({x,d,sc,off});
 }
 return out.sort((a,b)=>b.sc-a.sc);
}
window.fdSet=(g,k,v)=>{C[g][k]=v;keep();render()};
window.fdReset=()=>{C=clone(DEF);keep();render()};
window.fdSave=()=>{const n=$("fdname").value.trim();if(n){SAVED[n]=clone(C);keep();render()}};
window.fdUse=n=>{if(SAVED[n]){C=clone(SAVED[n]);keep();render()}};
window.fdLive=async()=>{if(busy)return;busy=true;render();for(const{x}of screen().slice(0,20))try{const j=await json("/api/stock/"+encodeURIComponent(x.sym));LIVE[x.sym]=j.price}catch(e){}busy=false;render()};
window.fdCsv=()=>{const rows=[["symbol","score","price","pe","roe","6m_return"],...screen().slice(0,200).map(({x,d,sc})=>[x.sym,Math.round(sc),d.px,x.pe??"",x.roe??"",d.r6m??""])];const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([rows.map(r=>r.join(",")).join("\n")],{type:"text/csv"}));a.download="dalallens-finder.csv";a.click()};
function view(){
 if(!D||!DD||!DD.rows){load().then(()=>{if(D&&DD&&tab==="Finder")render()});return`<div class="card">Loading… (needs the research data from the nightly update)</div>`}
 const mk=market(),L=screen(),mine=DLPlan.lots(),held=new Set(mine.map(l=>l.s));
 const n=(v,d=0)=>v==null?"n/a":f(v,d);
 const P2=mine.map(l=>DLPlan.plan(l.s)).filter(Boolean),pick=re=>P2.filter(p=>re.test(p.act));
 const line=(t,a)=>`<h4>${t}</h4>${a.length?a.map(p=>`<p class="d"><b>${esc(p.sym)}</b>: ${p.act}. ${p.why}</p>`).join(""):'<p class="k">None today.</p>'}`;
 const seen=new Set(),fresh=L.filter(({x})=>!held.has(x.sym)&&!seen.has(x.secName)&&seen.add(x.secName)).slice(0,5);
 const inp=(g,k,t)=>`<label>${t}<input type="number" style="width:90px" value="${esc(String(C[g][k]??""))}" onchange="fdSet('${g}','${k}',this.value)"></label>`;
 return`<div class="card"><h3>Market check: ${mk.state}</h3><p class="d">Nifty is ${n(mk.gap,1)}% from its 200-day average; ${n(mk.br)}% of stocks are above theirs. Suggested buy size: ${mk.size===1?"full":mk.size===0.5?"half":"one third"} of your usual amount.</p></div>
 <div class="card"><h3>Your action plan</h3>${line("Top up",pick(/^ADD/))}${line("Reduce or exit",pick(/^(EXIT|REDUCE|TRIM|BOOK)/))}${line("Hold",pick(/^HOLD/))}
 <h4>New entries to research (one per sector)</h4>${fresh.length?fresh.map(({x,d,sc})=>`<p class="d"><b>${esc(x.sym)}</b> (${esc(x.secName)}) score ${n(sc)} · first buy up to ${d.px?Math.floor(BUD*mk.size/3/d.px):0} shares near ₹${n(d.px,1)}</p>`).join(""):'<p class="k">Nothing passes your rules.</p>'}<p class="k">Top-up quantities are before the market size adjustment. Check the live price first.</p></div>
 <div class="card"><h3>Your rules</h3><div class="row">${inp("r","sc","Min score")}${inp("r","mc","Min market cap ₹cr")}${inp("r","tov","Min traded ₹cr a day")}${inp("r","pe","Max P/E")}${inp("r","roe","Min ROE %")}${inp("r","de","Max debt/equity")}${inp("r","pg","Min profit growth %")}${inp("r","r6m","Min 6M return %")}${inp("r","off","Max % below 52W high")}<label>Trend<select onchange="fdSet('r','trend',this.value)"><option value="1" ${C.r.trend==="1"?"selected":""}>Above 200-day only</option><option value="0" ${C.r.trend==="0"?"selected":""}>Any</option></select></label></div>
 <h4>Score weights</h4><div class="row">${inp("w","q","Quality")}${inp("w","g","Growth")}${inp("w","s","Safety")}${inp("w","v","Value")}${inp("w","m","Momentum")}</div>
 <div class="row"><label>Save as<input id="fdname" style="width:130px"></label><button class="chip" onclick="fdSave()">Save</button>${Object.keys(SAVED).map((k,i)=>`<button class="chip" data-n="${esc(k)}" onclick="fdUse(this.dataset.n)">${esc(k)}</button>`).join("")}<button class="chip" onclick="fdReset()">Reset</button></div></div>
 <div class="card tw"><h3>${L.length} stocks match</h3><button class="chip" onclick="fdLive()">${busy?"Checking…":"Check prices for top 20"}</button> <button class="chip" onclick="fdCsv()">Export CSV</button><table><tr><th>Stock</th><th>Score</th><th>Last close</th><th>Latest</th><th>P/E</th><th>ROE %</th><th>6M %</th><th>Below high %</th></tr>${L.slice(0,40).map(({x,d,sc,off})=>`<tr class="r" data-s="${esc(x.sym)}" onclick="openStock(this.dataset.s)"><td><b>${esc(x.sym)}</b>${held.has(x.sym)?" ★":""}</td><td>${n(sc)}</td><td>${n(d.px,1)}</td><td>${n(LIVE[x.sym],1)}</td><td>${n(x.pe,1)}</td><td>${n(x.roe,1)}</td><td>${n(d.r6m,1)}</td><td>${n(off,1)}</td></tr>`).join("")}</table></div>`;
}
TABV.Finder=view;ICON.Finder="🎯";
if(!EXTRA.includes("Finder"))EXTRA.unshift("Finder");
if(!TABS.includes("Finder"))TABS.push("Finder");
nav();
})();
