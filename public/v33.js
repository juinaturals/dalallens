// v33: every buy and sell, buy plan (when, price, quantity), next moves, and an all-stocks table.
(()=>{
const TR={s:"",side:"",all:0},cash=v=>"₹"+f(v,2),tx=()=>dlAdjust(ls("dl_trades")||[]);
window.dlTr=(k,v)=>{TR[k]=v;render()};
function tradesCard(){const T=tx();if(!T.length)return"";const S=[...new Set(T.map(t=>t.s))].sort(),sum=S.map(s=>{const X=T.filter(t=>t.s===s),B=X.filter(t=>t.buy),L=X.filter(t=>!t.buy),q=a=>a.reduce((n,t)=>n+t.q,0),avg=a=>q(a)?a.reduce((n,t)=>n+t.q*t.p,0)/q(a):null;return{s,bq:q(B),sq:q(L),ba:avg(B),sa:avg(L),n:X.length}});
 let R=T.filter(t=>(!TR.s||t.s===TR.s)&&(!TR.side||(TR.side==="b")===t.buy)).slice().reverse();const total=R.length;if(!TR.all)R=R.slice(0,60);
 return`<div class="card"><h3>All trades (${T.length})</h3><p class="d">${T.filter(t=>t.buy).length} buys and ${T.filter(t=>!t.buy).length} sells, restated for bonus and splits.</p><div class="row"><label class="k">Stock<select onchange="dlTr('s',this.value)"><option value="">All</option>${S.map(s=>`<option ${s===TR.s?"selected":""}>${esc(s)}</option>`).join("")}</select></label><label class="k">Type<select onchange="dlTr('side',this.value)"><option value="">Buys and sells</option><option value="b" ${TR.side==="b"?"selected":""}>Buys</option><option value="s" ${TR.side==="s"?"selected":""}>Sells</option></select></label></div>
 <div class="tw"><table><tr><th>Date</th><th>Stock</th><th></th><th>Units</th><th>Price</th><th>Value</th></tr>${R.map(t=>`<tr><td>${new Date(t.d).toISOString().slice(0,10)}</td><td>${esc(t.s)}</td><td class="${t.buy?"up":"dn"}">${t.buy?"Buy":"Sell"}</td><td>${f(t.q,2)}</td><td>${f(t.p,2)}</td><td>${f(t.q*t.p)}</td></tr>`).join("")}</table></div>${total>R.length?`<button class="chip" onclick="dlTr('all',1)">Show all ${total}</button>`:""}</div>
 <div class="card"><h3>By stock</h3><div class="tw"><table><tr><th>Stock</th><th>Bought</th><th>Avg buy</th><th>Sold</th><th>Avg sell</th></tr>${sum.map(x=>`<tr><td>${esc(x.s)}</td><td>${f(x.bq,0)}</td><td>${x.ba?f(x.ba,1):"–"}</td><td>${f(x.sq,0)}</td><td>${x.sa?f(x.sa,1):"–"}</td></tr>`).join("")}</table></div></div>`}
function stockTrades(k){const T=tx().filter(t=>t.s===k);if(!T.length)return"";const M=(dlTaxEngine.ledger(ls("dl_trades")).matches||[]).filter(m=>m.s===k),g=M.reduce((n,m)=>n+m.gain,0);
 return`<div class="card"><h3>Your trades in ${esc(k)}</h3>${M.length?`<p>Booked result so far: <b class="${g>=0?"up":"dn"}">${cash(g)}</b></p>`:""}<div class="tw"><table><tr><th>Date</th><th></th><th>Units</th><th>Price</th></tr>${T.slice().reverse().map(t=>`<tr><td>${new Date(t.d).toISOString().slice(0,10)}</td><td class="${t.buy?"up":"dn"}">${t.buy?"Buy":"Sell"}</td><td>${f(t.q,2)}</td><td>${f(t.p,2)}</td></tr>`).join("")}</table></div></div>`}

function plan(k,P){const a=DP[k];if(!a||a.err||!P)return"";const c=ls("dl_rules")||{},cap=c.stock??10,tg=c.target?.[k]??Math.min(cap,100/(c.count??20)),held=H.filter(h=>h.s===k).reduce((n,h)=>n+h.q,0),want=Math.max(0,tg/100*P.total-held*a.price),lv=buyLevels(a,Math.min(a.price,dayPivot(a).S1)),n3=dlSeason.next3(k),W=dlSeason.windows(k);
 const q=Math.floor(want/((lv[0]+lv[1]+lv[2])/3)),part=[Math.round(q*.4),Math.round(q*.3)];part.push(Math.max(0,q-part[0]-part[1]));
 const best=(W||[]).filter(w=>w.n>=6).sort((x,y)=>y.up/y.n-x.up/x.n||y.med-x.med)[0],hot=best&&best.up/best.n>=.7&&best.med>2;
 const when=!n3||n3.n<6?"Not enough history for a season view. Follow the price levels.":n3.rate<0?`The next 3 months (${n3.label}) are historically weak: place only the first order and wait for the lower levels.`:n3.rate>0?`The next 3 months (${n3.label}) are historically strong: orders 1 and 2 can be placed now.`:`No seasonal edge in ${n3.label}: follow the price levels.`;
 const L=[["Near the day’s first support",lv[0],part[0]],["At the weekly average or second support",lv[1],part[1]],["Only after a daily close above the breakout level",lv[2],part[2]]];
 return`<div class="card"><h3>Buy plan</h3><p>${q>0?`Target ${f(tg,1)}% of your portfolio. You hold ${f(held,0)} units; room for about <b>${q} more</b>.`:`You are at or above your ${f(tg,1)}% target, so there is no room to add under your rules.`}</p>${q>0?`<div class="tw"><table><tr><th>Order</th><th>Price</th><th>Units</th></tr>${L.map(([t,p,u],i)=>`<tr><td>${i+1}. ${t}</td><td>${cash(p)}</td><td>${u}</td></tr>`).join("")}</table></div>`:""}<p><b>When:</b> ${when}${hot?` It has done best in the ${best.name.toLowerCase()} window (${best.r}), rising in ${best.up} of ${best.n} years, so buying often starts a month or two before it.`:""}</p><p class="k">Cancel the plan if it closes below ${cash(a.ctx.stopWide)}. Limit orders only; check news and results dates first.</p></div>`}

function moves(P){const now=[],week=[],month=[],j=ls("dl_thesis")||{},today=new Date().toISOString().slice(0,10),c=ls("dl_rules")||{};
 for(const x of P.L){const k=x.h.s,a=x.a,d=CALD?.get(k),days=d?Math.ceil((new Date(d)-Date.now())/864e5):-1,n3=dlSeason.next3(k),tg=c.target?.[k];
  if(a.price<a.ctx.stopWide)now.push([k,`Below review level ${rs(a.ctx.stopWide)}. Decide: hold with a reason or cut.`]);
  if(/TRIM|EXIT/.test(x.act))now.push([k,`${x.act} ${x.q} near ${rs(x.at||a.price)}. ${dlSellTaxPreview(k,x.q,x.at||a.price)}`]);
  if(days>=0&&days<=2)now.push([k,`Results in ${days} day${days===1?"":"s"}. Do not place new orders before them.`]);else if(days>2&&days<=7)week.push([k,`Results in ${days} days. Hold off adding until after.`]);
  if(x.act==="ADD")week.push([k,`Top-up: buy ${x.first} near ${rs(x.at)}, then more lower. See the buy plan.`]);
  if(a.price<a.plan.bull.trigger&&a.price>a.plan.bull.trigger*.97&&a.ctx.dirs.W>=0)week.push([k,`Within 3% of its breakout level ${rs(a.plan.bull.trigger)}. Set an alert.`]);
  if(n3&&n3.n>=6&&n3.rate>0&&x.act!=="TRIM"&&x.act!=="EXIT"&&x.w<(tg??10))month.push([k,`Next 3 months are historically strong (${n3.up} of ${n3.n} years) and you are below target. Plan top-ups.`]);
  if(n3&&n3.n>=6&&n3.rate<0&&x.w>(tg??10)*.8)month.push([k,`Next 3 months are historically weak. Avoid adding.`]);
  if(tg!=null&&Math.abs(x.w-tg)>2)month.push([k,`${f(x.w,1)}% against your ${tg}% target: ${x.w>tg?"trim or stop adding":"add"}.`]);
  if(j[k]?.review&&j[k].review<=today)month.push([k,"Your review date has arrived. Re-read your reason for owning it."])}
 const sec=(t,a)=>`<div class="card"><h3>${t} (${a.length})</h3>${a.map(([k,s])=>`<div class="td" data-s="${esc(k)}" onclick="openStock(this.dataset.s)"><b>${esc(k)}</b> ${s}</div>`).join("")||'<p class="d">Nothing here.</p>'}</div>`;
 return sec("Do now",now)+sec("This week",week)+sec("This month",month)+`<p class="d">Tap a stock for its chart, buy plan, results and your trades.</p>`}

function table(P){const arrow=d=>d>0?'<span class="up">▲</span>':d<0?'<span class="dn">▼</span>':"–";
 return`<div class="card"><h3>All your stocks</h3><div class="tw"><table><tr><th>Stock</th><th>Units</th><th>Avg</th><th>Now</th><th>P&amp;L</th><th>Weight</th><th>PE / sector</th><th>M W D</th><th>Next 3 mo</th><th>Action</th></tr>${P.L.map(x=>{const k=x.h.s,l=P.lots[k],avg=l&&l.q?l.c/l.q:null,pl=avg?(x.a.price/avg-1)*100:null,n3=dlSeason.next3(k),d=x.a.ctx.dirs,pe=x.s.pe,sp=dlSectorPE(k);
  return`<tr><td><a href="#" data-s="${esc(k)}" onclick="openStock(this.dataset.s);return false">${esc(k)}</a></td><td>${f(x.h.q,0)}</td><td>${avg?f(avg,1):"–"}</td><td>${f(x.a.price,1)}</td><td class="${pl>=0?"up":"dn"}">${pl==null?"–":f(pl,0)+"%"}</td><td>${f(x.w,1)}%</td><td>${pe?f(pe,0):"–"} / ${sp?f(sp,0):"–"}</td><td>${arrow(d.M)} ${arrow(d.W)} ${arrow(d.D)}</td><td>${n3&&n3.n>=6?`<span class="${n3.rate>0?"up":n3.rate<0?"dn":""}">${n3.up}/${n3.n}</span>`:"–"}</td><td>${x.act}</td></tr>`}).join("")}</table></div><p class="d">Weight is the share of your holdings. M W D are monthly, weekly and daily trends. Next 3 mo is the years it rose in that period.</p></div>`}

const fillPlan=(n=0)=>{const e=$("spplan");if(!e)return;const P=ltPlan(),h=P?plan(SP.sym,P):"";if(h)e.outerHTML=h;else if(n<20)setTimeout(()=>fillPlan(n+1),1000);else e.outerHTML=""};
const draw0=spDraw;spDraw=function(){draw0();const e=$("spc");if(e&&!$("spplan")){e.insertAdjacentHTML("afterend",'<div id="spplan" class="card"><h3>Buy plan</h3><p class="d">Preparing…</p></div>'+stockTrades(SP.sym));fillPlan()}};
const tab0=myTab;myTab=function(){const on=["moves","all"].includes(MA.v),v=MA.v;if(on)MA.v="plan";let h=tab0();if(on)MA.v=v;
 if(!h.startsWith('<div class="row">'))return h;const end=h.indexOf("</div>"),bt=(k,t)=>`<button class="chip ${v===k?"on":""}" onclick="MA.v='${k}';render()">${t}</button>`;
 return on?h.slice(0,end).replaceAll("chip on","chip")+bt("moves","Next moves")+bt("all","All stocks")+"</div>"+(v==="moves"?moves:table)(ltPlan()):h.slice(0,end)+bt("moves","Next moves")+bt("all","All stocks")+h.slice(end)};
const r0=render;render=function(){r0();if(tab==="Portfolio")$("app")?.insertAdjacentHTML("beforeend",tradesCard())};
})();
render();
