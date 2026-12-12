// v37: one price for every screen. Live quote for every holding, broker LTP (file or pasted Console list), never a silent cost fallback.
(()=>{
const HQ={},AL={SBINIFTY50:["SETFNIF50"],SETFNIF50:["SBINIFTY50"]},N=v=>+String(v).replace(/,/g,"");let busy=0,tried=0;
const mode=()=>ls("dl_pxsrc")||"live",bl=s=>(ls("dl_ltp")||{})[s],uni=s=>get(s)?.price??window.dlAll?.[s]?.p;
const qd=q=>q?.t?new Date(q.t+19800000).toISOString().slice(0,10):"";
window.dlPx=s=>{const b=bl(s),q=HQ[s],u=uni(s);if(mode()==="broker"&&b&&b.d>=(q?.t||0))return b.p;
 if(q&&q.c&&!isOpen()&&q.cd===qd(q))return q.c;return q?.p||u||b?.p||0};
window.dlParseConsole=t=>String(t).split(/(?=Qty\.\s*[\d,]+\s*•)/).map(b=>{const m=b.match(/Qty\.\s*([\d,.]+)\s*•\s*Buy avg\.\s*([\d,.]+)/),s=b.split(/\r?\n/).map(x=>x.trim()).find(x=>/^[A-Z][A-Z0-9&-]{1,19}$/.test(x)),i=b.match(/Invested\s*([\d,.]+)/),l=b.match(/LTP\s*([\d,.]+)/);if(!m||!s||!i)return null;const q=N(m[1]);return{s:s.replace(/-(EQ|BE|BL|SM|E)$/,""),i:"",q,a:N(i[1])/q,l:l?N(l[1]):0}}).filter(Boolean);
window.dlBrokerPaste=()=>{const R=dlParseConsole($("bp").value);if(!R.length)return alert("No holdings found. Paste the Holdings list from Console, starting at the first 'Qty.' line.");const m={};R.forEach(x=>x.l>0&&(m[x.s]={p:x.l,d:Date.now()}));ls("dl_ltp",m);ls("dl_pxsrc","broker");BR.rows=R;BR.name="pasted Console holdings";render()};
async function hq(force){if(busy||(!force&&Date.now()-tried<45e3)||!H.length)return;busy=1;tried=Date.now();
 try{const S=[...new Set(H.flatMap(h=>[h.s,...(AL[h.s]||[])]))],J={};
  const grab=async arr=>{for(let i=0;i<arr.length;i+=40){try{const r=await fetch("/api/ltp?symbols="+encodeURIComponent(arr.slice(i,i+40).join(",")));if(r.ok){const j=await r.json();Object.assign(J,j.quotes||{})}}catch(e){}}};
  await grab(S);
  const miss=S.filter(k=>!(J[k]?.price>0));if(miss.length&&miss.length<=60){for(const k of miss){try{const r=await fetch("/api/ltp?symbols="+encodeURIComponent(k));if(r.ok){const j=await r.json();Object.assign(J,j.quotes||{})}}catch(e){}}}
  for(const h of H)for(const k of[h.s,...(AL[h.s]||[])]){const x=J[k];if(x?.price>0){HQ[h.s]={p:x.price,t:(x.t||0)*1000,c:x.c,cd:x.cd,chg:x.chg,pv:x.prev};break}}
  const a=document.activeElement;busy=0;if(tab==="Portfolio"&&(!a||a.tagName!=="INPUT"))render()}catch(e){busy=0}}
window.dlPxMode=m=>{ls("dl_pxsrc",m);render()};
const ist=t=>new Date(t+19800000),lastDay=()=>{let t=Date.now()+19800000;const d=new Date(t);if(d.getUTCHours()*60+d.getUTCMinutes()<555)t-=864e5;while([0,6].includes(new Date(t).getUTCDay()))t-=864e5;return new Date(t).toISOString().slice(0,10)};
const card=()=>{if(!H.length)return"";hq();const nc=H.filter(h=>{const q=HQ[h.s];return q&&q.c&&!isOpen()&&q.cd===qd(q)}).length;const k=H.map(h=>({s:h.s,l:HQ[h.s]?1:0,u:uni(h.s)?1:0,p:dlPx(h.s)})),nl=k.filter(x=>x.l).length,none=k.filter(x=>!x.p).map(x=>x.s),B=ls("dl_ltp")||{},hasB=Object.keys(B).length,m=mode(),ts=H.map(h=>HQ[h.s]?.t).filter(Boolean),old=ts.length&&Math.min(...ts),od=old&&ist(old).toISOString().slice(0,10),stale=old&&od<lastDay(),bd=hasB&&new Date(Math.max(...Object.values(B).map(x=>x.d))).toLocaleString("en-IN");
 return`<div class="card"><h3>Price source</h3><p class="d">${nl}/${k.length} holdings have a live quote${ts.length?` (oldest quote ${od})`:""}. Using: <b>${m==="broker"&&hasB?"Console LTP saved "+bd:(nc?"NSE official closing prices":"live quotes")}</b>${nc&&m!=="broker"?` (${nc}/${k.length}, same as Zerodha)`:""}.${stale?` <span class="wn">Quotes are older than the last trading day (${lastDay()}). The price feed is lagging, so use the Console LTP below for exact figures.</span>`:""}${(()=>{const sn=H.filter(h=>!HQ[h.s]).map(h=>h.s);return sn.length?` <span class="wn">No live quote for ${sn.map(esc).join(", ")}; using last snapshot.</span>`:""})()}${none.length?` <span class="wn">No price for ${none.map(esc).join(", ")}; counted at cost.</span>`:""}</p>
 ${hasB?`<button class="chip" onclick="dlPxMode('${m==="broker"?"live":"broker"}')">Switch to ${m==="broker"?"live quotes":"Console LTP"}</button>`:'<p class="d">To match Console to the rupee, paste its Holdings list or load its Holdings file under "Check against your broker".</p>'}</div>`};
const r0=render;render=function(){r0();if(tab==="Portfolio")$("app")?.insertAdjacentHTML("afterbegin",card())};
window.dlHQ=HQ;window.dlHQfetch=f=>hq(f);
})();
render();
