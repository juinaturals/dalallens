// Market health, position size, tax timing, backup/restore
function market(){const a=deep("NIFTYBEES");if(!a||a.err)return"";const d=a.ctx.dirs,bad=d.W<0;
return`<div class="card"><b>Market (Nifty ETF): <span class="${bad?"dn":"up"}">${bad?"Weak: add slowly, keep more cash":"Supportive"}</span></b><br><span class="k">Monthly: ${a.ctx.labels.M} · Weekly: ${a.ctx.labels.W} · Daily: ${a.ctx.labels.D}</span></div>`}
const capital=()=>H.reduce((t,h)=>t+h.q*(get(h.s)?.price||h.a),0)||AMT;
const baseReport=report;
report=function(k){const a=deep(k);let x="";if(false&&a&&!a.err&&RV.side=="bull"){/* position size now comes only from the Buy plan, so there is one number */const p=a.plan.bull,c=capital(),q=Math.max(0,Math.floor(Math.min(c*0.01/(p.trigger-p.stop),c*Math.min(10,CAP)/100/p.trigger)));
x=`<div class="card"><b>Position size: ${q} shares</b> (≈₹${f(q*p.trigger)}) at ₹${f(p.trigger,1)}, stop ₹${f(p.stop,1)}<br><span class="k">Risks about 1% of ₹${f(c)} or less if the stop fills, and stays within your per-stock limit.</span></div>`}return x+baseReport(k)};
function taxCard(){const now=Date.now(),r=H.filter(h=>h.d).map(h=>({h,left:Math.ceil((new Date(h.d).setFullYear(new Date(h.d).getFullYear()+1)-now)/864e5)+1,g:get(h.s)?(get(h.s).price/h.a-1)*100:null})).filter(x=>x.left>0).sort((a,b)=>a.left-b.left);
return`<div class="card"><h3>Before you sell: tax timing</h3>${r.map(x=>`<p>${esc(x.h.s)} (${x.h.q}): long-term in <b>${x.left} days</b> ${pc(x.g)}</p>`).join("")||'<p class="d">No dated lots under 12 months.</p>'}<p class="d">${H.some(h=>!h.d)?"Some holdings have no buy date, so they are not checked. ":""}Listed shares sold within 12 months are taxed as short-term. A gain close to 12 months old may be worth waiting for, unless the stop is hit.</p></div>`}
function backup(){const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([JSON.stringify({holds:H,watch:WL,alerts:AL})],{type:"application/json"}));a.download="dalallens-backup.json";a.click()}
async function restore(i){try{const x=JSON.parse(await i.files[0].text());if(!Array.isArray(x.holds))throw 0;if(!confirm("Replace holdings, watchlist and alerts with this backup?"))return;
ls("dl_holds",x.holds.filter(h=>SYMRE.test(h.s)&&h.q>0&&h.a>0).map(h=>({s:h.s,q:+h.q,a:+h.a,d:pd(h.d)})));ls("dl_watch",(x.watch||[]).filter(s=>SYMRE.test(s)));ls("dl_alerts",(x.alerts||[]).filter(a=>SYMRE.test(a.s)&&a.p>0).map(a=>({s:a.s,p:+a.p,up:!!a.up})));location.reload()}catch(e){alert("This is not a DalalLens backup file.")}}
const render9=render;render=function(){const keep=["as","ap","ad"].map(i=>[i,tab=="Alerts"&&$(i)?.value]);render9();
for(const[i,v]of keep)if(v&&$(i))$(i).value=v;
if(["My Analysis","Builder","Reversals"].includes(tab))$("app").insertAdjacentHTML("afterbegin",market());
if(tab=="My Analysis"&&H.length)$("app").insertAdjacentHTML("beforeend",taxCard());
if(tab=="Portfolio")$("app").insertAdjacentHTML("beforeend",`<div class="card"><h3>Backup / move to another device</h3><p class="d">Your data lives only in this browser.</p><div class="row"><button class="btn" onclick="backup()">Download backup</button><label>Restore<input type="file" accept=".json" onchange="restore(this)" style="width:220px"></label></div></div>`)};
nav();render();
