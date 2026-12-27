// WhatsApp login screen, and a separate set of saved data for each user on the same browser.
// Added to every page by scripts/build.mjs. It runs before the page's own scripts, so the requests here are deliberately synchronous.
(function(){
const ls=localStorage,OWN="dlowner";
const get=u=>{try{const x=new XMLHttpRequest();x.open("GET",u,false);x.send();return x.status===200?JSON.parse(x.responseText):null}catch(e){return null}};
const me=get("/api/auth/me");
if(!me||!me.enabled)return;   // offline, or login not switched on: leave everything as it is
const mine=()=>Object.keys(ls).filter(k=>/^dl[_-]/.test(k));
// Nothing is deleted: a user's data is set aside under their own id and brought back when they log in again.
function park(uid){for(const k of mine()){const v=ls.getItem(k);ls.removeItem(k);ls.setItem("dlu."+uid+"."+k,v)}}
function unpark(uid){const p="dlu."+uid+".";for(const k of Object.keys(ls).filter(k=>k.startsWith(p))){const v=ls.getItem(k);ls.removeItem(k);ls.setItem(k.slice(p.length),v)}}
const owner=ls.getItem(OWN),uid=me.uid;
try{
 if(owner&&owner!==uid){park(owner);ls.removeItem(OWN)}
 if(uid&&owner!==uid){
  unpark(uid);ls.setItem(OWN,uid);   // first ever login: data already in this browser becomes this user's
  if(!mine().length){const r=get("/api/sync"),mt={};
   for(const[k,o]of Object.entries(r&&r.keys||{}))if(o&&typeof o.v==="string"&&/^dl_/.test(k)){ls.setItem(k,o.v);mt[k]=o.t}
   ls.setItem("dl_sync_mt",JSON.stringify(mt))}
  sessionStorage.clear();
 }
}catch(e){alert("Could not switch saved data: browser storage is full or blocked.")}
window.DLAuth={uid,
 async logout(){
  if(!confirm("Log out? Your data is kept under your login."))return;
  if(window.DLSync)await window.DLSync.sync();
  const r=await fetch("/api/auth/logout",{method:"POST"}).catch(()=>null);
  if(!r||!r.ok){alert("Could not log out. Check your connection.");return}
  park(uid);ls.removeItem(OWN);sessionStorage.clear();location.reload();
 }};
if(uid)ls.setItem("dl-client",uid);
function ui(){
 if(uid){
  const b=document.createElement("button");b.textContent="Log out";b.onclick=window.DLAuth.logout;
  b.style.cssText="position:fixed;right:8px;top:calc(8px + env(safe-area-inset-top,0px));z-index:9999;padding:6px 10px;border-radius:8px;border:1px solid #888;background:#fff;color:#111;font-size:12px";
  document.body.appendChild(b);return}
 const d=document.createElement("div");
 d.style.cssText="position:fixed;inset:0;z-index:10000;background:#0f172a;color:#fff;display:flex;align-items:center;justify-content:center;padding:20px;font-family:system-ui,sans-serif";
 const box="width:100%;box-sizing:border-box;padding:12px;margin:8px 0;border-radius:8px;border:0;font-size:16px";
 d.innerHTML=`<div style="width:100%;max-width:340px"><h2>DalalLens login</h2><p>We will send a code to your WhatsApp.</p>
 <input id="dlph" type="tel" autocomplete="tel" placeholder="WhatsApp number" style="${box};background:#fff;color:#111">
 <input id="dlcode" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="6-digit code" style="${box};background:#fff;color:#111;display:none">
 <button id="dlgo" style="${box};background:#25d366;color:#04220f;font-weight:600">Send code</button><p id="dlmsg" role="alert"></p></div>`;
 document.body.appendChild(d);
 const $=i=>d.querySelector("#"+i);let sent=false;
 $("dlph").oninput=()=>{sent=false;$("dlcode").style.display="none";$("dlgo").textContent="Send code"};
 $("dlgo").onclick=async()=>{
  $("dlgo").disabled=true;$("dlmsg").textContent="Please wait…";
  try{
   const r=await fetch("/api/auth/"+(sent?"verify":"send"),{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({phone:$("dlph").value,code:$("dlcode").value})});
   const j=await r.json();
   if(!r.ok)$("dlmsg").textContent=j.error||"Something went wrong.";
   else if(sent){location.reload();return}
   else{sent=true;$("dlcode").style.display="";$("dlgo").textContent="Log in";$("dlmsg").textContent="Code sent on WhatsApp. It works for 5 minutes."}
  }catch(e){$("dlmsg").textContent="No connection. Try again."}
  $("dlgo").disabled=false;
 };
}
if(document.readyState==="loading")addEventListener("DOMContentLoaded",ui);else ui();
})();
