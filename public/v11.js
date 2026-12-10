// Multi-timeframe Reversals + My Analysis (portfolio only)
let good=null;good=s=>call(s)[0].startsWith("🟢");
const DP={},RV={side:"bull",g:"all",q:"",n:40,open:""};let SCAN=null,tm=0;
const later=()=>{clearTimeout(tm);tm=setTimeout(softRender,400)};
const Q=[];let run=0;
function pump(){while(run<4&&Q.length){const k=Q.shift();run++;jget("/api/deep/"+encodeURIComponent(k)).then(x=>DP[k]=x).catch(()=>{DP[k]={err:1};setTimeout(()=>delete DP[k],6e4)}).finally(()=>{run--;pump();later()})}}
function deep(k){if(!(k in DP)){DP[k]=null;Q.push(k);pump()}return DP[k]}
const mine=()=>[...new Set(H.map(h=>h.s))];
function spark3(a){return["M","W","D"].map(m=>{const c=a.tf[m].series?.c;if(!c)return"";const lo=Math.min(...c),hi=Math.max(...c);return`<p class="k">${Engine.TFN[m]}: ${esc(a.tf[m].trend.label)}</p>`+SV(90,lnS(c,i=>6+i/(c.length-1)*628,v=>82-(v-lo)/(hi-lo||1)*74,"var(--ac)",2))}).join("")}
function report(k){const a=deep(k);if(!a)return'<p class="d">Analysing daily, weekly and monthly charts…</p>';if(a.err)return'<p class="d">Not enough data for this stock.</p>';
const s=get(k);return spark3(a)+(s?`<p class="k">${facts(s)}</p>`:"")+Engine.narrate(a,RV.side).map(x=>`<h3>${x.h}</h3>${x.p.map(t=>`<p>${esc(t)}</p>`).join("")}`).join("")}
function rvList(){const live=[...new Set([...mine(),...WL,...D.stocks.map(s=>s.symbol)])],rows=new Map();
for(const r of SCAN?.rows||[])if(r.side==RV.side)rows.set(r.s,r);
for(const k of live){const a=deep(k);if(a&&!a.err){const v=a.rev[RV.side];rows.set(k,{s:k,n:a.name,p:a.price,g:v.grade,sc:v.score,d:v.d,w:v.w,m:v.m})}}
const q=RV.q.toLowerCase(),r=[...rows.values()].filter(x=>(RV.g=="all"||(RV.g=="mine"?mine().includes(x.s):(x.g||"none")==RV.g))&&(x.s+x.n).toLowerCase().includes(q)).sort((a,b)=>(a.g||"Z").localeCompare(b.g||"Z")||b.sc-a.sc);
const done=live.filter(k=>DP[k]).length;
return`<p class="d">${r.length} stocks shown. Live check ${done}/${live.length}. ${SCAN?.rows?`Full NSE scan: ${SCAN.scanned}/${SCAN.total} on ${SCAN.at.slice(0,10)}.`:"Full NSE scan not run yet (GitHub → Actions → Update market data)."}</p>`+r.slice(0,RV.n).map(x=>`<div class="card"><div data-s="${esc(x.s)}" onclick="RV.open=RV.open==this.dataset.s?'':this.dataset.s;rvUp()" style="cursor:pointer"><b>${esc(x.s)}</b> <span class="tag ${x.g?RV.side=="bull"?"s":"b":""}">${x.g?"Grade "+x.g:"No setup"}</span>${mine().includes(x.s)?'<span class="tag">You own this</span>':""} ₹${f(x.p,1)}<br><span class="k">${esc(x.n)} · Score ${x.sc} · Monthly ${x.m} · Weekly ${x.w} · Daily ${x.d}${x.to!=null&&x.to<5?" · ⚠ thinly traded":""}</span></div>${RV.open==x.s?report(x.s):""}</div>`).join("")+(r.length>RV.n?`<button class="chip" onclick="RV.n+=60;rvUp()">Show more (${r.length-RV.n})</button>`:"")}
const rvUp=()=>{const e=$("rvl");if(e)e.innerHTML=rvList()};
reversals=function(){if(SCAN===null){SCAN=0;fetch("reversals.json").then(r=>r.ok?r.json():{}).catch(()=>({})).then(x=>{SCAN=x;later()})}
const chip=(k,v,t)=>`<button class="chip ${RV[k]==v?"on":""}" onclick="RV.${k}='${v}';render()">${t}</button>`;
return`<div class="card"><div class="row">${chip("side","bull","Turning up")}${chip("side","bear","Turning down")}</div><div class="row" style="margin-top:8px">${chip("g","all","All")}${chip("g","A","A: confirmed")}${chip("g","B","B: developing")}${chip("g","C","C: early")}${chip("g","none","No setup")}${chip("g","mine","My stocks")}</div><input placeholder="Search" value="${esc(RV.q)}" oninput="RV.q=this.value;rvUp()" style="margin-top:8px"><p class="d">Tap a stock for the full report. Setups often fail; use the stop level.</p></div><div id="rvl">${rvList()}</div>`};

// ---- My Analysis ----
const COL=["#0b9c82","#e0a847","#4a90e2","#c0392b","#8e5bd0","#2e9e4f","#d9730d","#5b7083","#c2185b","#00838f"];
function donut(title,items){let off=25;return`<div class="card"><h3>${title}</h3><div class="row" style="align-items:center"><svg viewBox="0 0 42 42" width="190">${items.map(([n,p],i)=>{const c=`<circle cx="21" cy="21" r="15.915" fill="none" stroke="${COL[i%10]}" stroke-width="7" stroke-dasharray="${p} ${100-p}" stroke-dashoffset="${off}"/>`;off-=p;return c}).join("")}</svg><div>${items.map(([n,p],i)=>`<div class="k"><span style="color:${COL[i%10]}">●</span> ${esc(n)} ${f(p,1)}%</div>`).join("")}</div></div></div>`}
function tier(s,a){if(s.signals.includes("red_flag"))return["Weak",0];const v=a.ctx.volAnn;if(s.partial||v>45||s.scores.total<50)return["Satellite",Math.min(4,CAP)];return s.scores.total>=65&&v<=35?["Core",Math.min(10,CAP)]:["Standard",Math.min(7,CAP)]}
function myTab(){if(!H.length)return'<div class="card">Import your holdings in the Portfolio tab first.</div>';
const lots={};for(const x of H){const o=lots[x.s]||={s:x.s,q:0,c:0};o.q+=x.q;o.c+=x.q*x.a}
const all=Object.values(lots).map(h=>({h,s:get(h.s)||need(h.s),a:deep(h.s)})),L=all.filter(x=>x.s&&!x.s.err&&x.a&&!x.a.err);
if(all.some(x=>x.a===null||x.s===null))return`<div class="card">Analysing your portfolio: ${L.length} of ${all.length}…</div>`;
if(!L.length)return'<div class="card">No data for your holdings right now. Try again shortly.</div>';
const total=L.reduce((t,x)=>t+(x.val=x.h.q*x.s.price),0),sec={};
for(const x of L){x.w=x.val/total*100;[x.tier,x.max]=tier(x.s,x.a);x.raw=x.max?x.s.scores.total/Math.max(15,x.a.ctx.volAnn):0;sec[x.s.sector]=(sec[x.s.sector]||0)+x.w}
const sum=L.reduce((t,x)=>t+x.raw,0)||1;
for(const x of L){x.tg=Math.min(x.max,x.raw/sum*100);const wk=x.a.ctx.dirs.W,bear=x.a.rev.bear.grade,p=x.s.price;x.act="HOLD";x.q=0;x.why="Within range. Review after the next result.";
if(!x.max&&wk<0){x.act="EXIT";x.q=x.h.q;x.why="Results warning and weekly downtrend."}
else if(x.w>x.max*1.15){x.act="REDUCE";x.q=Math.min(x.h.q,Math.ceil((x.w-x.max)/100*total/p));x.why=`Above the ${x.max}% limit for a ${x.tier} holding.`}
else if(wk<0&&(bear=="A"||bear=="B")){x.act="REDUCE";x.q=Math.floor(x.h.q/3);x.why="Weekly trend down and a topping setup. Trim a third."}
else if(wk<0){x.why="Weekly trend is down. Do not add yet."}
else if(x.w<x.tg*0.8&&good(x.s)&&(x.s.sector=="Other"||sec[x.s.sector]<25)){x.q=Math.floor((x.tg-x.w)/100*total/p);if(x.q){x.act="TOP UP";x.why="Below target weight with a healthy weekly trend. Buy in 3 parts."}}
if(!x.q&&x.act!="HOLD")x.act="HOLD"}
L.sort((a,b)=>b.w-a.w);const top=L.slice(0,9).map(x=>[x.h.s,x.w]),rest=100-top.reduce((t,x)=>t+x[1],0);if(rest>0.1)top.push(["Others",rest]);
const eff=1e4/L.reduce((t,x)=>t+x.w*x.w,0),cost=L.reduce((t,x)=>t+x.h.c,0),mx=Math.max(...L.map(x=>Math.max(x.w,x.max)));
const ideas=D.stocks.filter(s=>!lots[s.symbol]&&s.above200&&!s.partial&&s.scores.total>=60&&!s.signals.includes("red_flag")&&(sec[s.sector]||0)<20).sort((a,b)=>b.scores.total-a.scores.total).filter(s=>good(s)).filter((s,i,r)=>r.findIndex(y=>y.sector==s.sector)==i).slice(0,6);
const sum2=k=>L.filter(x=>x.act==k).reduce((t,x)=>t+x.q*x.s.price,0);
return`<div class="card grid">${[["Value","₹"+f(total)],["P&L",pc((total/cost-1)*100)],["Stocks",L.length],["Effective stocks",f(eff,1)],["Top 5 weight",f(L.slice(0,5).reduce((t,x)=>t+x.w,0))+"%"],["To trim / exit","₹"+f(sum2("REDUCE")+sum2("EXIT"))],["To top up","₹"+f(sum2("TOP UP"))]].map(([k,v])=>`<div><div class="k">${k}</div><div class="v">${v}</div></div>`).join("")}</div>
${all.length>L.length?`<p class="wn">Not included (no data): ${all.filter(x=>!L.includes(x)).map(x=>esc(x.h.s)).join(", ")}</p>`:""}
${donut("Share by stock",top)}${donut("Share by sector",Object.entries(sec).sort((a,b)=>b[1]-a[1]))}
<div class="card"><h3>Current weight vs your limit</h3>${L.map(x=>hbar(x.h.s,x.w,mx,f(x.w,1)+" / "+x.max+"%",x.w>x.max?"--dn":"--ac")).join("")}</div>
<h3>Stock by stock</h3>${L.map(x=>`<div class="card"><b>${esc(x.h.s)}</b> <span class="tag ${/EXIT|REDUCE/.test(x.act)?"b":"s"}">${x.act}${x.q?" "+x.q:""}</span> ${pc((x.val/x.h.c-1)*100)}<br>₹${f(x.s.price,1)} · weight ${f(x.w,1)}% · target ${f(x.tg,1)}% · ${x.tier}<br><span class="k">Monthly: ${x.a.ctx.labels.M} · Weekly: ${x.a.ctx.labels.W} · Daily: ${x.a.ctx.labels.D} · Exit below ₹${f(x.a.ctx.stopWide,1)}</span><p class="d">${x.why}</p><button class="chip" data-s="${esc(x.h.s)}" onclick="RV.side='bull';RV.g='mine';RV.q='';RV.open=this.dataset.s;go('Reversals')">Full report</button></div>`).join("")}
<div class="card"><h3>Add new (long term)</h3>${ideas.map(s=>`<p><b>${esc(s.symbol)}</b> · ${esc(s.sector)} · score ${s.scores.total} · start with about ₹${f(total*0.04)} (${Math.floor(total*0.04/s.price)} shares) in 3 parts</p>`).join("")||'<p class="d">No stock passes right now.</p>'}</div>
<div class="card"><h3>Long-term structure</h3><p>Aim for 15–25 stocks across 6 or more sectors. Core up to 10%, Standard up to 7%, Satellite up to 4% each (never above your ${CAP}% setting, changeable in Portfolio). Keep any sector under 25%. Review every quarter.</p><p class="d">These are common rules of thumb, not a SEBI or industry standard. Check tax before selling.</p></div>`}
plan=()=>"";
MAIN.splice(1,0,"My Analysis");TABS.splice(1,0,"My Analysis");
const render7=render;render=function(){if(tab=="My Analysis")$("app").innerHTML=myTab();else render7()};
nav();render();
