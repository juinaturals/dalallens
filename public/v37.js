// v37: one price for every screen. Live quote for every holding (ETFs and stocks outside the screener too), optional broker LTP, never a silent cost fallback.
(()=>{
const HQ={},AL={SBINIFTY50:["SETFNIF50"],SETFNIF50:["SBINIFTY50"]};let busy=0,tried=0;
const mode=()=>ls("dl_pxsrc")||"live",bl=s=>(ls("dl_ltp")||{})[s]?.p,uni=s=>get(s)?.price;
window.dlPx=s=>{const b=bl(s),q=HQ[s]?.p,u=uni(s);return(mode()==="broker"?b||q||u:q||u||b)||0};
async function hq(){if(busy||Date.now()-tried<45e3||!H.length)return;busy=1;tried=Date.now();
 try{const S=[...new Set(H.flatMap(h=>[h.s,...(AL[h.s]||[])]))],r=await fetch("/api/quotes?symbols="+encodeURIComponent(S.join(",")));if(!r.ok)throw 0;const j=await r.json();
  for(const h of H)for(const k of[h.s,...(AL[h.s]||[])]){const x=j.quotes?.[k];if(x?.price>0){HQ[h.s]={p:x.price,t:Date.now()};break}}
  const a=document.activeElement;busy=0;if(tab==="Portfolio"&&(!a||a.tagName!=="INPUT"))render()}catch(e){busy=0}}
window.dlPxMode=m=>{ls("dl_pxsrc",m);render()};
const card=()=>{if(!H.length)return"";hq();const k=H.map(h=>({s:h.s,l:HQ[h.s]?1:0,b:bl(h.s)?1:0,u:uni(h.s)?1:0,p:dlPx(h.s)})),nl=k.filter(x=>x.l).length,none=k.filter(x=>!x.p).map(x=>x.s),hasB=k.some(x=>x.b),m=mode();
 return`<div class="card"><h3>Price source</h3><p class="d">${nl}/${k.length} holdings have a live quote${nl<k.length?`; others use the daily snapshot${D.updated?" of "+new Date(D.updated).toLocaleString("en-IN"):""}`:""}. Using: <b>${m==="broker"&&hasB?"your broker's LTP file":"live quotes"}</b>.${none.length?` <span class="wn">No price for ${none.map(esc).join(", ")}; they are counted at cost.</span>`:""}</p>
 ${hasB?`<button class="chip" onclick="dlPxMode('${m==="broker"?"live":"broker"}')">Switch to ${m==="broker"?"live quotes":"broker LTP file"}</button>`:'<p class="d">To match Console to the rupee, load its Holdings file under "Check against your broker"; its prices become available here.</p>'}</div>`};
const r0=render;render=function(){r0();if(tab==="Portfolio")$("app")?.insertAdjacentHTML("afterbegin",card())};
})();
render();
