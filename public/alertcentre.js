// Alert centre: one inbox for alerts. Currently fed by News Impact.
// Stored only in this browser (localStorage). Nothing is sent to Telegram or any server.
// These are reading aids, not buy or sell advice.
(function(){
const KEY="dl_inbox",MAX=100;
const esc=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const age=d=>{const h=(Date.now()-new Date(d))/36e5;return h<1?"just now":h<24?Math.round(h)+"h ago":Math.round(h/24)+"d ago"};
function load(){try{const a=JSON.parse(localStorage.getItem(KEY));return Array.isArray(a)?a:[]}catch(e){return[]}}
function save(a){try{localStorage.setItem(KEY,JSON.stringify(a.slice(0,MAX)));return true}catch(e){return false}}
function unread(){return load().filter(x=>!x.read).length}
function notify(){
 if(typeof dlSbBadge==="function")dlSbBadge("Alerts",unread());
 if(typeof tab!=="undefined"&&tab==="Alerts"&&typeof render==="function")render();
}
// Same id is one alert: a changed message makes it new again; an unchanged one is left alone.
function add(item){
 if(!item||!item.id||!item.text)return false;
 const a=load(),i=a.findIndex(x=>x.id===item.id);
 if(i>=0){if(a[i].text!==item.text)a[i]={...a[i],text:item.text,at:item.at||Date.now(),read:false}}
 else a.unshift({id:item.id,kind:item.kind||"info",symbol:item.symbol||"",text:item.text,at:item.at||Date.now(),read:false});
 const ok=save(a);notify();return ok;
}
function markRead(id){const a=load();const x=a.find(y=>y.id===id);if(x)x.read=true;save(a);notify()}
function markAllRead(){const a=load().map(x=>({...x,read:true}));save(a);notify()}
function remove(id){save(load().filter(x=>x.id!==id));notify()}
function clear(){save([]);notify()}

function page(){
 const a=load(),n=a.filter(x=>!x.read).length;
 const rows=a.length?a.map(x=>`<div class="card" style="${x.read?"opacity:.65":""}">
  <div class="row" style="justify-content:space-between"><b>${esc(x.symbol||"Alert")}</b><span class="k">${age(x.at)}${x.read?"":" · new"}</span></div>
  <p style="margin:6px 0">${esc(x.text)}</p>
  <div class="row" style="gap:6px">${x.read?"":`<button class="chip" onclick="DLInbox.markRead('${esc(x.id)}')">Mark read</button>`}<button class="chip" onclick="DLInbox.remove('${esc(x.id)}')">Remove</button></div></div>`).join("")
  :'<div class="card"><p class="d">No alerts yet. Alerts appear here when News Impact flags a holding, or when you press "Add to Alert centre" there.</p></div>';
 return `<div class="card"><div class="row" style="justify-content:space-between"><h3 style="margin:0">Alert centre${n?" ("+n+" new)":""}</h3>
  <div class="row" style="gap:6px"><button class="btn" onclick="DLInbox.markAllRead()" ${n?"":"disabled"}>Mark all read</button><button class="btn" onclick="if(confirm('Clear all alerts in this browser?'))DLInbox.clear()" ${a.length?"":"disabled"}>Clear all</button></div></div>
  <p class="d">Stored only in this browser. Nothing is sent to Telegram or anywhere else yet. Educational only, not investment advice.</p></div>${rows}`;
}

if(typeof TABS!=="undefined"&&!TABS.includes("Alerts"))TABS.push("Alerts");
if(typeof ICON!=="undefined")ICON["Alerts"]="🔔";
const rPrev=render;
render=function(){if(tab==="Alerts"){nav();$("app").innerHTML=page();return}rPrev()};
window.DLInbox={add,load,unread,markRead,markAllRead,remove,clear};
})();
