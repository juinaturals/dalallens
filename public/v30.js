// v30: bonus issues and splits. Trades before the ex-date are restated into today's shares, so quantity and average cost match your broker.
(()=>{
const AUTO={},wait=new Set();
const ratio=s=>{const m=String(s).match(/([\d.]+)\s*[:/]\s*([\d.]+)/);return m&&+m[2]>0?+m[1]/+m[2]:null};
const manual=()=>ls("dl_actions")||{};
const actions=s=>{const m=manual()[s];return(m&&m.length?m:AUTO[s]||[]).filter(a=>a.r>0&&a.r!==1).map(a=>({...a,b:a.b===undefined?a.r<2:!!a.b}))};
window.dlBonus=s=>actions(s).filter(a=>a.b).map(a=>({d:Date.parse(a.d),r:a.r}));
window.dlAdjust=T=>{const A={};return(T||[]).map(t=>{const a=A[t.s]||=actions(t.s).map(x=>({d:Date.parse(x.d),r:x.r,b:x.b}));let r=1;for(const x of a)if(!x.b&&t.d<x.d)r*=x.r;return r===1?t:{...t,q:+(t.q*r).toFixed(6),p:t.p/r}})};

function load(){const T=ls("dl_trades")||[];for(const s of new Set(T.map(t=>t.s))){if(s in AUTO||wait.has(s))continue;wait.add(s);
 fetch("/api/history/"+encodeURIComponent(s)).then(r=>r.ok?r.json():Promise.reject()).then(h=>AUTO[s]=(h.splits||[]).map(([d,x])=>({d,r:ratio(x)})).filter(x=>x.r&&x.r!==1)).catch(()=>AUTO[s]=[]).finally(()=>{wait.delete(s);if(!wait.size){if(PV?.length&&PV.every(x=>x.raw===""))PV=dlBuild(ls("dl_trades")||[],ls("dl_tax")).hold.map(x=>({...x,raw:""}));render()}})}}
window.dlAction=(s,d,r,b)=>{s=String(s||"").toUpperCase().trim();r=+r;if(!s||!Date.parse(d)||!(r>0)||r===1)return alert("Enter the stock, the ex-date and the number of new shares you hold for each old share (for example 2 for a 1:1 bonus or a 1:2 split).");
 const m=manual();m[s]=[...(m[s]?.length?m[s]:AUTO[s]||[]),{d,r,b:b==="1"}];ls("dl_actions",m);render()};
window.dlActionDel=(s,i)=>{const m=manual(),cur=m[s]?.length?m[s]:AUTO[s]||[];m[s]=cur.filter((_,j)=>j!==i);if(!m[s].length)m[s]=[{d:"1970-01-01",r:1}];ls("dl_actions",m);render()};

const box=()=>{const T=ls("dl_trades")||[];if(!T.length)return"";load();const S=[...new Set(T.map(t=>t.s))].sort(),rows=S.flatMap(s=>actions(s).map((a,i)=>[s,a,i])),pend=wait.size;
 return`<div class="card"><h3>Bonus and split adjustments</h3><p class="d">Splits restate old trades into today's shares. Bonus shares are added at zero cost on the ex-date and later sales use your original shares first, so units and cost match your broker. Detected from Yahoo Finance${pend?` (checking ${pend} more…)`:""}; add or remove any that are wrong.</p>
 ${rows.map(([s,a,i])=>`<div>${esc(s)}: from ${esc(a.d)}, ${f(a.r,2)} new per old share, ${a.b?"bonus":"split"} ${manual()[s]?.length?"":'<span class="k">(auto)</span>'} <button class="chip" onclick="dlActionDel('${esc(s)}',${i})">Remove</button></div>`).join("")||"<p>None found for the stocks you traded.</p>"}
 <div class="row" style="margin-top:8px"><label class="k">Stock<input id="ac_s" list="ac_l" style="width:110px"><datalist id="ac_l">${S.map(s=>`<option value="${esc(s)}">`).join("")}</datalist></label><label class="k">Ex-date<input id="ac_d" type="date"></label><label class="k">New per old share<input id="ac_r" type="number" step="0.01" placeholder="2" style="width:80px"></label><label class="k">Type<select id="ac_b"><option value="1">Bonus</option><option value="0">Split</option></select></label><button class="btn" onclick="dlAction($('ac_s').value,$('ac_d').value,$('ac_r').value,$('ac_b').value)">Add</button></div>
 <p class="d">Examples: 1:1 bonus = 2. 1:5 split = 5. 3:2 bonus = 2.5. Bonus: 1:2 = 1.5, 1:1 = 2. Bonus shares carry nil cost and the ex-date as their date. Then press Rebuild holdings from trades.</p></div>`};
const r0=render;render=function(){r0();if(tab==="Portfolio")$("app")?.insertAdjacentHTML("beforeend",box());else if(tab==="Tax"&&(ls("dl_trades")||[]).length)load()};
})();
render();
