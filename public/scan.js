// Pulse page scanner. Candidates come from the daily table (end of day); price and change are refreshed live.
(()=>{
 let dd=null,live={},at=0,busy=false,last="";
 const LISTS=[
  ["Price spike on high volume",r=>r.vx>=2&&r.chg>=3,r=>r.vx],
  ["Heavy selling on high volume",r=>r.vx>=2&&r.chg<=-3,r=>r.vx],
  ["Turnaround confirmed: higher low, then above the last high",r=>r.tr===2,r=>r.tov],
  ["Possible bottom: higher low, not yet confirmed",r=>r.tr===1,r=>r.tov]];
 function lists(){
  const all=Object.entries(dd.rows).map(([s,a])=>{const r={s};dd.cols.forEach((c,i)=>r[c]=a[i]);return r}).filter(r=>r.tov>=5&&r.px>=20);
  return LISTS.map(([t,f,k])=>[t,all.filter(f).sort((a,b)=>k(b)-k(a)).slice(0,8)]);
 }
 async function load(){
  if(busy||Date.now()-at<60000)return;busy=true;
  try{
   if(!dd){const r=await fetch("/dd.bin?"+Math.floor(Date.now()/36e5));dd=JSON.parse(await new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).text())}
   const syms=[...new Set(lists().flatMap(x=>x[1].map(r=>r.s)))];
   if(syms.length){const r=await fetch("/api/quotes?symbols="+encodeURIComponent(syms.join(",")));if(r.ok)live=(await r.json()).quotes||{}}
  }catch(e){console.error(e)}
  at=Date.now();busy=false;
 }
 const pct=v=>v==null?"–":`<span class="${v>=0?"up":"dn"}">${v>=0?"+":""}${v.toFixed(1)}%</span>`;
 function html(){
  if(!dd)return"<h3>Stock scanner</h3><p class=\"d\">Loading…</p>";
  const ready=dd.cols.includes("vx");
  return`<h3>Stock scanner</h3><p class="d">Found from the daily data of ${esc(String(dd.asOf||dd.updated||"the last update").slice(0,10))}. Price and today's move are live where available. Stocks trading ₹5 crore a day or more. A screen, not advice.</p>${ready?lists().map(([t,a])=>`<h4>${t} (${a.length})</h4>${a.map(r=>{const q=live[r.s];return`<div class="td" data-s="${esc(r.s)}" onclick="openStock(this.dataset.s)" style="cursor:pointer;display:flex;justify-content:space-between;gap:8px"><b>${esc(r.s)}</b><span>₹${q?.price??r.px} ${pct(q?.chg??r.chg)} <span class="k">vol ${r.vx??"–"}×</span></span></div>`}).join("")||'<p class="k">None in this data.</p>'}`).join(""):'<p class="wn">The scanner starts after the next daily data update.</p>'}`;
 }
 setInterval(()=>{
  let e=document.getElementById("dlscan");
  if(typeof tab==="undefined"||tab!=="Pulse"){e?.remove();last="";return}
  if(!e){e=document.createElement("div");e.id="dlscan";e.className="card";e.style.cssText="max-width:1068px;margin:0 auto 90px;width:calc(100% - 32px);box-sizing:border-box";document.getElementById("app").after(e);last=""}
  load();const t=html();if(t!==last)e.innerHTML=last=t;
 },1500);
})();
