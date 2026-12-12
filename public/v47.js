// v47: one ordered layout for the stock page. The sections are added by several patch files, so this file
// (1) puts them in a fixed order under five headings, (2) removes repeated lines and the duplicate
// "Season and results" section, and (3) warns when the buy plan and the analysis disagree on size or stop.
(()=>{
const GROUPS=[[3.5,"1 · Decision"],[5,"2 · Price and levels"],[8,"3 · Company"],[9,"4 · Results and cycles"],[11,"5 · Analysis"]];
function rankOf(el){
 if(el.tagName==="BUTTON")return 0;
 if(el.tagName==="H2")return 1;
 if(el.classList.contains("spcalls"))return 3;
 if(el.id==="mycard")return 2.5;
 if(el.id==="dcfcard"||el.id==="rdcard")return 9.5;
 if(el.id==="fscard")return 3.5;
 if(el.id==="nsecard")return 5;
 if(el.id==="spc")return 6;
 if(el.id==="detcard")return 8;
 const s=(el.textContent||"").trim();
 if(/^Before you buy/.test(s))return 4;
 if(/^Buy plan/.test(s))return 7;
 if(/^Results history and valuation/.test(s))return 9;
 if(/Results and fundamentals/.test(s)&&el.querySelector("button"))return 9;
 if(/^Cycles and festivals/.test(s))return 10;
 if(/^Deep analysis/.test(s))return 11;
 if(/^Full written analysis/.test(s)||el.tagName==="DETAILS")return 12;
 if(/^These calls are fixed rules/.test(s))return 13;
 if(el.tagName==="P"&&el.classList.contains("k")&&!el.closest(".card"))return 1;
 return 50;
}
function dedupe(box){
 // Repeated results line: keep the one inside "Results history and valuation"
 const pat=/^PE .*· Profit YoY/;
 const leaves=[...box.querySelectorAll("p,span,div")].filter(e=>pat.test((e.textContent||"").trim())&&![...e.children].some(c=>pat.test((c.textContent||"").trim())));
 if(leaves.length>1){
  const keep=leaves.find(e=>{const c=e.closest(".card");return c&&/^Results history/.test(c.textContent.trim())})||leaves[0];
  leaves.forEach(e=>{if(e!==keep)e.remove()});
 }
 // Once the company card has quarterly results, retire the older results table. Keep its Screener import button.
 const full=window.DETAILS&&SP&&DETAILS[SP.sym];
 if(full&&full.quarterly&&full.quarterly.length){
  const detcard=box.querySelector("#detcard");
  [...box.querySelectorAll(".card")].filter(c=>/^Results history and valuation/.test(c.textContent.trim())||(/Results and fundamentals/.test(c.textContent)&&c.querySelector("button")&&!c.querySelector("table"))).forEach(c=>{
   const lbl=[...c.querySelectorAll("label,button,a")].find(x=>/Import Screener/i.test(x.textContent));
   if(!lbl&&/Loading results/.test(c.textContent))return;          // still loading: keep it until the import control appears
   if(lbl&&detcard&&!detcard.querySelector(".imp-screener")){lbl.classList.add("imp-screener");detcard.appendChild(lbl)}
   c.remove();
  });
 }
 // Duplicate season section: cycles already show the same months and counts
 [...box.children].filter(e=>/^Season and results/.test((e.textContent||"").trim())).forEach(e=>e.remove());
}
function warnings(box){
 box.querySelectorAll(".conflict").forEach(e=>e.remove());
 const txt=sel=>{const e=box.querySelector(sel);return e?e.textContent:""};
 const plan=txt(".card h3")&&[...box.querySelectorAll(".card")].find(c=>/^Buy plan/.test(c.textContent.trim()));
 const full=[...box.querySelectorAll(".card")].find(c=>/Position size:/.test(c.textContent));
 const out=[];
 const pRoom=plan&&(plan.textContent.match(/room for about (\d+) more/)||[])[1];
 const pSize=full&&(full.textContent.match(/Position size:\s*(\d+) shares/)||[])[1];
 if(pRoom&&pSize&&pRoom!==pSize)out.push(`Position size differs: the buy plan allows about ${pRoom} shares, the analysis says ${pSize}. Use the smaller figure until this is reconciled.`);
 const pStop=plan&&(plan.textContent.match(/closes below ₹([\d,]+(?:\.\d+)?)/)||[])[1];
 const aStop=full&&(full.textContent.match(/Stop(?:-loss)?:?\s*₹?([\d,]+(?:\.\d+)?)/)||[])[1];
 const num=x=>x?parseFloat(String(x).replace(/,/g,"")):null;
 if(num(pStop)&&num(aStop)&&Math.abs(num(pStop)/num(aStop)-1)>0.02)out.push(`Stop levels differ: the buy plan cancels below ₹${pStop}, the analysis stop is ₹${aStop}. Decide which one you will act on.`);
 if(!out.length)return;
 const div=document.createElement("div");div.className="card conflict";div.style.borderLeft="4px solid var(--wn)";
 div.innerHTML=`<h3>Check before you act</h3>${out.map(x=>`<p class="d" style="margin:4px 0">⚠ ${esc(x)}</p>`).join("")}`;
 const first=box.querySelector(".spcalls")||box.firstElementChild;
 if(first)first.insertAdjacentElement("afterend",div);
}
function tidy(box){
 if(!box)return;
 box.querySelectorAll(".gh").forEach(e=>e.remove());
 dedupe(box);
 // Stable sort: known sections in order, anything unknown keeps its place after them
 const kids=[...box.children];
 const sorted=kids.map((el,i)=>({el,i,r:rankOf(el)})).sort((a,b)=>a.r-b.r||a.i-b.i).map(x=>x.el);
 if(!sorted.every((e,i)=>e===kids[i]))sorted.forEach(e=>box.appendChild(e));
 // Group heading before the first section of each group
 const seen=new Set();
 [...box.children].forEach(el=>{
  const r=rankOf(el); if(r<3||r>13)return;
  const grp=GROUPS.find(([max])=>r<=max); if(!grp||seen.has(grp[0]))return;
  seen.add(grp[0]);
  const h=document.createElement("div");h.className="gh";h.textContent=grp[1];
  h.style.cssText="font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:var(--mu);margin:18px 2px 6px;font-weight:600";
  box.insertBefore(h,el);
 });
 warnings(box);
}
let mo=null, busy=false;
function attach(){
 const box=document.querySelector("#sp .spin")||document.querySelector("#sp");
 if(!box)return;
 if(mo)mo.disconnect();
 const run=()=>{if(busy)return;busy=true;try{mo.disconnect();tidy(box)}finally{mo.observe(box,{childList:true,subtree:true});busy=false}};
 mo=new MutationObserver(()=>{clearTimeout(attach.t);attach.t=setTimeout(run,120)});
 mo.observe(box,{childList:true,subtree:true});
 setTimeout(run,0);
}
const dr=spDraw;
spDraw=function(){dr();attach()};
// ---------- Header: NSE live price and clear wording ----------
const N2=(x,d=2)=>x==null||!isFinite(x)?"–":Number(x).toLocaleString("en-IN",{maximumFractionDigits:d,minimumFractionDigits:d});
function headerFix(){
 const sp=$("sp"); if(!sp||!SP||!SP.sym)return;
 const h2=sp.querySelector("h2"); if(!h2)return;
 const live=window.NSELIVE&&NSELIVE[SP.sym]&&NSELIVE[SP.sym].q; if(!live)return;
 const sub=h2.nextElementSibling;
 const cls=live.chp>=0?"up":"dn";
 const want=`${esc(SP.sym)} ₹${N2(live.p)} <span class="${cls}" style="font-size:.7em">${live.chp>=0?"+":"−"}${N2(Math.abs(live.chp))}%</span>`;
 if(h2.dataset.nse!==want){h2.dataset.nse=want;h2.innerHTML=want}
 if(sub&&sub.tagName==="P"&&sub.dataset.nse!=="1"){
  sub.dataset.nse="1";
  sub.textContent=`Live price: NSE, last traded ${String(live.at||"").slice(0,16)||"–"}. The buy levels and calls below use the last Yahoo close.`;
 }
}
const baseTidy=tidy;
tidy=function(box){baseTidy(box);headerFix()};
window.X=window.X||{};X.refreshStockHeader=headerFix;
})();
