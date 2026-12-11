// v27: bug fixes.
(()=>{
// History requests are shared between screens, and retried when the server says it is busy (60 a minute limit)
const f0=window.fetch.bind(window),seen=new Map(),wait=ms=>new Promise(r=>setTimeout(r,ms));
const again=async u=>{for(let i=0;;i++){const r=await f0(u);if(r.ok||![429,503].includes(r.status)||i>=3)return r;await wait(21000)}};
window.fetch=(u,o)=>{if(typeof u!=="string"||!u.startsWith("/api/history/")||o)return f0(u,o);
 if(!seen.has(u))seen.set(u,again(u).then(r=>{if(!r.ok)seen.delete(u);return r},e=>{seen.delete(u);throw e}));return seen.get(u).then(r=>r.clone())};
// A background refresh must not wipe what is being typed in My Analysis
let held=false;const render0=render;
const typing=()=>{const e=document.activeElement;return tab==="My Analysis"&&e?.tagName==="INPUT"&&/text|number|date/.test(e.type)};
render=function(){if(typing()){held=true;return}H.forEach(h=>h.s=h.s.replace(/-E$/,""));render0()};
document.addEventListener("focusout",()=>setTimeout(()=>{if(held&&!typing()){held=false;render()}},50));
// Risk card crashed when no holding had data
const risk0=riskCard;riskCard=P=>P.L.length?risk0(P):'<div class="card">Price data is not available for your holdings right now. Try again in a minute.</div>';
})();
render();
