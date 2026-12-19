// Cross-device sync of everything this portal stores in the browser (keys starting dl_): holdings, drawings, notes, paper account.
// Turn it on in Backup and restore. Each key keeps the newest copy. Deleted keys are not synced.
(function(){
if(window.DLSync)return;
const CODE="dl_sync_code",MT="dl_sync_mt",SKIP=/^dl_sync/,ls=localStorage,rawSet=Storage.prototype.setItem;
let mt={};try{mt=JSON.parse(ls.getItem(MT))||{}}catch(e){}
let timer=null,busy=false,state={last:0,msg:""};
const code=()=>ls.getItem(CODE)||"";
const track=k=>/^dl_/.test(k)&&!SKIP.test(k);
Storage.prototype.setItem=function(k,v){rawSet.call(this,k,v);if(this===ls&&track(k)){mt[k]=Date.now();rawSet.call(ls,MT,JSON.stringify(mt));schedule()}};
function schedule(){if(!code())return;clearTimeout(timer);timer=setTimeout(sync,20000)}
async function sync(){
 const c=code();if(!c||busy)return;busy=true;
 try{
  const r=await fetch("/api/sync?c="+c,{cache:"no-store"});if(!r.ok)throw new Error("Sync server said "+r.status);
  const remote=(await r.json()).keys||{};let changed=0;
  for(const[k,o]of Object.entries(remote))if(track(k)&&o&&typeof o.v==="string"&&(o.t||0)>(mt[k]||0)){rawSet.call(ls,k,o.v);mt[k]=o.t;changed++}
  const out={};let size=0;
  for(const k of Object.keys(ls).filter(track)){const v=ls.getItem(k);if(v.length>300000||size+v.length>900000)continue;size+=v.length;out[k]={v,t:mt[k]||Date.now()}}
  const p=await fetch("/api/sync?c="+c,{method:"PUT",body:JSON.stringify({t:Date.now(),keys:out})});if(!p.ok)throw new Error("Could not save to the sync server");
  rawSet.call(ls,MT,JSON.stringify(mt));state={last:Date.now(),msg:changed?"Synced. "+changed+" items updated from another device.":"Synced."};
  if(changed&&!sessionStorage.getItem("dl_synced")){sessionStorage.setItem("dl_synced","1");location.reload()}
 }catch(e){state.msg="Sync problem: "+e.message}
 busy=false;
}
function newCode(){const a=new Uint8Array(24);crypto.getRandomValues(a);return Array.from(a,x=>(x%36).toString(36)).join("")}
window.DLSync={sync,status:()=>({on:!!code(),code:code(),...state}),
 start(c){c=String(c||newCode()).trim().toLowerCase();if(!/^[a-z0-9]{20,40}$/.test(c))return false;rawSet.call(ls,CODE,c);sessionStorage.removeItem("dl_synced");return sync().then(()=>true)},
 stop(){ls.removeItem(CODE)}};
if(code()){setTimeout(sync,2500);setInterval(()=>{if(document.visibilityState==="visible")sync()},90000)}
})();
