// Pulse scanner. Stocks are picked from end-of-day data; price, change and today's volume are refreshed live.
(()=>{
 let dd=null,all=[],live={},sel=0,at=0,busy=false,err="",last="";
 const L=[
  ["Volume spike up","Up 3% or more on at least twice the usual volume.",r=>r.vx>=2&&r.chg>=3,r=>r.vx],
  ["Heavy selling","Down 3% or more on at least twice the usual volume.",r=>r.vx>=2&&r.chg<=-3,r=>r.vx],
  ["Bottoming","Still lower highs and lows, but no new low for 10 days. Early and risky.",r=>r.tr===1,r=>r.tov],
  ["Higher low","The fall has made a higher low. Not confirmed yet.",r=>r.tr===2,r=>r.tov],
  ["Breakout","Higher low, then a close above the last lower high.",r=>r.tr===3,r=>r.tov],
  ["New uptrend","Higher high and higher low after a fall.",r=>r.tr===4,r=>r.tov]];
 const pick=i=>all.filter(L[i][2]).sort((a,b)=>L[i][3](b)-L[i][3](a));
 async function load(){
  if(busy||Date.now()-at<60000)return;busy=true;const want=sel;
  try{
   if(!dd){const r=await fetch("/dd.bin?"+Math.floor(Date.now()/36e5));dd=JSON.parse(await new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).text());
    all=Object.entries(dd.rows).map(([s,a])=>{const r={s};dd.cols.forEach((c,i)=>r[c]=a[i]);return r}).filter(r=>r.tov>=5&&r.px>=20)}
   const syms=pick(want).slice(0,20).map(r=>r.s);
   if(syms.length){const r=await fetch("/api/ltp?symbols="+encodeURIComponent(syms.join(",")));if(!r.ok)throw r.status;Object.assign(live,(await r.json()).quotes||{})}
   err="";
  }catch(e){console.error(e);err=dd?"Live prices are unavailable, so these are closing prices.":"Could not load the scanner data. It will retry in a minute."}
  busy=false;at=want===sel?Date.now():0;
 }
 function row(r){
  const q=live[r.s],chg=q?.chg??r.chg,now=q?.v&&r.vol?q.v/r.vol:null;
  return`<div data-s="${esc(r.s)}" style="cursor:pointer;display:flex;justify-content:space-between;gap:8px;padding:10px 0;border-top:1px solid rgba(128,128,128,.25)"><span><b>${esc(r.s)}</b> <a class="k" href="chart.html?s=${encodeURIComponent(r.s)}" target="_blank">Chart</a><br><span class="k">${now!=null?`Volume today ${now.toFixed(1)}×`:`Volume last close ${r.vx??"–"}×`}</span></span><span style="text-align:right">₹${q?.price??r.px}<br>${chg==null?"–":`<span class="${chg>=0?"up":"dn"}">${chg>=0?"+":""}${(+chg).toFixed(1)}%</span>`}</span></div>`;
 }
 function html(){
  if(!dd)return`<h3>Stock scanner</h3><p class="d">${err||"Loading…"}</p>`;
  if(!dd.cols.includes("vx"))return`<h3>Stock scanner</h3><p class="wn">No scan yet. Run “Update market data” in GitHub Actions once.</p>`;
  const x=pick(sel);
  return`<h3>Stock scanner</h3><div>${L.map((l,i)=>`<button class="chip${i===sel?" on":""}" aria-pressed="${i===sel}" data-i="${i}" style="margin:0 6px 6px 0${i===sel?";outline:2px solid currentColor":""}">${l[0]} ${pick(i).length}</button>`).join("")}</div><p class="d">${L[sel][1]}</p>${err?`<p class="wn">${err}</p>`:""}${x.slice(0,20).map(row).join("")||'<p class="k">No stocks match today.</p>'}<p class="k">Picked from data of ${esc(String(dd.asOf).slice(0,10))}. Prices may be about 15 minutes late. Stocks trading ₹5 crore a day or more. A screen, not advice.</p><button class="chip" data-rv="1">Open reversal grades</button> <a class="chip" href="patterns.html" target="_blank">Find chart patterns</a>`;
 }
 setInterval(()=>{
  let e=document.getElementById("dlscan");
  if(typeof tab==="undefined"||tab!=="Pulse"){e?.remove();last="";return}
  if(!e){e=document.createElement("div");e.id="dlscan";e.className="card";e.style.cssText="max-width:1068px;margin:0 auto 90px;width:calc(100% - 32px);box-sizing:border-box";document.getElementById("app").after(e);last="";
   e.onclick=ev=>{if(ev.target.closest("a"))return;const t=ev.target.closest("[data-i],[data-s],[data-rv]");if(!t)return;if(t.dataset.i){sel=+t.dataset.i;at=0;e.innerHTML=last=html();load()}else if(t.dataset.s)openStock(t.dataset.s);else go("Reversals")}}
  load();const h=html();if(h!==last)e.innerHTML=last=h;
 },1500);
})();
