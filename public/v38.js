// v38: full NSE list for the Add-holding dropdown and snapshot fallback; quotes refresh every minute on the Portfolio tab.
(()=>{let P=null;
const ld=()=>P||(P=fetch("/all.json").then(r=>r.json()).then(a=>{const L=a.filter(x=>x&&x[0]);window.dlAll={};L.forEach(x=>{window.dlAll[x[0]]={n:x[1]||"",p:x[2],chg:x[3]}});return L}).catch(()=>{window.dlAll={};return []}));
const fill=async()=>{const first=!P;const L=await ld();const dl=document.getElementById("sl");if(dl&&!dl.dataset.f){dl.dataset.f=1;dl.innerHTML=L.map(x=>`<option value="${esc(x[0])}" label="${esc(x[1]||"")}">`).join("")}if(first&&tab==="Portfolio")render()};
const r0=render;render=function(){r0();if(tab==="Portfolio")fill()};
setInterval(()=>{if(tab==="Portfolio"&&!document.hidden&&H.length&&window.dlHQfetch)window.dlHQfetch(true)},60000);
})();
