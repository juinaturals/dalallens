// Daily brief: what changed for your holdings. Patterns come from the nightly scan, dates from the results calendar, news from News Impact.
// Reading aid only, not advice. Confirmed patterns on holdings are also added to the Alert centre.
(function(){
if(!TABS.includes("Daily Brief"))TABS.push("Daily Brief");ICON["Daily Brief"]="☀️";
const PK="dl_admin_pw",S={tg:"",at:0,busy:false,pat:[],cal:[],asof:0,err:""};
const esc=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const f2=n=>n==null?"–":Number(n).toFixed(2);
async function load(){
 S.busy=true;S.err="";
 try{
  const hs=(typeof H!=="undefined"?H:[]).map(h=>h.s),[pd,cal]=await Promise.all([fetch("patterns-daily.json").then(r=>r.json()).catch(()=>null),fetch("calendar.json").then(r=>r.json()).catch(()=>[])]);
  if(!pd)S.err="The nightly pattern scan is not available yet.";
  S.asof=pd?pd.asof:0;S.pat=pd?pd.rows.filter(r=>hs.includes(r.s)):[];
  const t0=new Date().toISOString().slice(0,10),t1=new Date(Date.now()+14*864e5).toISOString().slice(0,10);
  S.cal=(cal||[]).filter(c=>hs.includes(c.s)&&c.d>=t0&&c.d<=t1).sort((a,b)=>a.d.localeCompare(b.d));
  if(window.DLInbox)S.pat.forEach(r=>r.l.filter(x=>x.c).forEach(x=>DLInbox.add({id:"pat:"+r.s+":"+x.n+":"+S.asof,kind:"pattern",symbol:r.s,text:r.s+": "+x.n+" has broken its trigger ("+(x.d>0?"bullish":"bearish")+"). Trigger "+f2(x.tr)+", target "+f2(x.tg)+", fails at "+f2(x.st)+".",at:Date.now()})));
 }catch(e){S.err="Could not build the brief. Try again."}
 S.at=Date.now();S.busy=false;if(tab==="Daily Brief")render();
}
async function owner(path,body){
 let p="";try{p=sessionStorage.getItem(PK)||""}catch(e){}
 if(!p){const v=typeof prompt==="function"?prompt("Owner passcode (the ADMIN_PASSCODE secret in Cloudflare)"):"";if(!v)return null;p=v.trim();try{sessionStorage.setItem(PK,p)}catch(e){}}
 try{const r=await fetch(path,{method:"POST",headers:{"content-type":"application/json","x-passcode":p},body:JSON.stringify(body||{})}),j=await r.json().catch(()=>({}));
  if(r.status===401){try{sessionStorage.removeItem(PK)}catch(e){}j.error=j.error==="Wrong passcode"?"Wrong passcode. Try again.":"Passcode needed."}return{ok:r.ok&&j.ok!==false,j}}
 catch(e){return{ok:false,j:{error:"Could not reach the server."}}}}
window.DLBriefTG=async function(k){
 const syms=(typeof H!=="undefined"?H:[]).map(h=>h.s);
 if(k!=="send"&&k!=="off"&&!syms.length){S.tg="Add holdings in Portfolio first.";if(tab==="Daily Brief")render();return}
 S.tg="Working…";if(tab==="Daily Brief")render();
 const r=k==="send"?await owner("/api/brief/send"):await owner("/api/brief/prefs",{syms,on:k!=="off"});
 S.tg=!r?"Cancelled.":r.ok?(k==="send"?(r.j.skipped?"Nothing to report right now ("+r.j.skipped+").":"Sent. Check Telegram now."):k==="off"?"Morning brief turned off.":"On. "+r.j.count+" holdings saved. You will get the brief at about 9:00 am on weekdays."):(r.j.error||"Something went wrong.")+" "+(r.j.hint||"");
 if(tab==="Daily Brief")render()};
function page(){
 const d=new Date().toLocaleDateString("en-IN",{weekday:"long",day:"numeric",month:"long"}),n=typeof H!=="undefined"?H.length:0,N=window.DLNews&&DLNews.get();
 if(!n)return`<div class="card"><h3 style="margin:0">Daily brief</h3><p class="d">Add your holdings in Portfolio and this page will show what changed for them: patterns, results dates and news.</p></div>`;
 const pats=S.pat.length?S.pat.map(r=>`<p style="margin:8px 0"><b><a href="chart.html?s=${encodeURIComponent(r.s)}" target="_blank" rel="noopener">${esc(r.s)}</a></b> ₹${f2(r.px)} <span class="d">${esc(r.tr||"")}</span><br>`+
   r.l.map(x=>`<span class="${x.d>0?"up":"dn"}">${esc(x.n)}</span> <span class="d">${x.c?"broke its trigger":"still forming"}. Trigger ${f2(x.tr)}, target ${f2(x.tg)}, fails at ${f2(x.st)}</span>`).join("<br>")+(r.c.length?`<br><span class="d">Candles: ${esc(r.c.join(", "))}</span>`:"")+"</p>").join(""):`<p class="d">${S.busy?"Loading…":"No chart or candle patterns on your holdings in the latest scan."}</p>`;
 const cal=S.cal.length?S.cal.map(c=>`<p style="margin:6px 0"><b>${esc(c.s)}</b> reports results on ${new Date(c.d+"T00:00:00").toLocaleDateString("en-IN",{weekday:"short",day:"numeric",month:"short"})}</p>`).join(""):`<p class="d">${S.busy?"Loading…":"No results dates for your holdings in the next 14 days."}</p>`;
 const flagged=N&&N.at?N.hold.filter(h=>Math.abs(h.net)>=1.5):[];
 const news=!N||!N.at?`<p class="d">News has not been scanned yet. <button class="btn" onclick="go('News Impact')">Open News Impact</button></p>`:flagged.length?flagged.map(h=>`<p style="margin:6px 0"><b>${esc(h.s)}</b> <span class="${h.net>0?"up":"dn"}">${h.net>0?"positive":"negative"} news flow</span> <span class="d">${esc(h.conf.reason||"")}</span></p>`).join(""):`<p class="d">No strong news flow on your holdings in the last scan.</p>`;
 return`<div class="card"><h3 style="margin:0">Daily brief</h3><p class="d">${d}. Patterns use closes up to ${S.asof?new Date(S.asof*1000).toLocaleDateString("en-IN",{day:"numeric",month:"short"}):"the last scan"}. A reading aid, not advice.</p>${S.err?`<p class="dn">${esc(S.err)}</p>`:""}</div>
 <div class="card"><h3>Patterns on your holdings</h3>${pats}<p><a class="btn" href="patternreview.html">Review all patterns</a></p></div>
 <div class="card"><h3>Results in the next 14 days</h3>${cal}</div>
 <div class="card"><h3>News on your holdings</h3>${news}</div>
 <div class="card"><h3>Telegram morning brief</h3><p class="d">Get this brief on Telegram at about 9:00 am on weekdays. It uses the Telegram bot you set up for alerts. Tap Update after you change your holdings.</p><p><button class="btn" onclick="DLBriefTG(\'on\')">Turn on or update</button> <button class="btn" onclick="DLBriefTG(\'send\')">Send a test now</button> <button class="btn" onclick="DLBriefTG(\'off\')">Turn off</button></p>${S.tg?`<p class="d">${esc(S.tg)}</p>`:""}</div>
 <div class="card"><h3>Practice</h3><p class="d">Review your trades and habits.</p><p><a class="btn" href="paper.html">Open paper trading</a></p></div>`;
}
const r0=render;render=function(){if(tab==="Daily Brief"){nav();$("app").innerHTML=page();if(!S.at&&!S.busy)load();return}r0()};
})();
