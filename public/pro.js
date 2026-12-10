// Pro tabs: Today (advice), News, Charts, Results. Rule-based, not predictions.
TABS.unshift("Today","News","Charts","Results");tab="Today";
const C={},NW={};let CUR="",BUD=+ls("dl_bud")||50000;
const baseRender=render;
render=function(){const P={Today:today,News:news,Charts:charts,Results:results}[tab];if(!P){baseRender();if(tab=="Portfolio")$("app").insertAdjacentHTML("afterbegin",`<div class="card"><h3>Excel import</h3><p class="d">Columns: Symbol, Quantity, Average Price, Buy Date. Use the upload box below.</p><button class="btn" onclick="tpl()">Download .xlsx template</button></div>`);const p=$("pf");if(p)p.accept+=",.xlsx,.xls";return}$("app").innerHTML=P();if(tab=="Charts")draw()};
const lib=u=>new Promise((ok,no)=>{const s=document.createElement("script");s.src=u;s.onload=ok;s.onerror=no;document.head.appendChild(s)});
const xl=()=>window.XLSX?Promise.resolve():lib("https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js");
const baseFile=onFile;
onFile=async function(i){const file=i.files[0];if(!file||!/\.xlsx?$/i.test(file.name))return baseFile(i);i.value="";await xl();const w=XLSX.read(await file.arrayBuffer(),{cellDates:true});csvImport(XLSX.utils.sheet_to_csv(w.Sheets[w.SheetNames[0]],{dateNF:"yyyy-mm-dd",rawNumbers:true}))};
async function tpl(){await xl();const w=XLSX.utils.book_new();XLSX.utils.book_append_sheet(w,XLSX.utils.aoa_to_sheet([["Symbol","Quantity","Average Price","Buy Date"],["TCS",10,3200,"2025-01-15"]]),"Holdings");XLSX.writeFile(w,"dalallens-portfolio.xlsx")}
function need(s){if(s in C)return C[s];C[s]=null;fetch("/api/stock/"+encodeURIComponent(s)).then(r=>r.ok?r.json():{err:1}).catch(()=>({err:1})).then(x=>{C[s]=x;render()});return null}
function needNews(k,q){if(k in NW)return NW[k];NW[k]=null;fetch("/api/news?q="+encodeURIComponent(q)).then(r=>r.json()).then(x=>x.items||[]).catch(()=>[]).then(x=>{NW[k]=x;render()});return null}
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length;
function stat(s){const h=s.hist,c=h.c,p=c.at(-1),n=c.length;const tr=c.slice(-14).map((x,i)=>{const j=n-14+i;return Math.max((h.h?.[j]??x)-(h.l?.[j]??x),Math.abs(x-c[j-1]))});
const r=c.slice(-90).map((x,i,a)=>i?Math.log(x/a[i-1]):0).slice(1),m=mean(r),sd=Math.sqrt(mean(r.map(x=>(x-m)**2)));
const atr=mean(tr),d50=h.d50.at(-1),d200=h.d200.at(-1),sup=Math.min(...c.slice(-60)),resi=Math.max(...c.slice(-120));
return{p,atr,d50,d200,sup,resi,stop:Math.max(Math.min(sup,p-2*atr)*0.99,p-3.5*atr),rg:d=>[p*Math.exp(-sd*Math.sqrt(d)),p*Math.exp(sd*Math.sqrt(d))]}}
function advise(h,s,total){const t=stat(s),p=t.p,val=h.q*p,gain=(p/h.a-1)*100,w=val/total*100,nw=needNews(h.s,s.name+" share"),mood=(nw||[]).slice(0,6).reduce((a,x)=>a+x.score,0);
const bad=s.signals.includes("red_flag"),down=t.d200&&p<t.d200;let act="HOLD",q=0,at=p,why="Nothing urgent. Keep it and watch the stop level.";
if(down&&(bad||p<Math.min(...s.hist.c.slice(-60,-5)))){act="SELL";q=h.q;why="Long-term trend is down and results or price have broken. Exit, in 2 parts over 2–3 days if the quantity is large."}
else if(down&&(gain<-15||mood<=-2)){act="REDUCE";q=Math.ceil(h.q/2);why="Below the 200-day average with a deep loss or bad news. Sell half; sell the rest if it closes under the stop. Do not average down."}
else if((s.rsi>=72&&gain>=20)||(w>20&&H.length>4)){act="BOOK PROFIT";q=Math.ceil(h.q*0.25);why=w>20?"Too large a share of your portfolio. Trim to lower risk.":"Overheated after a good gain. Take a quarter off."}
else if(!down&&!bad&&mood>=0&&s.scores.total>=55&&w<Math.max(12,Math.min(30,120/H.length))){at=Math.min(p,Math.max(t.d50||p,t.sup));q=Math.floor(Math.min(BUD,total*Math.max(0.12,Math.min(0.3,1.2/H.length))-val)/at);if(q>0){act="TOP UP";why="Healthy trend and score. Use a limit order near the buy price; buy half now only if it is already there."}}
return{t,act,q,at,why,gain,mood,loading:!nw}}
function today(){let h=`<div class="card"><h3>What to do today</h3><div class="row"><label>Money per buy (₹)<input type="number" value="${BUD}" onchange="BUD=+this.value;ls('dl_bud',BUD);render()"></label><button class="btn" onclick="for(const k in C)delete C[k];for(const k in NW)delete NW[k];render()">Refresh</button></div><p class="d">Rules on trend, results, RSI, position size and headlines. Check before placing any order. Tax and brokerage are not included.</p></div>`;
const lots={};for(const x of H){const o=lots[x.s]||={s:x.s,q:0,a:0};o.a=(o.a*o.q+x.a*x.q)/(o.q+x.q);o.q+=x.q}const got=Object.values(lots).map(x=>[x,need(x.s)]),total=got.reduce((a,[x,s])=>a+x.q*(s?.price||x.a),0);
if(!H.length)h+=`<div class="card">Import your holdings in the Portfolio tab to get advice for each stock.</div>`;
for(const[x,s]of got){if(!s||s.err){h+=`<div class="card"><b>${esc(x.s)}</b> <span class="k">${s?"No data":"Loading…"}</span></div>`;continue}const a=advise(x,s,total);
h+=`<div class="card"><h3>${esc(x.s)} <span class="tag ${/SELL|REDUCE/.test(a.act)?"b":"s"}">${a.act}</span> ${pc(a.gain)}</h3><div>${a.q?`<b>${a.act=="TOP UP"?"Buy":"Sell"} ${a.q} @ ₹${f(a.at,1)}</b> (≈₹${f(a.q*a.at)}) · `:""}Price ₹${f(a.t.p,1)} · Stop ₹${f(a.t.stop,1)} · Resistance ₹${f(a.t.resi,1)}</div><p class="d">${a.why}${a.loading?" (news still loading)":a.mood<0?" Recent headlines lean negative.":""}</p><button class="chip" onclick="CUR='${esc(x.s)}';go('Charts')">Chart</button></div>`}
const held=new Set(H.map(x=>x.s)),sec=new Set(),pick=[...D.stocks].sort((a,b)=>b.scores.total-a.scores.total).filter(s=>!held.has(s.symbol)&&s.scores.total>=55&&s.above200&&!s.signals.includes("red_flag")&&!sec.has(s.sector)&&sec.add(s.sector)).slice(0,5);
return h+`<div class="card tw"><h3>Long-term ideas</h3><p class="d">Best-scored stocks you do not own, one per sector. Buy in 3 parts over 2–3 months.</p><table><tr><th>Stock</th><th>Sector</th><th>Price</th><th>Buy near</th><th>Total qty</th><th>Score</th></tr>${pick.map(s=>{const at=Math.min(s.price,s.hist.d50.at(-1)||s.price);return`<tr><td>${esc(s.symbol)}</td><td>${esc(s.sector)}</td><td>${f(s.price,1)}</td><td>${f(at,1)}</td><td>${Math.floor(BUD/at)}</td><td>${s.scores.total}</td></tr>`}).join("")||"<tr><td>No stock passes right now.</td></tr>"}</table></div>`}
function news(){const n=needNews("_m","NSE stocks results order win downgrade");if(!n)return`<div class="card">Loading news…</div>`;
const col=(t,a)=>`<div class="card"><h3>${t}</h3>${a.map(x=>{const hit=D.stocks.filter(s=>new RegExp("(^|\\W)("+[s.symbol,s.name].map(v=>v.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")).join("|")+")(\\W|$)","i").test(x.title));return`<p><a href="${esc(x.link)}" target="_blank" rel="noopener" style="color:inherit">${esc(x.title)}</a><br>${hit.map(s=>`<span class="tag">${esc(s.symbol)} ${pc(s.chg1d)}</span>`).join("")}<span class="k">${esc(x.date.slice(0,16))}</span></p>`}).join("")||"<p class='d'>None.</p>"}</div>`;
return`<p class="d">Direction is guessed from headline words. The % beside a stock shows what the price actually did.</p>`+col("▲ Good news: may rise",n.filter(x=>x.score>0))+col("▼ Bad news: may fall",n.filter(x=>x.score<0))+col("Neutral / unclear",n.filter(x=>!x.score).slice(0,8))}
function picker(){CUR=CUR||H[0]?.s||D.stocks[0]?.symbol||"RELIANCE";return`<div class="card row"><label>NSE symbol<input value="${esc(CUR)}" style="width:150px" onchange="CUR=this.value.trim().toUpperCase();render()"></label></div>`}
function charts(){const h=picker(),s=need(CUR);if(!s||s.err)return h+`<div class="card">${s?"No data for this symbol.":"Loading…"}</div>`;const t=stat(s),m=t.rg(21),q=t.rg(63);
return h+`<div class="card"><div id="cv" style="height:360px"></div><p class="d">Green/red candles: each day's move. Orange line: 50-day average. Blue: 200-day average. Bars: volume.</p></div><div class="card"><h3>In simple words</h3><p>${t.p>t.d200?"Long-term trend is <b class='up'>up</b>":"Long-term trend is <b class='dn'>down</b>"}; short-term price is ${t.p>t.d50?"above":"below"} its 50-day average. RSI ${f(s.rsi)} means ${s.rsi>70?"buyers are stretched, a dip is common":s.rsi<30?"heavily sold, a bounce is possible":"neither overheated nor washed out"}. Support (recent floor) ₹${f(t.sup,1)}, resistance (ceiling) ₹${f(t.resi,1)}.</p><h3>Likely range, not a forecast of direction</h3><p>1 month: ₹${f(m[0])} – ₹${f(m[1])}<br>3 months: ₹${f(q[0])} – ₹${f(q[1])}</p><p class="d">From past volatility: roughly 2 times in 3 the price stays inside, if conditions stay similar.</p></div>`}
async function draw(){const s=C[CUR];if(!s||s.err)return;if(!window.LightweightCharts)await lib("https://cdn.jsdelivr.net/npm/lightweight-charts@4.2.0/dist/lightweight-charts.standalone.production.js");const el=$("cv");if(!el||el.firstChild)return;
const h=s.hist,ch=LightweightCharts.createChart(el,{autoSize:true,layout:{background:{color:"transparent"},textColor:"#888"},grid:{vertLines:{visible:false},horzLines:{color:"#8883"}}}),T=h.t.map(x=>new Date((x+19800)*1000).toISOString().slice(0,10));
const k=ch.addCandlestickSeries();k.setData(h.c.map((c,i)=>({time:T[i],open:h.o?.[i]??c,high:h.h?.[i]??c,low:h.l?.[i]??c,close:c})));
const v=ch.addHistogramSeries({priceScaleId:"v",color:"#8886"});v.setData(h.v.map((x,i)=>({time:T[i],value:x})));ch.priceScale("v").applyOptions({scaleMargins:{top:0.8,bottom:0}});
for(const[a,col]of[[h.d50,"#e0a847"],[h.d200,"#4a90e2"]])ch.addLineSeries({color:col,lineWidth:1}).setData(a.map((x,i)=>x==null?{time:T[i]}:{time:T[i],value:x}));
const t=stat(s);for(const[title,price]of[["Support",t.sup],["Resistance",t.resi],["Stop",t.stop]])k.createPriceLine({price,title,color:"#888",lineStyle:2});ch.timeScale().fitContent()}
function results(){const h=picker(),s=need(CUR);if(!s||s.err||!s.fin?.q?.length)return h+`<div class="card">${s?"Quarterly results are not available from the data source.":"Loading…"}</div>`;const q=s.fin.q,g=(i,k)=>i>=4&&q[i-4][k]>0?pc((q[i][k]/q[i-4][k]-1)*100):"–";
return h+`<div class="card tw"><h3>${esc(s.name)}: quarterly results (₹ crore)</h3><table><tr><th>Quarter</th><th>Sales</th><th>YoY</th><th>Op. profit</th><th>Net profit</th><th>YoY</th><th>EPS</th></tr>${q.map((x,i)=>`<tr><td>${esc(x.d)}</td><td>${f(x.rev)}</td><td>${g(i,"rev")}</td><td>${f(x.op)}</td><td>${f(x.ni)}</td><td>${g(i,"ni")}</td><td>${f(x.eps,2)}</td></tr>`).reverse().join("")}</table></div>${s.review?`<div class="card"><h3>Verdict: ${s.review.verdict}</h3>${s.review.good.map(x=>`<p class="up">✓ ${esc(x)}</p>`).join("")}${s.review.bad.map(x=>`<p class="dn">✗ ${esc(x)}</p>`).join("")}</div>`:""}`}

// ---- Full details for every stock + plain-language notes ----
const KEYS=["pe","eps","opm","opmY","npm","roe","de","salesGrowth","profitGrowth","profitQoQ","fin","review","hist","rsi","above200","scores"];
async function enrich(){const todo=[...D.stocks];let n=0;const work=async()=>{let s;while((s=todo.shift())){try{const x=await jget("/api/stock/"+encodeURIComponent(s.symbol));
for(const k of KEYS)if(x[k]!=null&&!(k=="scores"&&x.partial))s[k]=x[k];s.signals=[...new Set([...s.signals,...x.signals])];if(x.fin)s.partial=false}catch(e){}
if((++n%6==0||!todo.length)&&document.activeElement?.tagName!="INPUT")render()}};await Promise.all([work(),work(),work(),work()])}
const wait=setInterval(()=>{if(D.stocks.length&&!D.loading){clearInterval(wait);enrich()}},1500);
const v=(x,u="")=>x==null?"–":f(x,1)+u;
const facts=s=>`PE ${v(s.pe)} · EPS ${v(s.eps)} · OPM ${v(s.opm,"%")} · ROE ${v(s.roe,"%")} · Sales YoY ${v(s.salesGrowth,"%")} · Profit YoY ${v(s.profitGrowth,"%")}`;
sigRow=s=>`<div data-s="${esc(s.symbol)}" onclick="openS(this.dataset.s)" style="padding:7px 0;border-top:1px solid var(--bd);cursor:pointer"><b>${esc(s.symbol)}</b> ₹${f(s.price,1)} ${pc(s.chg1d)}<br><span class="k">${facts(s)} · Score ${s.scores.total}</span><br><b>${call(s)[0]}</b> ${sigTags(s)}</div>`;
function call(s){if(s.signals.includes("red_flag"))return["🔴 Avoid for now","Results or debt show a warning. Do not add money until a better quarter."];
if(!s.above200)return["🟡 Wait","The price is in a long-term downtrend. Wait until it climbs back above its 200-day average."];
if(s.scores.total>=60)return s.rsi>70?["🟡 Good, but wait for a dip","It has run up fast."]:["🟢 Can buy in parts","Trend and overall score are healthy."];
return["🟡 Hold and watch","Nothing strong enough to add, nothing alarming."]}
function simple(s){const L=[["Price vs earnings (PE)",s.pe,x=>x<20?"Cheap to fair. Check why it is cheap.":x<40?"Fair to costly.":"Costly: needs fast growth to justify it."],
["Earnings per share (EPS)",s.eps,x=>x>0?"The company earns this many rupees a year for each share.":"The company is losing money."],
["Operating margin (OPM)",s.opm,x=>`Keeps ₹${f(x)} from every ₹100 of sales before interest and tax.`],
["Return on equity (ROE)",s.roe,x=>x>=15?"Uses shareholders’ money well.":"Weak to average use of shareholders’ money."],
["Debt to equity",s.de,x=>x<=0.5?"Little debt.":x<=1.5?"Manageable debt.":"High debt (normal for banks and lenders)."],
["Sales growth in a year",s.salesGrowth,x=>x>=12?"Business is growing well.":x>=0?"Growing slowly.":"Sales are shrinking."],
["Profit growth in a year",s.profitGrowth,x=>x>=15?"Profit is growing well.":x>=0?"Profit is nearly flat to modest.":"Profit has fallen."]];
const c=call(s);return`<div class="card"><h3>${c[0]}</h3><p>${c[1]}</p>${L.map(([n,x,t])=>`<p><b>${n}: ${v(x)}</b><br><span class="k">${x==null?"Not available from the data source.":t(x)}</span></p>`).join("")}<p class="k">Verify on <a href="https://www.screener.in/company/${encodeURIComponent(s.symbol)}/" target="_blank" rel="noopener">Screener.in</a></p></div>`}
const prior=(q,x)=>q.find(y=>y.d.slice(5,7)==x.d.slice(5,7)&&+y.d.slice(0,4)==x.d.slice(0,4)-1);
const chg=(a,b)=>a!=null&&b>0?(a/b-1)*100:null;
const margin=x=>x&&x.rev&&x.op!=null?x.op/x.rev*100:null;
function notes(q){const L=q.at(-1),P=q.at(-2),Y=prior(q,L),n=[];
for(const[k,name]of[["rev","Sales"],["ni","Net profit"]]){if(L[k]==null){n.push(name+" is not reported by the data source.");continue}let t=`${name} was ₹${f(L[k])} crore`;
for(const[b,w]of[[Y,"the same quarter last year"],[P,"the previous quarter"]]){const c=b?chg(L[k],b[k]):null;if(c!=null)t+=`, ${c>=0?"up":"down"} ${f(Math.abs(c),1)}% from ${w}`}n.push(t+".")}
const m=margin(L),m0=margin(Y);if(m!=null)n.push(`Operating margin ${f(m,1)}%${m0!=null?(m>=m0?", better than":", weaker than")+` last year’s ${f(m0,1)}%`:""}.`);
if(!Y)n.push("Last year’s same quarter is missing, so year-on-year change cannot be shown.");return n}
function fullResults(s){const q=s.fin?.q;if(!q?.length)return"";return`<div class="card"><h3>Latest quarter (${esc(q.at(-1).d)}): what it means</h3>${notes(q).map(x=>`<p>• ${x}</p>`).join("")}</div><div class="card tw"><table><tr><th>Quarter</th><th>Sales</th><th>YoY</th><th>OPM</th><th>Net profit</th><th>YoY</th><th>EPS</th></tr>${[...q].reverse().map(x=>{const y=prior(q,x);return`<tr><td>${esc(x.d)}</td><td>${f(x.rev)}</td><td>${pc(chg(x.rev,y?.rev))}</td><td>${v(margin(x),"%")}</td><td>${f(x.ni)}</td><td>${pc(chg(x.ni,y?.ni))}</td><td>${v(x.eps)}</td></tr>`}).join("")}</table></div><div class="card">${bars(q,"rev","var(--ac)","Sales, ₹ crore")}${bars(q,"ni","var(--wn)","Net profit, ₹ crore")}</div>`}
results=function(){const h=picker(),s=need(CUR);if(!s||s.err)return h+`<div class="card">${s?"No data for this symbol.":"Loading…"}</div>`;return h+simple(s)+(fullResults(s)||`<div class="card">Quarterly results are not available from the data source.</div>`)};
const baseSheet=sheet;
sheet=s=>baseSheet(s).replace('<div class="card grid" style="margin-top:10px">',()=>simple(s)+(s.fin?.q?.length?`<div class="card"><h3>Latest result notes</h3>${notes(s.fin.q).map(x=>`<p>• ${x}</p>`).join("")}</div>`:"")+'<div class="card grid" style="margin-top:10px">');

// ---- Early reversal radar ----
const emaR=(a,n)=>{let e=a[0];return a.map(x=>e+=2/(n+1)*(x-e))};
const rsiA=c=>{let g=0,l=0;return c.map((x,i)=>{const d=i?x-c[i-1]:0;g+=(Math.max(d,0)-g)/14;l+=(Math.max(-d,0)-l)/14;return l?100-100/(1+g/l):50})};
function turn(s,dir){const c=s.hist?.c;if(!c||c.length<80)return null;const k=dir>0?1:-1,p=c.at(-1),r=rsiA(c),a=c.slice(-60,-15),b=c.slice(-15),ext=x=>dir>0?Math.min(...x):Math.max(...x),x0=ext(a),x1=ext(b),r0=r[c.lastIndexOf(x0,c.length-16)],r1=r[c.lastIndexOf(x1)];
const m=emaR(c,12).map((x,i)=>x-ema26(c)[i]),sig=emaR(m,9),hi=m.map((x,i)=>x-sig[i]),ma=mean(c.slice(-20)),why=[];
const from=(p/(dir>0?Math.max(...c.slice(-250)):Math.min(...c.slice(-250)))-1)*100;if(dir>0?from>-12:from<20)return null;
if(k*(x1-x0)<0&&k*(r1-r0)>3)why.push(dir>0?"Price made a new low but selling pressure was weaker":"Price made a new high but buying pressure was weaker");
if(k*(hi.at(-1)-hi.at(-4))>0&&k*(hi.at(-4)-hi.at(-8))>0)why.push("Momentum has been turning "+(dir>0?"up":"down"));
if(k*(p-ma)>0&&c.slice(-8,-1).some((x,i)=>k*(x-mean(c.slice(-27+i,-7+i)))<0))why.push("Price just crossed "+(dir>0?"above":"below")+" its 20-day average");
const v=s.hist.v||[];let w=0,o=0;for(let i=c.length-10;i<c.length;i++)k*(c[i]-c[i-1])>0?w+=v[i]||0:o+=v[i]||0;if(w>o*1.3)why.push("More shares traded on "+(dir>0?"rising":"falling")+" days");
if(k*(ext(c.slice(-7))-x1)>0)why.push(dir>0?"Recent dips are stopping higher":"Recent rallies are stopping lower");
const last=c.slice(-20);return{n:why.length,why,trigger:dir>0?Math.max(...last):Math.min(...last),stop:Math.min(...c.slice(-30))*0.98}}
function ema26(c){return C26.get(c)||C26.set(c,emaR(c,26)).get(c)}const C26=new WeakMap();
TABS.splice(1,0,"Reversals");
function reversals(){const list=dir=>D.stocks.map(s=>[s,turn(s,dir)]).filter(([s,t])=>t&&t.n>=3&&!(dir>0&&s.signals.includes("red_flag"))).sort((a,b)=>b[1].n-a[1].n||b[0].scores.total-a[0].scores.total);
const card=(dir,[s,t])=>`<div class="card" onclick="openS('${esc(s.symbol)}')"><h3>${esc(s.symbol)} <span class="tag ${dir>0?"s":"b"}">${t.n} of 5 clues</span> ${H.some(h=>h.s==s.symbol)?'<span class="tag">You own this</span>':""}</h3><p>${t.why.join(". ")}.</p><p><b>${dir>0?`Priority ${t.n>=4?"HIGH":"watch"}: confirmed only on a close above ₹${f(t.trigger,1)}. Exit if below ₹${f(t.stop,1)}.`:`Caution: a close below ₹${f(t.trigger,1)} confirms weakness. Consider booking some profit.`}</b></p><span class="k">${facts(s)}</span></div>`;
return`<h3>Turning up early</h3><p class="d">Fallen stocks showing signs of a turn before it is confirmed. Many such signs fail, so buy small, or wait for the trigger price.</p>${list(1).map(x=>card(1,x)).join("")||'<div class="card">None right now.</div>'}<h3>May be turning down</h3>${list(-1).map(x=>card(-1,x)).join("")||'<div class="card">None right now.</div>'}`}
const prevRender=render;render=function(){if(tab=="Reversals")$("app").innerHTML=reversals();else prevRender()};

// ---- Per-stock health checklist ----
const baseSimple=simple;
simple=function(s){const Q=[["Is the business growing?",s.salesGrowth,x=>x>0],["Is profit growing?",s.profitGrowth,x=>x>0],["Is debt under control?",s.de,x=>x<=1.5],["Does it use money well?",s.roe,x=>x>=12],["Is the long-term price trend up?",s.above200,x=>x]];
const pos=s.high52>s.low52?Math.round((s.price-s.low52)/(s.high52-s.low52)*100):null,t=s.hist?stat(s):null;
return`<div class="card"><h3>Health check</h3>${Q.map(([q,x,ok])=>`<p>${x==null?"⚪":ok(x)?"✅":"❌"} ${q}</p>`).join("")}${pos==null?"":`<p>Price position in the last year (0 = lowest, 100 = highest): <b>${pos}</b></p><div class="bar" style="width:${Math.max(2,Math.min(100,pos))}%"></div>`}${t?`<p>Floor ₹${f(t.sup,1)} · Ceiling ₹${f(t.resi,1)} · Exit level ₹${f(t.stop,1)}</p>`:""}</div>`+baseSimple(s)};
