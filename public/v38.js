// v38: the Add-holding symbol list offers every NSE stock (about 2,600), not only the scored 36.
(()=>{let L=null;
const ld=async()=>{if(L)return L;try{const r=await fetch("/all.json");const a=await r.json();L=a.filter(x=>x&&x[0]).map(x=>[x[0],x[1]||""]);return L}catch(e){L=[];return L}};
const fill=async()=>{const dl=document.getElementById("sl");if(!dl||dl.dataset.f)return;dl.dataset.f=1;const list=await ld();dl.innerHTML=list.map(([s,n])=>`<option value="${esc(s)}" label="${esc(n)}">`).join("")};
const r0=render;render=function(){r0();if(tab==="Portfolio")fill()};
})();
