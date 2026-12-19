// Alert centre: one inbox for alerts. Currently fed by News Impact.
// News Impact alerts are stored only in this browser (localStorage). Price alerts set on a chart live on the server; this tab shows them,
// the Telegram status, and owner tools (test message, simulated check) that need the ADMIN_PASSCODE secret.
// These are reading aids, not buy or sell advice.
(function(){
const KEY="dl_inbox",MAX=100;
const esc=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const age=d=>{const h=(Date.now()-new Date(d))/36e5;return h<1?"just now":h<24?Math.round(h)+"h ago":Math.round(h/24)+"d ago"};
// A corrupted list is kept under a backup key instead of being overwritten by the next save.
function load(){
 let raw=null;try{raw=localStorage.getItem(KEY)}catch(e){return[]}
 if(raw==null)return[];
 try{const a=JSON.parse(raw);if(Array.isArray(a))return a}catch(e){}
 try{localStorage.setItem(KEY+"_bad",raw)}catch(e){}
 return[];
}
// If storage is full, drop read alerts first, then keep only the newest 30, and retry; report failure only if that fails too.
function save(a){
 const put=list=>{try{localStorage.setItem(KEY,JSON.stringify(list));return true}catch(e){return false}};
 let list=a.slice(0,MAX);
 if(put(list))return true;
 list=list.filter(x=>!x.read);if(put(list))return true;
 return put(list.slice(0,30));
}
function unread(){return load().filter(x=>!x.read).length}
function notify(){
 if(typeof dlSbBadge==="function")dlSbBadge("Alerts",unread());
 if(typeof tab!=="undefined"&&tab==="Alerts"&&typeof render==="function")render();
}
// Same id is one alert: a changed message makes it new again; an unchanged one is left alone.
function add(item){
 if(!item||!item.id||!item.text)return false;
 item={...item,text:String(item.text).slice(0,500)};
 const a=load(),i=a.findIndex(x=>x.id===item.id);
 if(i>=0){if(a[i].text!==item.text)a[i]={...a[i],text:item.text,at:item.at||Date.now(),read:false}}
 else a.unshift({id:item.id,kind:item.kind||"info",symbol:item.symbol||"",text:item.text,at:item.at||Date.now(),read:false});
 const ok=save(a);notify();return ok;
}
function markRead(id){const a=load();const x=a.find(y=>y.id===id);if(x)x.read=true;save(a);notify()}
function markAllRead(){const a=load().map(x=>({...x,read:true}));save(a);notify()}
function remove(id){save(load().filter(x=>x.id!==id));notify()}
function clear(){save([]);notify()}

// ---- Server alerts and Telegram panel ----
const S={h:null,list:null,busy:"",msg:"",detail:null,at:0},PK="dl_admin_pw";
const pw=()=>{try{return sessionStorage.getItem(PK)||""}catch(e){return""}};
const cid=()=>{try{return localStorage.getItem("dl-client")||""}catch(e){return""}};
async function jget(path,opt){const r=await fetch(path,opt);const j=await r.json().catch(()=>({}));return{r,j}}
function redraw(){if(typeof tab!=="undefined"&&tab==="Alerts"&&typeof render==="function")render()}
async function refresh(){
 if(typeof fetch!=="function")return;
 S.at=Date.now();
 try{
  S.h=(await jget("/api/health")).j;
  const id=cid();
  S.list=S.h.alerts&&id?((await jget("/api/alerts?client="+encodeURIComponent(id))).j.alerts||[]):[];
 }catch(e){S.h=S.h||{error:true}}
 redraw();
}
function words(path,j){
 if(path.indexOf("telegram")>=0)return j.ok?"Sent. Check Telegram now.":"Failed at: "+j.step+". "+(j.error||"")+" "+(j.hint||"");
 const n=(j.detail||[]).filter(d=>d.wouldFire).length;
 return (j.simulate?"Test run: "+n+" of "+(j.detail||[]).length+" alert(s) would fire at current prices. ":"Check run: "+j.fired+" fired. ")+j.sent+" Telegram message(s) sent"+(j.failed?", "+j.failed+" failed. "+(j.hint||""):".");
}
async function owner(path,body,label){
 let p=pw();
 if(!p){if(typeof prompt!=="function")return;const v=prompt("Owner passcode (the ADMIN_PASSCODE secret in Cloudflare)");if(!v)return;p=v.trim();try{sessionStorage.setItem(PK,p)}catch(e){}}
 S.busy=label;S.msg="";S.detail=null;redraw();
 try{
  const{r,j}=await jget(path,{method:"POST",headers:{"content-type":"application/json","x-passcode":p},body:JSON.stringify(body||{})});
  if(r.status===401){try{sessionStorage.removeItem(PK)}catch(e){}S.msg=j.error==="Wrong passcode"?"Wrong passcode. Tap the button to try again.":"Passcode needed."}
  else if(!r.ok)S.msg=j.error||"Something went wrong.";
  else{S.msg=words(path,j);S.detail=j.detail||null}
 }catch(e){S.msg="Could not reach the server."}
 S.busy="";redraw();
}
async function srvDel(id){
 try{await fetch("/api/alerts?client="+encodeURIComponent(cid())+"&id="+encodeURIComponent(id),{method:"DELETE"})}catch(e){}
 refresh();
}
function chip(ok,t){return `<span class="chip" style="${ok?"":"opacity:.6"}">${ok?"✓":"✗"} ${esc(t)}</span>`}
function server(){
 const h=S.h,b=S.busy?"disabled":"";
 if(!h)return `<div class="card"><h3 style="margin:0">Server alerts and Telegram</h3><p class="d">Checking…</p></div>`;
 if(h.error)return `<div class="card"><h3 style="margin:0">Server alerts and Telegram</h3><p class="d">Could not reach the server.</p><button class="btn" onclick="DLInbox.srvRefresh()">Try again</button></div>`;
 const lr=h.lastRun?`${age(h.lastRun.at)} · ${h.lastRun.symbols} stock(s) checked, ${h.lastRun.fired} fired`:"never (the schedule has not run yet)";
 const rows=(S.list||[]).map(a=>`<div class="row" style="justify-content:space-between;gap:8px;padding:6px 0;border-top:1px solid rgba(128,128,128,.25)"><span><b>${esc(a.sym)}</b> ${a.op==="above"?"≥":"≤"} ${esc(a.value)}</span><span class="k">${a.fired?"fired "+age(a.firedAt):"waiting"}</span><button class="chip" onclick="DLInbox.srvDel('${esc(a.id)}')">Delete</button></div>`).join("");
 const det=(S.detail||[]).length?`<div style="margin-top:8px">${S.detail.map(d=>`<div class="k">${esc(d.sym)} ${d.op==="above"?"≥":"≤"} ${esc(d.value)} · now ${d.price==null?"no price":esc(d.price)} · ${d.wouldFire?"would fire":"not reached"}</div>`).join("")}</div>`:"";
 return `<div class="card"><div class="row" style="justify-content:space-between"><h3 style="margin:0">Server alerts and Telegram</h3><button class="btn" ${b} onclick="DLInbox.srvRefresh()">Refresh</button></div>
  <div class="row" style="gap:6px;flex-wrap:wrap;margin:8px 0">${chip(h.alerts,"Server alerts "+(h.alerts?"on":"off"))}${chip(h.telegram,"Telegram "+(h.telegram?"set":"not set"))}${chip(h.adminSet,"Owner tools "+(h.adminSet?"on":"off"))}</div>
  <p class="d">Last check: ${lr}.${h.alerts?"":" Add the ALERTS KV binding in Cloudflare."}${h.telegram?"":" Add the TG_TOKEN and TG_CHAT secrets."}${h.adminSet?"":" Add an ADMIN_PASSCODE secret to use the test buttons."}</p>
  <div class="row" style="gap:6px;flex-wrap:wrap"><button class="btn" ${b} onclick="DLInbox.srvTest()">Send Telegram test</button><button class="btn" ${b} onclick="DLInbox.srvSim()">Test my alerts now</button></div>
  ${S.busy?`<p class="d">${esc(S.busy)}</p>`:""}${S.msg?`<p style="margin:8px 0">${esc(S.msg)}</p>`:""}${det}
  <h4 style="margin:12px 0 4px">Your server alerts</h4>${rows||'<p class="d">None yet. On a chart, tap Alert to add one.</p>'}
  <p class="d">Alerts fire when the price crosses the level, then send a Telegram message once. Test my alerts now sends marked test messages and changes nothing.</p></div>`;
}

function page(){
 const a=load(),n=a.filter(x=>!x.read).length;
 const rows=a.length?a.map(x=>`<div class="card" style="${x.read?"opacity:.65":""}">
  <div class="row" style="justify-content:space-between"><b>${esc(x.symbol||"Alert")}</b><span class="k">${age(x.at)}${x.read?"":" · new"}</span></div>
  <p style="margin:6px 0">${esc(x.text)}</p>
  <div class="row" style="gap:6px">${x.read?"":`<button class="chip" onclick="DLInbox.markRead('${esc(x.id)}')">Mark read</button>`}<button class="chip" onclick="DLInbox.remove('${esc(x.id)}')">Remove</button></div></div>`).join("")
  :'<div class="card"><p class="d">No alerts yet. Alerts appear here when News Impact flags a holding, or when you press "Add to Alert centre" there.</p></div>';
 return server()+`<div class="card"><div class="row" style="justify-content:space-between"><h3 style="margin:0">Alert centre${n?" ("+n+" new)":""}</h3>
  <div class="row" style="gap:6px"><button class="btn" onclick="DLInbox.markAllRead()" ${n?"":"disabled"}>Mark all read</button><button class="btn" onclick="if(confirm('Clear all alerts in this browser?'))DLInbox.clear()" ${a.length?"":"disabled"}>Clear all</button></div></div>
  <p class="d">News Impact alerts below are stored only in this browser. Educational only, not investment advice.</p></div>${rows}`;
}

if(typeof TABS!=="undefined"&&!TABS.includes("Alerts"))TABS.push("Alerts");
if(typeof ICON!=="undefined")ICON["Alerts"]="🔔";
const rPrev=render;
render=function(){if(tab==="Alerts"){if(Date.now()-S.at>30000)refresh();nav();$("app").innerHTML=page();return}rPrev()};
window.DLInbox={add,load,unread,markRead,markAllRead,remove,clear,srvRefresh:refresh,srvTest:()=>owner("/api/telegram/test",{},"Sending a test message…"),srvSim:()=>owner("/api/alerts/run",{simulate:true},"Testing your alerts…"),srvDel};
})();
