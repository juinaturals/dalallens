// v21: "Today" summary on the dashboard.
function todayCard(){if(!H.length)return'<div class="card"><h3>Today</h3><p>Import your holdings in Portfolio to see what needs attention.</p></div>';
 const P=ltPlan();if(!P)return'<div class="card"><h3>Today</h3><p class="d">Checking your holdings…</p></div>';
 let day=0;const items=[];
 for(const x of P.L){const a=x.a,k=x.h.s,r=ret(a,1)||0,rd=CALD?.get(k),days=rd?Math.ceil((new Date(rd)-Date.now())/864e5):-1;day+=x.val-x.val/(1+r/100);
  if(a.price<a.ctx.stopWide)items.push([0,k,`Below review level ${rs(a.ctx.stopWide)}. Re-check why you hold it.`]);
  else if(/TRIM|EXIT/.test(x.act))items.push([1,k,`${x.act} ${x.q}: see the long-term plan.`]);
  else if(x.act==="ADD")items.push([2,k,`Top-up candidate: first buy ${x.first} near ${rs(x.at)}.`]);
  if(Math.abs(r)>=4)items.push([1,k,`Moved ${f(r,1)}% in the last session. Check the news.`]);
  if(days>=0&&days<=7)items.push([1,k,`Results in ${days} day${days===1?"":"s"}. Avoid new orders before them.`])}
 items.sort((a,b)=>a[0]-b[0]);
 return`<div class="card"><h3>Today</h3><p>Holdings ₹${f(P.total)}, <b class="${day>=0?"up":"dn"}">${day>=0?"+":"−"}₹${f(Math.abs(day))}</b> in the last session.</p>${items.slice(0,8).map(([n,k,t])=>`<div class="td" data-s="${esc(k)}" onclick="openStock(this.dataset.s)"><b class="${n===0?"dn":""}">${esc(k)}</b> ${t}</div>`).join("")||"<p>Nothing needs action. Holding is fine.</p>"}${items.length>8?`<p class="d">${items.length-8} more in My Analysis.</p>`:""}<button class="chip" onclick="MA.v='day';go('My Analysis')">Open next-day plan</button></div>`}
const pulse1=pulse;pulse=()=>todayCard()+pulse1();
document.head.insertAdjacentHTML("beforeend","<style>.td{padding:7px 0;border-top:1px solid var(--bd,#8884);cursor:pointer}</style>");
render();
