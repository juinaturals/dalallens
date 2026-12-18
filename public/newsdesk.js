// News Impact: scans market, global and per-holding headlines and shows the likely effect on each holding.
// Rule-based (keywords and sector links). It is a reading aid, not a price forecast.
(function(){
if(!TABS.includes("News Impact"))TABS.push("News Impact");ICON["News Impact"]="🛰️";
const THEMES=[["crude","Crude oil",/\b(crude|brent|oil prices?|opec)\b/i],["rates","Interest rates",/\b(rate (cut|hike)s?|repo|rbi|fed\b|interest rates?|inflation|cpi|yields?)\b/i],
["rupee","Rupee",/\b(rupee|dollar index)\b/i],["trade","Tariffs and trade",/\b(tariffs?|trade war|sanctions?|export curbs?)\b/i],["war","Geopolitics",/\b(war|missile|ceasefire|airstrikes?|border tensions?)\b/i],
["rule","Regulation",/\b(sebi|probe|penalty|ban|fraud|raid|investigation)\b/i],["result","Results",/\b(q[1-4]|results?|earnings|profit|revenue|guidance)\b/i],["order","Orders and deals",/\b(orders?|contract|deal|acquisition|stake|buyback|dividend|bonus)\b/i]];
const UP=/\b(surges?|jumps?|rises?|rall(y|ies)|hikes?|climbs?|spikes?|soars?|gains?|higher|weakens?|slumps? against)\b/i,DOWN=/\b(falls?|drops?|slumps?|cuts?|slides?|eases?|plunges?|declines?|lower|sinks?|tanks?|crash(es)?)\b/i;
// theme -> [sector pattern, effect when the thing goes UP, reason]
const LINK={crude:[[/auto|paint|chem|aviation|airline|tyre/i,-1,"higher input and fuel costs"],[/energy|oil|gas/i,1,"better realisations for oil producers"]],
rates:[[/real|auto|nbfc|housing|financ/i,-1,"higher borrowing costs"],[/bank/i,0.5,"wider lending spreads"]],
rupee:[[/it|software|pharma|health/i,1,"export earnings gain from a weaker rupee"]],trade:[[/it|pharma|metal|textile|auto/i,-1,"export demand or margins at risk"]],
war:[[/energy|oil|defen/i,1,"supply risk or defence demand"],[/./,-0.5,"risk-off mood in markets"]]};
const ND={at:0,busy:false,hold:[],mkt:[],f:"All"};
const SEEN=new Set();let UN=null;
const esc=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const get=q=>fetch("/api/news?q="+encodeURIComponent(q)).then(r=>r.ok?r.json():null).then(x=>x&&x.items||null).catch(()=>null);
const age=d=>{const h=(Date.now()-new Date(d))/36e5;return h<1?"just now":h<24?Math.round(h)+"h ago":Math.round(h/24)+"d ago"};
const rec=d=>(Date.now()-new Date(d))/36e5<24?1:.6;
const themes=t=>THEMES.filter(x=>x[2].test(t)).map(x=>x[0]);
const dir=t=>UP.test(t)&&!DOWN.test(t)?1:DOWN.test(t)&&!UP.test(t)?-1:0;
function effect(it,sector){ // market headline -> effect on one sector
 let e=0,why=[];const d=dir(it.title);if(!d)return{e,why};
 for(const th of themes(it.title))for(const[rx,s,w]of LINK[th]||[])if(rx.test(sector)){e+=s*d;why.push(w+(d>0?"":" easing"))}
 return{e,why:why.slice(0,1)}}
async function uni(){if(UN)return UN;try{UN=Object.fromEntries((await (await fetch("universe.json")).json()).map(x=>[x.symbol,x]))}catch(e){UN={}}return UN}
async function refresh(){
 if(ND.busy)return;ND.busy=true;if(tab==="News Impact")render();
 const U=await uni(),hs=(typeof H!=="undefined"?H:[]).slice(0,15);
 const MQ=[["India","Sensex Nifty market today"],["India","RBI SEBI India economy"],["Global","global markets Fed crude oil Wall Street"]];
 const mk=(await Promise.all(MQ.map(async([s,q])=>(await get(q)||[]).slice(0,12).map(x=>({...x,scope:s}))))).flat();
 const seen=new Set();ND.mkt=mk.filter(x=>x.title&&!seen.has(x.title)&&seen.add(x.title)).sort((a,b)=>new Date(b.date)-new Date(a.date)).slice(0,24);
 const out=[];
 for(let i=0;i<hs.length;i+=4)out.push(...await Promise.all(hs.slice(i,i+4).map(async h=>{
  const u=U[h.s]||{},sector=u.sector||"",items=(await get((u.name||h.s)+" share"))||[],mine=items.slice(0,8);
  let S=0;mine.forEach(x=>S+=Math.max(-2,Math.min(2,x.score))*rec(x.date));
  let M=0;const why=[];ND.mkt.forEach(x=>{const r=effect(x,sector);M+=r.e*rec(x.date);if(r.e)why.push({t:x.title,w:r.why[0],e:r.e,l:x.link})});
  const net=S+M*.5,n=mine.length+why.length;
  return{s:h.s,name:u.name||h.s,sector,val:h.q*h.a,net,mine,why:why.slice(0,2),conf:n>=6?"Medium":n>=3?"Low to medium":"Low"}})));
 ND.hold=out.sort((a,b)=>Math.abs(b.net)-Math.abs(a.net));ND.at=Date.now();ND.busy=false;
 let flagged=0;
 ND.hold.forEach(h=>{if(Math.abs(h.net)>=2){flagged++;const k=h.s+(h.net>0?"+":"-")+(h.mine[0]||{}).title;if(!SEEN.has(k)){SEEN.add(k);toast(`${h.s}: ${h.net>0?"positive":"negative"} news flow. Open News Impact.`,h.net>0?"ok":"warn")}}});
 dlSbBadge("News Impact",flagged);if(tab==="News Impact")render();
}
const chip=(l,on)=>`<button class="chip ${on?"on":""}" onclick="ND_f('${l}')">${l}</button>`;
window.ND_f=f=>{ND.f=f;render()};window.ND_refresh=()=>{ND.at=0;refresh()};
function lbl(n){return n>=1.5?["Positive","up","Upside bias for the next few days"]:n<=-1.5?["Negative","dn","Downside risk for the next few days"]:["Neutral","","No clear lean from headlines"]}
function page(){
 const hold=ND.hold.length?ND.hold.map(h=>{const[l,c,lean]=lbl(h.net);
  return`<div class="card"><div class="row" style="justify-content:space-between"><b>${esc(h.s)}</b><span class="${c}"><b>${l}</b></span></div>
  <p class="d" style="margin:2px 0">${esc(h.name)}${h.sector?" · "+esc(h.sector):""}</p>
  <p style="margin:6px 0"><b>${lean}.</b> Confidence: ${h.conf}.</p>
  ${h.mine.slice(0,2).map(x=>`<p class="d" style="margin:3px 0">• ${x.link?`<a href="${esc(x.link)}" target="_blank" rel="noopener">${esc(x.title)}</a>`:esc(x.title)} <span style="opacity:.6">${age(x.date)}</span></p>`).join("")}
  ${h.why.map(x=>`<p class="d" style="margin:3px 0">🌐 Market news: ${esc(x.w)} (${x.e>0?"helps":"hurts"} ${esc(h.sector)}) — ${esc(x.t)}</p>`).join("")}
  ${h.mine.length||h.why.length?"":'<p class="d">No fresh headlines found in the last 7 days.</p>'}</div>`}).join(""):`<div class="card">${ND.busy?"Scanning headlines for your holdings…":(typeof H!=="undefined"&&H.length?"Tap Scan now.":"Add holdings in Portfolio to see how news affects them.")}</div>`;
 const mk=ND.mkt.filter(x=>ND.f==="All"||x.scope===ND.f).map(x=>{const d=x.score>0?"🟢":x.score<0?"🔴":"⚪",t=themes(x.title).map(k=>THEMES.find(y=>y[0]===k)[1]).join(", ");
  return`<p class="d" style="margin:6px 0">${d} ${x.link?`<a href="${esc(x.link)}" target="_blank" rel="noopener">${esc(x.title)}</a>`:esc(x.title)}<br><span style="opacity:.6">${x.scope} · ${age(x.date)}${t?" · "+esc(t):""}</span></p>`}).join("");
 return`<div class="card"><div class="row" style="justify-content:space-between"><h3 style="margin:0">News impact on your holdings</h3><button class="btn" onclick="ND_refresh()" ${ND.busy?"disabled":""}>${ND.busy?"Scanning…":"Scan now"}</button></div>
 <p class="d">${ND.at?"Updated "+age(ND.at)+". Rescans every 20 minutes while this page is open.":"Not scanned yet."} The lean comes from headline wording and sector links (for example crude up hurts paints and airlines). It is not a price forecast. Educational only, not investment advice.</p></div>
 ${hold}<div class="card"><h3>Market and global headlines</h3><div class="row" style="margin-bottom:6px">${["All","India","Global"].map(f=>chip(f,ND.f===f)).join("")}</div>${mk||'<p class="d">Loading…</p>'}</div>`}
const r0=render;render=function(){if(tab==="News Impact"){nav();$("app").innerHTML=page();if(!ND.at&&!ND.busy)refresh();return}r0()};
setTimeout(()=>{if(typeof H!=="undefined"&&H.length&&!ND.at)refresh()},5000);
setInterval(()=>{if(document.visibilityState==="visible")refresh()},20*60*1000);
})();
