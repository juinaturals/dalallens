// v29: verified split/bonus adjustments and a scroll-safe all-tools menu.
(()=>{
const actionList=()=>ls("dl_actions")||[];
const symbols=()=>[...new Set([...(ls("dl_trades")||[]).map(t=>t.s),...(H||[]).map(h=>h.s)])].filter(Boolean).sort();
const splitFactor=value=>{
 if(value&&typeof value==="object"){
  const n=Number(value.numerator),d=Number(value.denominator);
  return n>0&&d>0?n/d:NaN;
 }
 const text=String(value??"").trim(),ratio=text.match(/^([\d.]+)\s*[:/]\s*([\d.]+)$/);
 if(ratio)return Number(ratio[1])/Number(ratio[2]);
 const n=Number(text);return Number.isFinite(n)&&n>0?n:NaN;
};
window.dlSplitFactor=splitFactor;
const setActions=actions=>ls("dl_actions",actions.sort((a,b)=>a.d-b.d||a.s.localeCompare(b.s)));
const actionKey=a=>`${a.s}|${new Date(a.d).toISOString().slice(0,10)}`;
const adjustHoldings=(holdings,a)=>{
 const multiplier=a.type==="split"?a.factor:a.type==="bonus"?1+a.factor:NaN,key=actionKey(a),date=new Date(a.d).toISOString().slice(0,10);
 if(!Number.isFinite(multiplier)||multiplier<=0)return{holdings,changed:0,missing:0,already:0,later:0,unitsAdded:0};
 let changed=0,missing=0,already=0,later=0,unitsAdded=0;
 const next=holdings.map(h=>{
  if(h.s!==a.s)return h;
  const buyDate=String(h.d||"").slice(0,10);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(buyDate)){missing++;return h}
  if(buyDate>date){later++;return h}
  const history=h.caApplied||{},prior=history[key];
  if(prior&&prior.multiplier===multiplier){already++;return h}
  const baseQ=prior?.baseQ??h.q,baseA=prior?.baseA??h.a;
  if(!(baseQ>0)||!(baseA>=0)){missing++;return h}
  const q=baseQ*multiplier;
  unitsAdded+=q-(prior?baseQ*prior.multiplier:baseQ);
  changed++;
  return{...h,q,a:baseA/multiplier,caApplied:{...history,[key]:{baseQ,baseA,multiplier}}};
 });
 return{holdings:next,changed,missing,already,later,unitsAdded};
};
const mergeActions=(old,found,succeeded)=>{
 const stale=old.filter(a=>a.source==="Yahoo Finance"&&!succeeded.has(a.s)),unique=new Map();
 [...stale,...found,...old.filter(a=>a.source==="Manual")].forEach(a=>{
  const key=actionKey(a),prior=unique.get(key);
  if(!prior||a.source==="Manual")unique.set(key,a);
 });
 return[...unique.values()].sort((a,b)=>a.d-b.d||a.s.localeCompare(b.s));
};
let actionStatus="";
window.dlMergeCorporateActions=mergeActions;
window.dlAdjustHoldingsForAction=adjustHoldings;

window.dlDetectCorporateActions=async()=>{
 const names=symbols();if(!names.length){actionStatus="Import trade sheets or holdings first.";render();return}
 actionStatus=`Checking split and bonus records for ${names.length} symbols…`;render();
 const old=actionList(),found=[],failed=[],succeeded=new Set();let i=0;
 const worker=async()=>{while(i<names.length){
  const s=names[i++];
  try{
   const r=await fetch("/api/history/"+encodeURIComponent(s));
   if(!r.ok)throw new Error(`history request returned ${r.status}`);
   const h=await r.json();
   succeeded.add(s);
   for(const [date,raw] of h.splits||[]){
    const factor=splitFactor(raw);if(!Number.isFinite(factor)||factor<=0)continue;
    const a={s,d:Date.parse(`${date}T00:00:00Z`),factor,rawRatio:String(raw),type:"review",source:"Yahoo Finance"};
    const prior=old.find(x=>actionKey(x)===actionKey(a)&&x.source==="Yahoo Finance");
    found.push(prior?{...a,type:prior.type,factor:prior.factor,rawRatio:String(raw)}:a);
   }
  }catch(e){failed.push(`${s}: ${e.message}`)}
 }};
 await Promise.all([worker(),worker(),worker()]);
 setActions(mergeActions(old,found,succeeded));
 actionStatus=`Found ${found.length} provider events. ${failed.length?`${failed.length} symbol history request(s) failed; retry if needed.`:"All requested symbol histories loaded."} New events require classification before they affect calculations.`;
 if(failed.length)console.warn("Could not load corporate actions:",failed.join("; "));
 render();
};

window.dlAddCorporateAction=()=>{
 const s=cleanSym($("caSymbol").value),date=$("caDate").value,type=$("caType").value,input=Number($("caFactor").value);
 const factor=type==="bonus"?input:input;
 if(!SYMRE.test(s)||!date||!Number.isFinite(factor)||factor<=0||type==="review"||type==="ignore"){
  toast("Enter a valid symbol, effective date, and split/bonus factor.","bad");return;
 }
 const a={s,d:Date.parse(`${date}T00:00:00Z`),factor,type,source:"Manual"};
 const actions=actionList().filter(x=>!(actionKey(x)===actionKey(a)&&x.source==="Manual"));
 actions.push(a);setActions(actions);render();
};
window.dlSetCorporateAction=(i,type,factor)=>{
 const actions=actionList(),a=actions[i],n=Number(factor);
 if(!a||!["review","split","bonus","ignore"].includes(type)||(type!=="review"&&type!=="ignore"&&(!Number.isFinite(n)||n<=0))){
  toast("Choose a valid event type and positive share factor.","bad");return;
 }
 a.type=type;if(type!=="review"&&type!=="ignore")a.factor=n;
 setActions(actions);render();
};
window.dlApplyActionToHoldings=i=>{
 const a=actionList()[i];
 if(!a||!["split","bonus"].includes(a.type)){toast("Classify and verify this event before adjusting holdings.","warn");return}
 const result=adjustHoldings(H,a);
 if(!result.changed){
  toast(result.missing?"No dated saved holdings can be adjusted; verify and add the pre-action purchase dates first.":"No eligible unadjusted holdings were found.",result.missing?"warn":"");
  return;
 }
 const ask=`Apply verified ${a.type} to ${result.changed} saved ${a.s} holding row(s)?\n\nEstimated added shares: ${f(result.unitsAdded,4)}\nAverage cost per share will be recalculated.\n\nOnly continue if these saved quantities are from before the action. If they already include the bonus/split, cancel to avoid doubling shares.`;
 if(!confirm(ask))return;
 H.splice(0,H.length,...result.holdings);ls("dl_holds",H);render();
 toast(`Adjusted ${result.changed} ${a.s} holding row(s); saved quantity and average cost updated.`);
};
window.dlDeleteCorporateAction=i=>{const actions=actionList();actions.splice(i,1);setActions(actions);render()};
window.dlRebuildAdjusted=()=>{
 const T=ls("dl_trades")||[];
 if(!T.length){toast("Import the complete dated tradebook before rebuilding adjusted holdings.","warn");return}
 const B=dlBuild(T,ls("dl_tax"),actionList());
 PV=B.hold.map(x=>({...x,raw:""}));go("Portfolio");const c=$("pvrep");if(c)c.checked=true;
 toast(`Rebuilt ${PV.length} holdings using verified corporate actions. Review them before replacing holdings.`);
};

function corporateActionsCard(){
 const actions=actionList(),names=symbols();
 const eventRows=actions.map((a,i)=>{
  const date=new Date(a.d).toISOString().slice(0,10),bonus=a.source==="Yahoo Finance"&&a.type==="review"?Math.max(0,a.factor-1):a.factor;
  const factor=a.type==="bonus"?bonus:a.factor;
  const details=a.source==="Yahoo Finance"&&a.type==="review"?"Unclassified provider split ratio; review company notices before applying.":a.type==="split"?`${f(a.factor,4)} new shares per old share; cost per share is divided by this factor.`:a.type==="bonus"?`${f(a.factor,4)} additional free shares per existing share; bonus lot uses zero cost and this date.`:a.type==="ignore"?"Ignored; not applied to holdings or tax lots.":"Needs review; not applied.";
   const eligible=(H||[]).filter(h=>{
    const prior=h.caApplied?.[actionKey(a)];
    return h.s===a.s&&String(h.d||"").slice(0,10)<=date&&(!prior||prior.multiplier!==(a.type==="split"?a.factor:a.type==="bonus"?1+a.factor:NaN));
   });
   const apply=a.type==="review"||a.type==="ignore"?"":eligible.length?`<button class="chip" onclick="dlApplyActionToHoldings(${i})">Apply to ${eligible.length} saved holding row(s)</button>`:`<span class="k">${(H||[]).some(h=>h.s===a.s)?"No dated, eligible saved rows":"No saved holding"}</span>`;
   return`<tr><td>${esc(a.s)}</td><td>${date}</td><td>${esc(a.rawRatio||"Manual")}</td><td><select aria-label="Corporate action type for ${esc(a.s)} ${date}" onchange="dlSetCorporateAction(${i},this.value,this.parentElement.parentElement.querySelector('[data-factor]').value)"><option value="review" ${a.type==="review"?"selected":""}>Review</option><option value="split" ${a.type==="split"?"selected":""}>Stock split</option><option value="bonus" ${a.type==="bonus"?"selected":""}>Bonus issue</option><option value="ignore" ${a.type==="ignore"?"selected":""}>Ignore</option></select></td><td><input data-factor type="number" step="0.01" min="0.01" value="${factor}" aria-label="Share factor for ${esc(a.s)} ${date}" style="width:95px" onchange="dlSetCorporateAction(${i},this.parentElement.parentElement.querySelector('select').value,this.value)"></td><td>${details}</td><td>${apply}</td><td><button class="btn g" onclick="dlDeleteCorporateAction(${i})" aria-label="Remove ${esc(a.s)} corporate action">Remove</button></td></tr>`;
 }).join("");
  return`<div class="card"><h3>Corporate actions: bonus issues and stock splits</h3><p class="d">Provider history can detect a ratio but cannot reliably distinguish a stock split from a bonus issue. New events are therefore marked “Review” and are excluded until you classify them. Verify the effective/allotment date and ratio against the company notice or broker statement. A split divides per-share cost; a bonus creates zero-cost shares dated on the allotment date.</p><div class="row"><button class="btn" onclick="dlDetectCorporateActions()">Check held and traded stocks for events</button><button class="chip" onclick="dlRebuildAdjusted()">Rebuild holdings from dated trades</button></div><p class="k" role="status">${esc(actionStatus)}</p><details><summary>Add a corporate action manually</summary><div class="row" style="margin-top:8px"><label>Symbol<input id="caSymbol" list="caSymbols" placeholder="TCS"></label><datalist id="caSymbols">${names.map(s=>`<option value="${esc(s)}">`).join("")}</datalist><label>Effective/allotment date<input id="caDate" type="date"></label><label>Action<select id="caType" onchange="$('caFactorLabel').textContent=this.value==='bonus'?'Additional bonus shares per existing share':'New shares per old share'"><option value="split">Stock split</option><option value="bonus">Bonus issue</option></select></label><label><span id="caFactorLabel">New shares per old share</span><input id="caFactor" type="number" min="0.01" step="0.01" value="2"></label><button class="btn" onclick="dlAddCorporateAction()">Add</button></div><p class="d">For a 2-for-1 split enter 2. For a 1:1 bonus, enter 1 additional share per old share. Rebuilding updates complete dated tradebooks. To adjust saved dated holdings directly, first verify the event, then use its Apply button. Quantities are not silently changed.</p></details>${actions.length?`<div class="tw"><table><tr><th>Symbol</th><th>Date</th><th>Detected ratio</th><th>Classify</th><th>Factor</th><th>Effect / review</th><th>Apply to saved holdings</th><th></th></tr>${eventRows}</table></div>`:'<p class="d">No corporate actions are saved yet.</p>'}</div>`;
}

const render0=render;
render=function(){
 render0();
 if(tab==="Tax"||tab==="Portfolio")$("app").insertAdjacentHTML("afterbegin",corporateActionsCard());
};

function filteredTools(){return[...new Set(TABS)].sort((a,b)=>a.localeCompare(b))}
window.openMore=function(){
 const list=filteredTools();
 ov2(`<div class="more-sheet"><div class="more-head"><h3>All portal options</h3><button class="btn g" onclick="closeOv()">Close</button></div><label class="more-search">Find a page<input id="moreSearch" type="search" placeholder="Search pages" oninput="filterMoreTools(this.value)"></label><div class="tiles" id="moreTiles">${list.map(t=>`<button class="tile ${t===tab?"on":""}" data-tool="${esc(t)}" onclick="closeOv();go('${esc(t)}')"><i>${typeof ICON!=="undefined"?(ICON[t]||"•"):"•"}</i>${esc(t)}</button>`).join("")}</div></div>`);
};
window.filterMoreTools=q=>{
 const term=String(q||"").toLowerCase();
 document.querySelectorAll("#moreTiles .tile").forEach(b=>{b.hidden=!b.dataset.tool.toLowerCase().includes(term)});
};
document.head.insertAdjacentHTML("beforeend",`<style>
#ov2{align-items:stretch;overflow:hidden}
#ov2>.sheet{width:100%;max-width:none;height:100vh;height:100dvh;max-height:100vh;max-height:100dvh;overflow-y:auto;overscroll-behavior:contain;border-radius:0;padding:calc(12px + env(safe-area-inset-top)) 16px calc(18px + env(safe-area-inset-bottom))}
.more-sheet{max-width:900px;margin:0 auto}
.more-head{position:sticky;top:calc(-12px - env(safe-area-inset-top));z-index:2;display:flex;justify-content:space-between;align-items:center;padding:12px 0;background:var(--bg);border-bottom:1px solid var(--bd)}
.more-search{position:sticky;top:48px;z-index:1;display:flex;flex-direction:column;gap:4px;padding:10px 0;background:var(--bg);font-size:12px;color:var(--mu)}
.more-search input{width:100%}
#moreTiles{padding-bottom:10px;grid-template-columns:repeat(auto-fill,minmax(130px,1fr))}
#moreTiles .tile[hidden]{display:none}
#app details>summary{cursor:pointer;font-weight:600}
@media(max-width:520px){#moreTiles{grid-template-columns:repeat(2,minmax(0,1fr))}}
</style>`);
})();
