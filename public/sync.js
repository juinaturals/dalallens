// Cross-device sync of everything this portal stores in the browser (keys starting dl_): holdings, drawings, notes, paper account.
// Turn it on in Backup and restore. Each key keeps the newest copy. Deleted keys are not synced.
(function(){
if(window.DLSync)return;
const CODE="dl_sync_code",MT="dl_sync_mt",SKIP=/^dl_sync/,ls=localStorage,rawSet=Storage.prototype.setItem;
let mt={};try{mt=JSON.parse(ls.getItem(MT))||{}}catch(e){}
let timer=null,busy=false,state={last:0,msg:""};
// The call record is added to by each device and by the daily job, so copies are joined, never replaced.
const REC="dl_callrec";
function mergeRec(older,newer){
 const read=t=>{try{const v=JSON.parse(t);return Array.isArray(v)?v:[]}catch(e){return[]}},by=new Map();
 for(const r of [...read(older),...read(newer)])by.set(r.d+"|"+r.s,r);
 const last={},rows=[...by.values()].sort((a,b)=>a.d<b.d?-1:a.d>b.d?1:0).filter(r=>{if(last[r.s]===r.a)return false;last[r.s]=r.a;return true});
 return JSON.stringify(rows.slice(-1600));
}
// With WhatsApp login (auth.js) the server picks the user from the session, so no sync code is needed.
const user=()=>window.DLAuth&&window.DLAuth.uid||"";
const code=()=>user()||ls.getItem(CODE)||"";
const track=k=>/^dl_/.test(k)&&!SKIP.test(k);
Storage.prototype.setItem=function(k,v){rawSet.call(this,k,v);if(this===ls&&track(k)){mt[k]=Date.now();rawSet.call(ls,MT,JSON.stringify(mt));schedule()}};
function schedule(){if(!code())return;clearTimeout(timer);timer=setTimeout(sync,20000)}
async function sync(){
 const c=code();if(!c||busy)return;
 if(user()&&ls.getItem("dlowner")!==user())return;   // another tab logged out or switched user
 busy=true;
 try{
  const r=await fetch("/api/sync?c="+c,{cache:"no-store"});if(!r.ok)throw new Error("Sync server said "+r.status);
  const remote=(await r.json()).keys||{};let changed=0;
  for(const[k,o]of Object.entries(remote))if(k===REC&&o&&typeof o.v==="string"){const mine=ls.getItem(k),newer=(o.t||0)>(mt[k]||0),m=mine==null?o.v:newer?mergeRec(mine,o.v):mergeRec(o.v,mine);if(m!==mine){rawSet.call(ls,k,m);mt[k]=Date.now();changed++}}
   else if(track(k)&&o&&typeof o.v==="string"&&(o.t||0)>(mt[k]||0)){rawSet.call(ls,k,o.v);mt[k]=o.t;changed++}
  const out={};let size=0;
  for(const k of Object.keys(ls).filter(track)){const v=ls.getItem(k);if(v.length>300000||size+v.length>900000)continue;size+=v.length;out[k]={v,t:mt[k]||Date.now()}}
  const p=await fetch("/api/sync?c="+c,{method:"PUT",body:JSON.stringify({t:Date.now(),keys:out})});if(!p.ok)throw new Error("Could not save to the sync server");
  rawSet.call(ls,MT,JSON.stringify(mt));state={last:Date.now(),msg:changed?"Synced. "+changed+" items updated from another device.":"Synced."};
  if(changed&&!sessionStorage.getItem("dl_synced")){sessionStorage.setItem("dl_synced","1");location.reload()}
 }catch(e){state.msg="Sync problem: "+e.message}
 busy=false;
}
function newCode(){const a=new Uint8Array(24);crypto.getRandomValues(a);return Array.from(a,x=>(x%36).toString(36)).join("")}
window.DLSync={sync,mergeRec,status:()=>({on:!!code(),code:code(),...state}),
 start(c){c=String(c||newCode()).trim().toLowerCase();if(!/^[a-z0-9]{20,40}$/.test(c))return false;rawSet.call(ls,CODE,c);sessionStorage.removeItem("dl_synced");return sync().then(()=>true)},
 stop(){ls.removeItem(CODE)}};
if(code()){setTimeout(sync,2500);setInterval(()=>{if(document.visibilityState==="visible")sync()},90000)}
})();
