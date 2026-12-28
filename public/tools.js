// Tools tab: What-if, stock search, and holdings backup/restore.
// Pure logic is exposed as window.DLKit for tests. Nothing here sends data anywhere.
(function(){
const BACKUP_KEYS=["dl_holds","dl_watch","dl_alerts","dl_thesis","dl_finder","dl_finder_sets","dl_amt","dl_bud","dl_cap","dl_inbox","dl_practice"];
const ARRAY_KEYS=["dl_holds","dl_watch","dl_alerts","dl_inbox"];
const NUM_KEYS=["dl_amt","dl_bud","dl_cap"];
const inr=n=>"₹"+Math.round(n).toLocaleString("en-IN");
const pct=n=>(Math.round(n*10)/10).toFixed(1)+"%";
const esc=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));

// ---- What-if: how the holdings value and sector mix change after one buy or sell ----
// holds: [{s,q,a}], sectors: {SYMBOL: sector}, prices: {SYMBOL: last price}, trade: {s, side:"buy"|"sell", q, price}
function whatIf(holds,sectors,prices,trade){
 const q=+trade.q,side=trade.side,s=String(trade.s||"").toUpperCase();
 if(side!=="buy"&&side!=="sell")return{ok:false,error:"Choose buy or sell."};
 if(!(q>0))return{ok:false,error:"Enter a quantity above zero."};
 const held=holds.find(h=>h.s===s);
 const px=+trade.price>0?+trade.price:(+prices[s]>0?+prices[s]:held?+held.a:0);
 if(!(px>0))return{ok:false,error:"Enter a price for "+s+"."};
 if(side==="sell"&&(!held||q>+held.q))return{ok:false,error:"You hold "+(held?held.q:0)+" "+s+", so you cannot sell "+q+"."};
 const px_=h=>+prices[h.s]>0?+prices[h.s]:+h.a;
 const before=holds.map(h=>({s:h.s,q:+h.q,a:+h.a,v:+h.q*px_(h)}));
 const after=holds.map(h=>({s:h.s,q:+h.q,a:+h.a,v:+h.q*px_(h)}));
 let cash=0;
 const i=after.findIndex(h=>h.s===s);
 if(side==="buy"){
  cash=-q*px;
  if(i>=0){const h=after[i],nq=h.q+q;h.a=(h.q*h.a+q*px)/nq;h.q=nq}
  else after.push({s,q,a:px,v:0});
 }else{
  cash=q*px;
  after[i].q-=q;
  if(after[i].q===0)after.splice(i,1);
 }
 after.forEach(h=>h.v=h.q*(+prices[h.s]>0?+prices[h.s]:+h.a));
 const mix=arr=>{const tot=arr.reduce((t,h)=>t+h.v,0),m={};arr.forEach(h=>{const sec=sectors[h.s]||"Other";m[sec]=(m[sec]||0)+h.v});const w={};Object.keys(m).forEach(k=>w[k]=tot?m[k]/tot*100:0);return{total:tot,sectors:w}};
 const B=mix(before),A=mix(after);
 const sectorsOut=[...new Set([...Object.keys(B.sectors),...Object.keys(A.sectors)])].map(k=>({sector:k,before:B.sectors[k]||0,after:A.sectors[k]||0,change:(A.sectors[k]||0)-(B.sectors[k]||0)})).sort((x,y)=>Math.abs(y.change)-Math.abs(x.change));
 const topA=A.total?after.map(h=>({s:h.s,w:h.v/A.total*100})).sort((x,y)=>y.w-x.w)[0]:null;
 return{ok:true,trade:{s,side,q,price:px,value:q*px},holdingsBefore:B.total,holdingsAfter:A.total,cashChange:cash,sectors:sectorsOut,largest:topA,note:"Holdings value uses today's price where known, otherwise your average price. Brokerage, taxes and cash balance are not included."};
}

// ---- Practice account: paper trades with average cost, realised P&L, tags and a journal ----
// State: {capital, cash, lots:{SYM:{q,avg}}, trades:[{id,at,s,side,q,price,realised,tags,note}]}. Every function returns a new state.
const clone=x=>JSON.parse(JSON.stringify(x));
function newPractice(capital=500000){return{capital,cash:capital,lots:{},trades:[]}}
function practiceTrade(st,t){
 const s=String(t.s||"").toUpperCase(),q=+t.q,price=+t.price;
 if(!s)return{ok:false,error:"Enter a symbol."};
 if(!(q>0)||!Number.isInteger(q))return{ok:false,error:"Quantity must be a whole number above zero."};
 if(!(price>0))return{ok:false,error:"Enter a price above zero."};
 const next=clone(st),lot=next.lots[s]||{q:0,avg:0};
 const tags=(Array.isArray(t.tags)?t.tags:String(t.tags||"").split(",")).map(x=>String(x).trim().toLowerCase()).filter(Boolean).slice(0,6);
 let realised=0;
 if(t.side==="buy"){
  const cost=q*price;
  if(cost>next.cash)return{ok:false,error:"Not enough practice cash: need "+inr(cost)+", have "+inr(next.cash)+"."};
  next.cash-=cost;
  const nq=lot.q+q;next.lots[s]={q:nq,avg:(lot.q*lot.avg+cost)/nq};
 }else if(t.side==="sell"){
  if(!(lot.q>0))return{ok:false,error:"You do not hold "+s+"."};
  if(q>lot.q)return{ok:false,error:"You hold "+lot.q+" "+s+", so you cannot sell "+q+"."};
  realised=(price-lot.avg)*q;
  next.cash+=q*price;
  if(lot.q-q===0)delete next.lots[s];else next.lots[s]={q:lot.q-q,avg:lot.avg};
 }else return{ok:false,error:"Choose buy or sell."};
 next.trades.push({id:String(Date.now())+"-"+next.trades.length,at:t.at||Date.now(),s,side:t.side,q,price,realised,tags,note:String(t.note||"").slice(0,200)});
 return{ok:true,state:next,trade:next.trades[next.trades.length-1]};
}
function practiceStats(st,prices={}){
 const sells=st.trades.filter(t=>t.side==="sell");
 const wins=sells.filter(t=>t.realised>0),losses=sells.filter(t=>t.realised<0);
 const avg=a=>a.length?a.reduce((x,t)=>x+t.realised,0)/a.length:null;
 const holdings=Object.entries(st.lots).map(([s,l])=>({s,q:l.q,avg:l.avg,value:l.q*(+prices[s]>0?+prices[s]:l.avg)}));
 const marked=holdings.reduce((x,h)=>x+h.value,0);
 const tagMap={};sells.forEach(t=>t.tags.forEach(g=>{tagMap[g]=tagMap[g]||{tag:g,trades:0,realised:0,wins:0};tagMap[g].trades++;tagMap[g].realised+=t.realised;if(t.realised>0)tagMap[g].wins++}));
 return{
  realised:sells.reduce((x,t)=>x+t.realised,0),
  closed:sells.length,winRate:sells.length?wins.length/sells.length*100:null,
  avgGain:avg(wins),avgLoss:avg(losses),
  equity:st.cash+marked,cash:st.cash,capital:st.capital,
  returnPct:(st.cash+marked-st.capital)/st.capital*100,
  holdings,tags:Object.values(tagMap).sort((a,b)=>b.trades-a.trades)
 };
}
// Chart geometry for the equity curve: points [{equity}] -> SVG path in a w x h box.
function curvePath(points,w=600,h=160,pad=8){
 const ys=points.map(p=>p.equity);
 if(points.length<2)return{d:"",min:ys[0]??0,max:ys[0]??0,ok:false};
 let min=Math.min(...ys),max=Math.max(...ys);
 if(max===min){max=min+1;min=min-1}
 const x=i=>pad+i/(points.length-1)*(w-2*pad);
 const y=v=>pad+(1-(v-min)/(max-min))*(h-2*pad);
 const d=points.map((p,i)=>(i?"L":"M")+x(i).toFixed(1)+" "+y(p.equity).toFixed(1)).join(" ");
 return{d,min:Math.min(...ys),max:Math.max(...ys),ok:true};
}
// Journal as CSV (for a spreadsheet). Quotes every text field and doubles any quote inside it.
function journalCsv(st){
 const q=v=>'"'+String(v==null?"":v).replace(/"/g,'""')+'"';
 const head=["date","symbol","side","quantity","price","realised","tags","note"].join(",");
 const rows=st.trades.map(t=>[new Date(t.at).toISOString().slice(0,10),t.s,t.side,t.q,t.price,t.side==="sell"?t.realised.toFixed(2):"",t.tags.join("; "),t.note].map(q).join(","));
 return [head,...rows].join("\n");
}
function practiceCurve(st){
 let cash=st.capital;const lots={},last={},pts=[{at:null,equity:st.capital}];
 for(const t of st.trades){
  last[t.s]=t.price;
  if(t.side==="buy"){cash-=t.q*t.price;const l=lots[t.s]||{q:0,avg:0};const nq=l.q+t.q;lots[t.s]={q:nq,avg:(l.q*l.avg+t.q*t.price)/nq}}
  else{cash+=t.q*t.price;const l=lots[t.s];if(l){if(l.q-t.q<=0)delete lots[t.s];else lots[t.s]={q:l.q-t.q,avg:l.avg}}}
  const mv=Object.entries(lots).reduce((x,[s,l])=>x+l.q*(last[s]||l.avg),0);
  pts.push({at:t.at,equity:cash+mv});
 }
 return pts;
}

// ---- Search: symbol first, then name, then sector ----
function searchUniverse(list,query,limit=10){
 const q=String(query||"").trim().toLowerCase();
 if(!q)return[];
 const rank=x=>{const sym=x.symbol.toLowerCase(),nm=String(x.name||"").toLowerCase(),sec=String(x.sector||"").toLowerCase();
  if(sym===q)return 0;if(sym.startsWith(q))return 1;if(nm.startsWith(q))return 2;if(sym.includes(q))return 3;if(nm.includes(q))return 4;if(sec.includes(q))return 5;return null};
 return list.map(x=>({x,r:rank(x)})).filter(o=>o.r!==null).sort((a,b)=>a.r-b.r||a.x.symbol.localeCompare(b.x.symbol)).slice(0,limit).map(o=>o.x);
}

// ---- Backup: export and restore the user's saved data ----
function makeBackup(getItem,now){
 const data={};
 for(const k of BACKUP_KEYS){const raw=getItem(k);if(raw==null)continue;try{data[k]=JSON.parse(raw)}catch(e){}}
 return JSON.stringify({app:"dalallens-backup",version:1,exportedAt:new Date(now).toISOString(),data},null,2);
}
function parseBackup(text){
 let j;try{j=JSON.parse(text)}catch(e){return{ok:false,error:"This file is not valid JSON."}}
 if(!j||j.app!=="dalallens-backup"||j.version!==1||!j.data||typeof j.data!=="object")return{ok:false,error:"This is not a DalalLens backup file."};
 const out={};
 for(const k of Object.keys(j.data)){
  if(!BACKUP_KEYS.includes(k))continue;
  const v=j.data[k];
  if(ARRAY_KEYS.includes(k)&&!Array.isArray(v))return{ok:false,error:k+" in this file is not a list."};
  if(NUM_KEYS.includes(k)&&!(typeof v==="number"&&isFinite(v)))return{ok:false,error:k+" in this file is not a number."};
  if(k==="dl_holds"&&!v.every(h=>h&&typeof h.s==="string"&&+h.q>0&&+h.a>0))return{ok:false,error:"Holdings in this file are not valid."};
  out[k]=v;
 }
 return{ok:true,data:out,restored:Object.keys(out)};
}

window.DLKit={whatIf,searchUniverse,makeBackup,parseBackup,BACKUP_KEYS,pricesNow:()=>pricesNow(),practice:{newPractice,practiceTrade,practiceStats,practiceCurve,curvePath,journalCsv}};

// ---- UI ----
let UNI=null,WI=null,SR="",BK="",PR_MSG="";
const loadPr=()=>{try{const j=JSON.parse(localStorage.getItem("dl_practice"));if(j&&typeof j.cash==='number'&&j.lots&&Array.isArray(j.trades))return j}catch(e){}return DLKit.practice.newPractice()};
const savePr=st=>{localStorage.setItem("dl_practice",JSON.stringify(st))};
async function uni(){if(UNI)return UNI;try{UNI=await(await fetch("universe.json")).json()}catch(e){UNI=[]}return UNI}
const holdsNow=()=>{try{return JSON.parse(localStorage.getItem("dl_holds"))||[]}catch(e){return[]}};
// Live price per symbol, from the portfolio's own price function (window.dlPx), for holdings and practice positions.
// Falls back to an empty map, so callers use average cost.
const pricesNow=()=>{
 const p={},f=typeof window.dlPx==="function"?window.dlPx:null;if(!f)return p;
 let lots={};try{lots=loadPr().lots||{}}catch(e){}
 const syms=new Set([...holdsNow().map(h=>h.s),...Object.keys(lots)]);
 syms.forEach(s=>{try{const v=+f(s);if(v>0)p[s]=v}catch(e){}});
 return p;
};
function sectorMap(){const m={};(UNI||[]).forEach(x=>m[x.symbol]=x.sector);return m}
function curveBlock(st){
 const g=DLKit.practice.curvePath(DLKit.practice.practiceCurve(st));
 if(!g.ok)return '<p class="d" style="margin-top:8px">The equity curve appears after your first trade.</p>';
 const up=g.d&&(+g.max>+g.min);
 return `<div style="margin-top:8px"><p class="d" style="margin:0 0 4px"><b>Equity curve</b> · low ${inr(g.min)} · high ${inr(g.max)}</p>
  <svg viewBox="0 0 600 160" width="100%" role="img" aria-label="Practice account equity over time" style="max-width:600px;background:transparent">
   <path d="${g.d}" fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke" opacity=".85"/></svg></div>`;
}
function practiceCard(){
 const st=loadPr(),stt=DLKit.practice.practiceStats(st,pricesNow());
 const f=v=>v==null?"n/a":pct(v);
 const rows=st.trades.slice(-10).reverse().map(t=>`<p class="d" style="margin:3px 0">${esc(t.s)} ${t.side} ${t.q} @ ${inr(t.price)}${t.side==="sell"?` · ${t.realised>=0?"+":"−"}${inr(Math.abs(t.realised))}`:""}${t.tags.length?" · "+esc(t.tags.join(", ")):""}${t.note?" · "+esc(t.note):""}</p>`).join("")||'<p class="d">No practice trades yet.</p>';
 const tags=stt.tags.length?stt.tags.map(g=>`<p class="d" style="margin:2px 0">${esc(g.tag)}: ${g.trades} closed, ${g.wins} wins, ${g.realised>=0?"+":"−"}${inr(Math.abs(g.realised))}</p>`).join(""):'<p class="d">Tag your sells (for example "breakout, stop hit") to see which ideas work.</p>';
 return `<div class="card"><h3 style="margin:0">Practice account</h3>
  <p class="d">Paper trades only, with no real money. Starting capital ${inr(st.capital)}. Prices come from your last price where known, otherwise your average cost.</p>
  <p>Equity ${inr(stt.equity)} (${stt.returnPct>=0?"+":""}${pct(stt.returnPct)}) · Cash ${inr(stt.cash)} · Realised P&amp;L ${stt.realised>=0?"+":"−"}${inr(Math.abs(stt.realised))}</p>
  <p class="d">Closed trades ${stt.closed} · Win rate ${f(stt.winRate)} · Average gain ${stt.avgGain==null?"n/a":"+"+inr(stt.avgGain)} · Average loss ${stt.avgLoss==null?"n/a":"−"+inr(Math.abs(stt.avgLoss))}</p>
  <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:8px">
   <input id="prS" placeholder="Symbol" style="text-transform:uppercase;width:120px">
   <select id="prD"><option value="buy">Buy</option><option value="sell">Sell</option></select>
   <input id="prQ" type="number" min="1" step="1" placeholder="Quantity" style="width:100px">
   <input id="prP" type="number" min="0" step="0.05" placeholder="Price" style="width:110px">
   <input id="prT" placeholder="Tags, e.g. breakout, stop hit" style="width:200px">
   <input id="prN" placeholder="Why (note)" style="width:200px">
   <button class="btn" onclick="DLKitUI.trade()">Record trade</button>
   <button class="btn" onclick="DLKitUI.exportJournal()">Download journal (CSV)</button><button class="btn" onclick="DLKitUI.resetPr()">Reset account</button></div>
  ${PR_MSG?`<p class="d" style="margin-top:6px">${esc(PR_MSG)}</p>`:""}
  ${curveBlock(st)}
  <p class="d" style="margin-top:8px"><b>Results by tag</b></p>${tags}
  <p class="d" style="margin-top:8px"><b>Journal (latest 10)</b></p>${rows}</div>`;
}
function page(){
 const wi=WI?(WI.ok?`<div class="card"><h3>Result</h3>
  <p><b>${WI.trade.side==="buy"?"Buy":"Sell"} ${WI.trade.q} ${esc(WI.trade.s)} at ${inr(WI.trade.price)}</b> (${inr(WI.trade.value)})</p>
  <p>Holdings value: ${inr(WI.holdingsBefore)} → ${inr(WI.holdingsAfter)}. Cash effect: ${WI.cashChange>=0?"+":"−"}${inr(Math.abs(WI.cashChange))}.</p>
  ${WI.largest?`<p>Largest position after: ${esc(WI.largest.s)} (${pct(WI.largest.w)}).</p>`:""}
  <p class="d"><b>Sector mix</b></p>${WI.sectors.map(s=>`<p class="d" style="margin:2px 0">${esc(s.sector)}: ${pct(s.before)} → ${pct(s.after)}</p>`).join("")}
  <p class="k">${esc(WI.note)}</p></div>`:`<div class="card"><p class="d">${esc(WI.error)}</p></div>`):"";
 const sr=SR?searchUniverse(UNI||[],SR).map(x=>`<p class="d" style="margin:4px 0"><b>${esc(x.symbol)}</b> ${esc(x.name||"")} <span class="k">${esc(x.sector||"")}</span></p>`).join(""):"";
 return `<div class="card"><h3 style="margin:0">What-if: add or sell a holding</h3>
  <p class="d">See how one trade changes your holdings value and sector mix. This is arithmetic, not a forecast.</p>
  <div class="row" style="gap:6px;flex-wrap:wrap">
   <input id="wiS" placeholder="Symbol, e.g. TCS" style="text-transform:uppercase;width:130px">
   <select id="wiD"><option value="buy">Buy</option><option value="sell">Sell</option></select>
   <input id="wiQ" type="number" min="1" placeholder="Quantity" style="width:110px">
   <input id="wiP" type="number" min="0" step="0.05" placeholder="Price (optional)" style="width:150px">
   <button class="btn" onclick="DLKitUI.whatIf()">Calculate</button></div>${wi}</div>
 <div class="card"><h3 style="margin:0">Find a stock</h3><p class="d">Search by symbol, company name or sector.</p>
  <input id="srQ" value="${esc(SR)}" placeholder="e.g. TCS, bank, pharma" oninput="DLKitUI.search(this.value)" style="width:100%">
  <div style="margin-top:6px">${SR?(sr||'<p class="d">No matches.</p>'):""}</div></div>
 ${practiceCard()}
 <div class="card"><h3 style="margin:0">Backup and restore</h3>
  <p class="d">Your holdings, watchlist, alerts, notes and alert inbox are kept only in this browser. Save a backup file to keep them safe or move them to another device.</p>
  <div class="row" style="gap:6px;flex-wrap:wrap"><button class="btn" onclick="DLKitUI.backup()">Download backup</button>
  <label class="btn" style="cursor:pointer">Restore from file<input type="file" accept="application/json,.json" onchange="DLKitUI.restore(this.files[0])" style="display:none"></label></div>
  ${BK?`<p class="d" style="margin-top:6px">${esc(BK)}</p>`:""}</div>
 ${syncCard()}`;
}
// Switch for sync.js. The daily "Record holding calls" job reads the same synced data.
let SY_SHOW=false,SY_MSG="";
function syncCard(){
 if(!window.DLSync)return"";
 const st=DLSync.status(),head='<div class="card" id="dlsync"><h3 style="margin:0">Sync and daily record</h3>';
 const msg=SY_MSG||st.msg;
 // With WhatsApp login there is no code to show or enter: sync follows the login.
 if(window.DLAuth&&window.DLAuth.uid)return head+`<p class="d">Your holdings and settings are saved under your WhatsApp login.${st.last?" Last synced "+new Date(st.last).toLocaleTimeString("en-IN")+".":""} ${esc(msg)}</p><button class="btn" onclick="DLKitUI.syncNow()">Sync now</button></div>`;
 if(!st.on)return head+`<p class="d">Keeps your holdings and settings the same on your devices, and lets the daily job record your holding calls. They are stored in your own Cloudflare storage.</p>
  <button class="btn" onclick="DLKitUI.syncOn()">Turn on sync</button>
  <p class="d">Already on for another device? Enter that code here.</p>
  <div class="row" style="gap:6px;flex-wrap:wrap"><input id="syC" placeholder="Sync code" autocomplete="off" style="width:240px"><button class="btn" onclick="DLKitUI.syncJoin()">Use this code</button></div>
  ${msg?`<p class="wn">${esc(msg)}</p>`:""}</div>`;
 return head+`<p class="d">Sync is on.${st.last?" Last synced "+new Date(st.last).toLocaleTimeString("en-IN")+".":""} ${esc(msg)}</p>
  <p class="d">This code is your DL_SYNC_CODE. Anyone who has it can read your holdings, so keep it private.</p>
  ${SY_SHOW?`<input readonly value="${esc(st.code)}" onclick="this.select()" style="width:100%">`:""}
  <div class="row" style="gap:6px;flex-wrap:wrap"><button class="btn" onclick="DLKitUI.syncShow()">${SY_SHOW?"Hide code":"Show code"}</button><button class="btn" onclick="DLKitUI.syncNow()">Sync now</button><button class="btn" onclick="DLKitUI.syncOff()">Turn off on this device</button></div></div>`;
}
window.DLKitUI={
 async syncOn(){SY_MSG="";await DLSync.start();SY_SHOW=true;render()},
 async syncJoin(){const c=document.getElementById("syC").value.trim();if(!c){SY_MSG="Enter the code first.";render();return}
  const ok=await DLSync.start(c);SY_MSG=ok===false?"That is not a valid sync code.":"";render()},
 async syncNow(){SY_MSG="";await DLSync.sync();render()},
 syncShow(){SY_SHOW=!SY_SHOW;render()},
 syncOff(){DLSync.stop();SY_SHOW=false;SY_MSG="";render()},
 async whatIf(){
  await uni();
  const trade={s:document.getElementById("wiS").value.trim(),side:document.getElementById("wiD").value,q:document.getElementById("wiQ").value,price:document.getElementById("wiP").value};
  WI=DLKit.whatIf(holdsNow(),sectorMap(),pricesNow(),trade);
  render();
 },
 async search(v){SR=v;await uni();render();const el=document.getElementById("srQ");if(el){el.focus();el.setSelectionRange(v.length,v.length)}},
 trade(){
  const v=id=>document.getElementById(id).value;
  const r=DLKit.practice.practiceTrade(loadPr(),{s:v("prS"),side:v("prD"),q:v("prQ"),price:v("prP"),tags:v("prT"),note:v("prN")});
  if(!r.ok){PR_MSG=r.error;render();return}
  savePr(r.state);PR_MSG="Recorded "+r.trade.side+" "+r.trade.q+" "+r.trade.s+".";render();
 },
 exportJournal(){
  const text=DLKit.practice.journalCsv(loadPr());
  const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([text],{type:"text/csv"}));
  a.download="practice-journal-"+new Date().toISOString().slice(0,10)+".csv";document.body.appendChild(a);a.click();a.remove();
  PR_MSG="Journal downloaded.";render();
 },
 resetPr(){if(!confirm("Reset the practice account? All practice trades will be deleted."))return;savePr(DLKit.practice.newPractice());PR_MSG="Practice account reset.";render()},
 backup(){
  const text=DLKit.makeBackup(k=>localStorage.getItem(k),Date.now());
  const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([text],{type:"application/json"}));
  a.download="dalallens-backup-"+new Date().toISOString().slice(0,10)+".json";document.body.appendChild(a);a.click();a.remove();
  BK="Backup downloaded.";render();
 },
 async restore(file){
  if(!file)return;
  const r=DLKit.parseBackup(await file.text());
  if(!r.ok){BK=r.error;render();return}
  if(!confirm("Restore "+r.restored.length+" saved item(s)? This replaces the current data in this browser."))return;
  try{for(const k of r.restored)localStorage.setItem(k,JSON.stringify(r.data[k]));location.reload()}
  catch(e){BK="Could not restore: browser storage is full or blocked."; render()}
 }
};
document.addEventListener("keydown",e=>{
 if((e.ctrlKey||e.metaKey)&&(e.key==="k"||e.key==="K")){
  e.preventDefault();
  if(tab!=="Tools"){tab="Tools";render()}
  const el=document.getElementById("srQ");if(el)el.focus();
 }
});
if(typeof TABS!=="undefined"&&!TABS.includes("Tools"))TABS.push("Tools");
if(typeof ICON!=="undefined")ICON["Tools"]="🧰";
const rPrev=render;
render=function(){if(tab==="Tools"){nav();$("app").innerHTML=page();if(!UNI)uni().then(()=>{if(tab==="Tools")render()});return}rPrev()};
})();
