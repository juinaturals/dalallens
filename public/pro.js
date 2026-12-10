// Pro tabs: Today (advice), News, Charts, Results. Rule-based, not predictions.
TABS.unshift("Today","News","Charts","Results");tab="Today";
const C={},NW={};let CUR="",BUD=+ls("dl_bud")||50000;
const baseRender=render;
render=function(){const P={Today:today,News:news,Charts:charts,Results:results}[tab];if(!P){baseRender();if(tab=="Portfolio")$("app").insertAdjacentHTML("afterbegin",`<div class="card"><h3>Excel import</h3><p class="d">Columns: Symbol, Quantity, Average Price, Buy Date. Use the upload box below.</p><button class="btn" onclick="tpl()">Download .xlsx template</button></div>`);const p=$("pf");if(p)p.accept+=",.xlsx,.xls";return}$("app").innerHTML=P();if(tab=="Charts")draw()};
const lib=u=>new Promise((ok,no)=>{const s=document.createElement("script");s.src=u;s.onload=ok;s.onerror=no;document.head.appendChild(s)});
const xl=()=>window.XLSX?Promise.resolve():lib("https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js");
const baseFile=onFile;
onFile=async function(i){const file=i.files[0];if(!file||!/\.xlsx?$/i.test(file.name))return baseFile(i);i.value="";await xl();const w=XLSX.read(await file.arrayBuffer(),{cellDates:true});const all=[...w.SheetNames].sort((a,b)=>/equity/i.test(b)-/equity/i.test(a)).map(n=>XLSX.utils.sheet_to_csv(w.Sheets[n],{dateNF:"yyyy-mm-dd",rawNumbers:true}));csvImport(all.find(t=>/qty|quantity|units/i.test(t))||all[0])};
async function tpl(){await xl();const w=XLSX.utils.book_new();XLSX.utils.book_append_sheet(w,XLSX.utils.aoa_to_sheet([["Symbol","Quantity","Average Price","Buy Date"],["TCS",10,3200,"2025-01-15"]]),"Holdings");XLSX.writeFile(w,"dalallens-portfolio.xlsx")}
function need(s){if(s in C){const d=get(s);if(C[s]&&d)C[s].price=d.price;return C[s]}C[s]=null;jget("/api/stock/"+encodeURIComponent(s)).catch(()=>(setTimeout(()=>delete C[s],30000),{err:1})).then(x=>{C[s]=x;render()});return null}
function needNews(k,q){if(k in NW)return NW[k];NW[k]=null;fetch("/api/news?q="+encodeURIComponent(q)).then(r=>r.json()).then(x=>x.items||[]).catch(()=>[]).then(x=>{NW[k]=x;setTimeout(()=>delete NW[k],x.length?3e5:3e4);render()});return null}
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length;
function stat(s){const h=s.hist,c=h.c,p=c.at(-1),n=c.length;const tr=c.slice(-14).map((x,i)=>{const j=n-14+i;return Math.max((h.h?.[j]??x)-(h.l?.[j]??x),Math.abs(x-c[j-1]))});
const r=c.slice(-90).map((x,i,a)=>i?Math.log(x/a[i-1]):0).slice(1),m=mean(r),sd=Math.sqrt(mean(r.map(x=>(x-m)**2)));
const atr=mean(tr),d50=h.d50.at(-1),d200=h.d200.at(-1),sup=Math.min(...c.slice(-60)),resi=Math.max(...c.slice(-120));
return{p,atr,d50,d200,sup,resi,stop:Math.max(Math.min(sup,p-2*atr)*0.99,p-3.5*atr),rg:d=>[p*Math.exp(-sd*Math.sqrt(d)),p*Math.exp(sd*Math.sqrt(d))]}}
function advise(h,s,total){const t=stat(s),p=t.p,val=h.q*p,gain=(p/h.a-1)*100,w=val/total*100,nw=needNews(h.s,s.name+" share"),mood=(nw||[]).slice(0,6).reduce((a,x)=>a+x.score,0);
const bad=s.signals.includes("red_flag"),down=t.d200&&p<t.d200;let act="HOLD",q=0,at=p,why="Nothing urgent. Keep it and watch the stop level.";
if(down&&(bad||p<Math.min(...s.hist.c.slice(-60,-5)))){act="SELL";q=h.q;why="Long-term trend is down and results or price have broken. Exit, in 2 parts over 2–3 days if the quantity is large."}
else if(down&&(gain<-15||mood<=-2)){act="REDUCE";q=Math.ceil(h.q/2);why="Below the 200-day average with a deep loss or bad news. Sell half; sell the rest if it closes under the stop. Do not average down."}
else if((s.rsi>=72&&gain>=20)||w>CAP){act="BOOK PROFIT";q=w>CAP?Math.min(h.q,Math.ceil((val-total*CAP/100)/p)):Math.ceil(h.q*0.25);why=w>CAP?"Too large a share of your portfolio. Trim to lower risk.":"Overheated after a good gain. Take a quarter off."}
else if(!down&&!bad&&mood>=0&&s.scores.total>=55&&w<CAP){at=Math.min(p,Math.max(t.d50||p,t.sup));q=Math.floor(Math.min(BUD,total*CAP/100-val)/at);if(q>0){act="TOP UP";why="Healthy trend and score. Use a limit order near the buy price; buy half now only if it is already there."}}
return{t,act,q,at,why,gain,mood,loading:!nw}}
function today(){let h=`<div class="card"><h3>What to do today</h3><div class="row"><label>Money per buy (₹)<input type="number" value="${BUD}" onchange="BUD=+this.value;ls('dl_bud',BUD);render()"></label><button class="btn" onclick="for(const k in C)delete C[k];for(const k in NW)delete NW[k];render()">Refresh</button></div><p class="d">Rules on trend, results, RSI, position size and headlines. Check before placing any order. Tax and brokerage are not included.</p></div>`;
const lots={};for(const x of H){const o=lots[x.s]||={s:x.s,q:0,a:0};o.a=(o.a*o.q+x.a*x.q)/(o.q+x.q);o.q+=x.q}const perf=x=>(get(x.s)?.price||x.a)/x.a;const got=Object.values(lots).sort((a,b)=>perf(b)-perf(a)).map(x=>[x,need(x.s)]),total=got.reduce((a,[x,s])=>a+x.q*(s?.price||x.a),0);
if(!H.length)h+=`<div class="card">Import your holdings in the Portfolio tab to get advice for each stock.</div>`;
for(const[x,s]of got){if(!s||s.err){h+=`<div class="card"><b>${esc(x.s)}</b> <span class="k">${s?"No data":"Loading…"}</span></div>`;continue}const a=advise(x,s,total);
h+=`<div class="card"><h3>${esc(x.s)} <span class="tag ${/SELL|REDUCE/.test(a.act)?"b":"s"}">${a.act}</span> ${pc(a.gain)}</h3><div>${a.q?`<b>${a.act=="TOP UP"?"Buy":"Sell"} ${a.q} @ ₹${f(a.at,1)}</b> (≈₹${f(a.q*a.at)}) · `:""}Price ₹${f(a.t.p,1)} · Stop ₹${f(a.t.stop,1)} · Resistance ₹${f(a.t.resi,1)}</div><p class="d">${a.why}${a.loading?" (news still loading)":a.mood<0?" Recent headlines lean negative.":""}</p><button class="chip" onclick="CUR='${esc(x.s)}';go('Charts')">Chart</button></div>`}
const held=new Set(H.map(x=>x.s)),sec=new Set(),pick=[...D.stocks].sort((a,b)=>b.scores.total-a.scores.total).filter(s=>!held.has(s.symbol)&&s.scores.total>=55&&s.above200&&!s.signals.includes("red_flag")&&!sec.has(s.sector)&&sec.add(s.sector)).slice(0,5);
return h+`<div class="card tw"><h3>Long-term ideas</h3><p class="d">Best-scored stocks you do not own, one per sector. Buy in 3 parts over 2–3 months.</p><table><tr><th>Stock</th><th>Sector</th><th>Price</th><th>Buy near</th><th>Total qty</th><th>Score</th></tr>${pick.map(s=>{const at=Math.min(s.price,s.hist.d50.at(-1)||s.price);return`<tr><td>${esc(s.symbol)}</td><td>${esc(s.sector)}</td><td>${f(s.price,1)}</td><td>${f(at,1)}</td><td>${Math.floor(BUD/at)}</td><td>${s.scores.total}</td></tr>`}).join("")||"<tr><td>No stock passes right now.</td></tr>"}</table></div>`}
function news(){const n=needNews("_m","NSE stocks results order win downgrade");if(!n)return`<div class="card">Loading news…</div>`;const eco=needNews("_e","India economy RBI inflation GDP Sensex")||[];if(!n.length&&!eco.length)return`<div class="card">News sources did not respond. Retrying in 30 seconds.</div>`;
const col=(t,a)=>`<div class="card"><h3>${t}</h3>${a.map(x=>{const hit=D.stocks.filter(s=>new RegExp("(^|\\W)("+[s.symbol,s.name].map(v=>v.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")).join("|")+")(\\W|$)","i").test(x.title));return`<p><a href="${esc(x.link)}" target="_blank" rel="noopener" style="color:inherit">${esc(x.title)}</a><br>${hit.map(s=>`<span class="tag">${esc(s.symbol)} ${pc(s.chg1d)}</span>`).join("")}<span class="k">${esc(x.date.slice(0,16))}</span></p>`}).join("")||"<p class='d'>None.</p>"}</div>`;
return`<p class="d">Direction is guessed from headline words. The % beside a stock shows what the price actually did.</p>`+col("▲ Good news: may rise",n.filter(x=>x.score>0))+col("▼ Bad news: may fall",n.filter(x=>x.score<0))+col("Economy and market headlines",eco.slice(0,10))+col("Neutral / unclear",n.filter(x=>!x.score).slice(0,8))}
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

// ---- All stocks: best performers first, expandable, saved for 5 hours ----
const OPEN=new Set();let AS={q:"",by:"ret6m",show:"all"};
const BY={ret6m:["6 months",s=>s.ret6m],chg1d:["Today",s=>s.chg1d],score:["Score",s=>s.scores.total]};
const SHOW={all:["All",()=>true],mine:["My holdings",s=>H.some(h=>h.s==s.symbol)],wl:["Watchlist",s=>WL.includes(s.symbol)],buy:["🟢 Can buy",s=>call(s)[0].startsWith("🟢")],avoid:["🔴 Avoid",s=>call(s)[0].startsWith("🔴")]};
function asList(){const q=AS.q.toLowerCase(),val=BY[AS.by][1];
return D.stocks.filter(s=>SHOW[AS.show][1](s)&&(s.symbol+s.name+s.sector).toLowerCase().includes(q)).sort((a,b)=>(val(b)??-1e9)-(val(a)??-1e9)).map((s,i)=>{const o=OPEN.has(s.symbol),id=esc(s.symbol);
return`<div class="card"><div data-s="${id}" onclick="flip(this.dataset.s)" style="cursor:pointer"><b>${o?"▾":"▸"} ${i+1}. ${id}</b> ₹${f(s.price,2)} · Today ${pc(s.chg1d)} · 6M ${pc(s.ret6m)}<br><span class="k">${esc(s.name)} · Score ${s.scores.total}</span> · ${call(s)[0]}</div>${o?`<p class="k">${facts(s)}</p>${simple(s)}${s.fin?.q?.length?fullResults(s):""}<button class="btn" data-s="${id}" onclick="openS(this.dataset.s)">Full chart</button>`:""}</div>`}).join("")||'<div class="card">No stocks match.</div>'}
function flip(s){OPEN.has(s)?OPEN.delete(s):OPEN.add(s);render()}
function stocksTab(){const chips=(o,k)=>Object.keys(o).map(x=>`<button class="chip ${AS[k]==x?"on":""}" onclick="AS.${k}='${x}';render()">${o[x][0]}</button>`).join("");
const up=D.stocks.filter(s=>s.chg1d>0).length;
return`<div class="card"><p><b class="up">${up} up</b> · <b class="dn">${D.stocks.filter(s=>s.chg1d<0).length} down</b> today, out of ${D.stocks.length}</p><div class="row">Rank by ${chips(BY,"by")}</div><div class="row" style="margin-top:8px">${chips(SHOW,"show")}</div><div class="row" style="margin-top:8px"><input placeholder="Search name or sector" value="${esc(AS.q)}" style="width:200px" oninput="AS.q=this.value;$('asl').innerHTML=asList()"><button class="chip" onclick="OPEN.clear();render()">Collapse all</button><button class="chip" onclick="reload()">Refresh data</button></div></div><div id="asl">${asList()}</div>`}
function reload(){try{Object.keys(localStorage).filter(k=>k.startsWith("dl_s:")).forEach(k=>localStorage.removeItem(k))}catch(e){}for(const k in C)delete C[k];enrich()}
TABS.unshift("Stocks");tab="Stocks";
const render4=render;render=function(){if(tab=="Stocks")$("app").innerHTML=stocksTab();else render4()};
setInterval(enrich,18e6);
const basePort=pPort;pPort=()=>{const g=h=>{const s=get(h.s);return s?s.price/h.a:0};H.sort((a,b)=>g(b)-g(a));return basePort()};

// ---- Portfolio dashboard and rebalancing plan ----
let CAP=+ls("dl_cap")||9,IDX=null,ALL=null,AN={q:"",n:50},MORE=false;
function line(sets){const all=sets.flatMap(x=>x[1]),lo=Math.min(...all),hi=Math.max(...all);return`<svg viewBox="0 0 600 180" style="width:100%">${sets.map(([n,a,col])=>`<polyline fill="none" stroke="${col}" stroke-width="2" points="${a.map((y,i)=>i/(a.length-1)*600+","+(170-(y-lo)/(hi-lo||1)*160)).join(" ")}"/>`).join("")}</svg>${sets.map(([n,a,col])=>`<span style="color:${col};margin-right:12px">● ${n} ${pc(a.at(-1)-100)}</span>`).join("")}`}
const hbar=(n,p,max,txt,col)=>`<div style="display:flex;gap:8px;align-items:center;font-size:13px;margin:3px 0"><span style="width:95px">${esc(n)}</span><span style="flex:1"><span style="display:block;height:10px;border-radius:3px;width:${Math.min(100,Math.abs(p)/max*100)}%;background:var(${col})"></span></span><span style="width:70px;text-align:right">${txt}</span></div>`;
function dash(){if(!H.length)return"";const lots={};for(const x of H){const o=lots[x.s]||={s:x.s,q:0,a:0};o.a=(o.a*o.q+x.a*x.q)/(o.q+x.q);o.q+=x.q}
const L=Object.values(lots).map(h=>[h,need(h.s)]),ok=L.filter(([h,s])=>s&&!s.err),total=L.reduce((t,[h,s])=>t+h.q*(s?.price||h.a),0);
if(ok.length<L.length)return`<div class="card">Analysing your stocks: ${ok.length} of ${L.length} ready. ${L.filter(x=>x[1]?.err).map(x=>esc(x[0].s)).join(", ")}</div>`+(ok.length?plan(ok,total):"");
const val=([h,s])=>h.q*s.price;ok.sort((a,b)=>val(b)-val(a));const mw=Math.max(...ok.map(x=>val(x)/total*100),CAP),gain=([h,s])=>(s.price/h.a-1)*100,mg=Math.max(...ok.map(x=>Math.abs(gain(x))),1);
let h=`<div class="card"><h3>Share of portfolio by stock</h3><p class="d">Red means above your ${CAP}% limit.</p>${ok.map(x=>{const w=val(x)/total*100;return hbar(x[0].s,w,mw,f(w,1)+"%",w>CAP?"--dn":"--ac")}).join("")}</div><div class="card"><h3>Profit or loss by stock</h3>${[...ok].sort((a,b)=>gain(b)-gain(a)).map(x=>hbar(x[0].s,gain(x),mg,pc(gain(x)),gain(x)>=0?"--up":"--dn")).join("")}</div>`;
if(!IDX){IDX=[];fetch("/api/indices").then(r=>r.json()).then(x=>{IDX=x.indices||[];render()}).catch(()=>{})}
if(IDX.length){const n=Math.min(250,...ok.map(x=>x[1].hist.c.length),...IDX.map(i=>i.c.length)),mine=Array.from({length:n},(_,i)=>ok.reduce((t,[h,s])=>t+h.q*s.hist.c.at(i-n),0)),base=a=>a.slice(-n).map(v=>v/a.at(-n)*100),ret=(a,d)=>a.length>d?pc((a.at(-1)/a.at(-1-d)-1)*100):"–";
h+=`<div class="card"><h3>Your stocks vs the market</h3>${line([["Yours",base(mine),"#0b9c82"],...IDX.slice(0,2).map((x,i)=>[x.name,base(x.c),["#e0a847","#4a90e2"][i]])])}<div class="tw"><table><tr><th></th><th>1M</th><th>3M</th><th>6M</th></tr>${[{name:"Your stocks",c:mine},...IDX].map(x=>`<tr><td>${x.name}</td><td>${ret(x.c,21)}</td><td>${ret(x.c,63)}</td><td>${ret(x.c,126)}</td></tr>`).join("")}</table></div><p class="d">Shows how today’s holdings would have moved. It is not your actual return, since buy dates and past sales are not included.</p></div>`}
return plan(ok,total)+h}
function plan(ok,total){const sells=[],buys=[],sec={},limit=total*CAP/100;let cash=0;
for(const[h,s]of ok){const a=advise(h,s,total),val=h.q*s.price;let q=0,why=a.why;if(/SELL|REDUCE/.test(a.act))q=a.q;const over=Math.ceil((val-limit)/s.price);if(over>q){q=Math.min(h.q,over);why=`Above your ${CAP}% limit.`}
if(q>0){sells.push([h.s,q,s.price,why]);cash+=q*s.price}sec[s.sector]=(sec[s.sector]||0)+val-q*s.price}
let money=cash+BUD;const add=(sym,s,have,why)=>{const at=Math.min(s.price,s.hist.d50.at(-1)||s.price),room=Math.min(limit-have,money,s.sector&&s.sector!="Other"?total*0.25-(sec[s.sector]||0):1e12),q=Math.floor(room/at);if(q>0&&buys.length<8){buys.push([sym,q,at,why]);money-=q*at;sec[s.sector]=(sec[s.sector]||0)+q*at}};
for(const[h,s]of[...ok].sort((a,b)=>b[1].scores.total-a[1].scores.total))if(!sells.some(x=>x[0]==h.s)&&s.above200&&s.scores.total>=55&&!s.signals.includes("red_flag"))add(h.s,s,h.q*s.price,"Top up: you own it, trend and score are healthy.");
for(const s of[...D.stocks].sort((a,b)=>b.scores.total-a.scores.total))if(!ok.some(x=>x[0].s==s.symbol)&&s.above200&&s.scores.total>=60&&!s.signals.includes("red_flag")&&s.hist)add(s.symbol,s,0,`New: ${s.sector}, score ${s.scores.total}.`);
const tbl=(a,w)=>a.length?`<div class="tw"><table><tr><th>Stock</th><th>${w} qty</th><th>Price</th><th>Amount</th><th>Why</th></tr>${a.map(x=>`<tr><td>${esc(x[0])}</td><td>${x[1]}</td><td>${f(x[2],2)}</td><td>₹${f(x[1]*x[2])}</td><td style="white-space:normal;text-align:left;min-width:180px">${x[3]}</td></tr>`).join("")}</table></div>`:'<p class="d">Nothing to do.</p>';
return`<div class="card"><h3>Your next steps</h3><div class="row"><label>Max % per stock<input type="number" value="${CAP}" onchange="CAP=Math.min(100,Math.max(2,+this.value||9));ls('dl_cap',CAP);render()"></label><label>Fresh money to invest (₹)<input type="number" value="${BUD}" onchange="BUD=Math.max(0,+this.value);ls('dl_bud',BUD);render()"></label></div>${ok.length<100/CAP?`<p class="wn">With a ${CAP}% limit you need at least ${Math.ceil(100/CAP)} stocks. You have ${ok.length}, so move gradually.</p>`:""}<h3>1. Sell or trim (frees ₹${f(cash)})</h3>${tbl(sells,"Sell")}<h3>2. Buy</h3>${tbl(buys,"Buy")}<p class="d">Cash left: ₹${f(money)}. Use limit orders. Check capital gains tax and charges before selling.</p></div>`}

// ---- Every NSE stock ----
function allNse(){if(!ALL){ALL=0;fetch("all.json").then(r=>r.ok?r.json():[]).catch(()=>[]).then(x=>{ALL=x;render()})}if(!ALL)return'<div class="card">Loading…</div>';if(!ALL.length)return'<div class="card">The full list is not built yet. In GitHub, run Actions → Update market data.</div>';
return`<div class="card"><h3>All NSE and BSE stocks (${ALL.length})</h3><p class="d">Best 6-month performers first. Updated once a day. Tap to analyse.</p><input placeholder="Search symbol or company" value="${esc(AN.q)}" oninput="AN.q=this.value;AN.n=50;$('anl').innerHTML=anRows()"></div><div id="anl">${anRows()}</div>`}
function anRows(){const q=AN.q.toLowerCase(),r=ALL.filter(x=>(x[0]+" "+x[1]).toLowerCase().includes(q)).sort((a,b)=>(b[4]??-1e9)-(a[4]??-1e9));return`<div class="card tw"><table><tr><th>Stock</th><th>Company</th><th>Price</th><th>Day</th><th>6M</th><th>Trend</th></tr>${r.slice(0,AN.n).map(x=>`<tr class="r" data-s="${esc(x[0])}" onclick="CUR=this.dataset.s;go('Charts')"><td>${esc(x[0])}</td><td style="text-align:left">${esc(x[1])}</td><td>${f(x[2],2)}</td><td>${pc(x[3])}</td><td>${pc(x[4])}</td><td>${x[5]==null?"–":x[5]?"▲":"▼"}</td></tr>`).join("")}</table>${r.length>AN.n?`<button class="chip" onclick="AN.n+=100;$('anl').innerHTML=anRows()">Show more (${r.length-AN.n})</button>`:""}</div>`}

// ---- Simpler navigation and cleaner look ----
const MAIN=["Portfolio","Stocks","All NSE","Reversals","News"],EXTRA=["Charts","Results","Screener","Signals","Sectors"];
TABS.splice(0,TABS.length,...MAIN,...EXTRA);tab="Portfolio";
nav=()=>{$("nav").innerHTML=[...MAIN,...(MORE||EXTRA.includes(tab)?EXTRA:[])].map(t=>`<button class="${t==tab?"on":""}" onclick="go('${t}')">${t}</button>`).join("")+`<button onclick="MORE=!MORE;nav()">${MORE?"Less":"More"}</button>`};
const render5=render;render=function(){if(tab=="All NSE")return void($("app").innerHTML=allNse());render5();if(tab=="Portfolio")$("app").insertAdjacentHTML("afterbegin",dash())};
document.head.insertAdjacentHTML("beforeend","<style>header,nav,main{max-width:1100px}.card{border-radius:8px;padding:16px;box-shadow:0 1px 2px #0001}body{font-variant-numeric:tabular-nums}nav{border-bottom:1px solid var(--bd)}nav button{border:0;background:none;border-radius:0;border-bottom:2px solid transparent}nav button.on{background:none;color:var(--ac);border-color:var(--ac);font-weight:600}h3{margin:8px 0}</style>");

// ---- Company file: full results, dividends, splits; upcoming results ----
const HS={};let CAL=null;
const nice=k=>k.replace(/([a-z])([A-Z])/g,"$1 $2");
const grid=(title,cols,rows)=>`<div class="card"><h3>${title}</h3><div class="tw"><table class="r"><tr><th>₹ crore</th>${cols.map(c=>`<th>${esc(c)}</th>`).join("")}</tr>${rows.map(([n,v])=>`<tr><td>${esc(n)}</td>${v.map(x=>`<td style="text-align:right">${typeof x=="number"?f(x,2):esc(x??"–")}</td>`).join("")}</tr>`).join("")}</table></div></div>`;
function statement(title,o){const d=Object.keys(o||{}).sort().reverse();if(!d.length)return`<div class="card"><h3>${title}</h3><p class="d">Not available from the data source.</p></div>`;const keys=[...new Set(d.flatMap(x=>Object.keys(o[x])))];return grid(title,d,keys.map(k=>[nice(k),d.map(x=>o[x][k]==null?null:/EPS|Shares/.test(k)?(/Shares/.test(k)?o[x][k]/1e7:o[x][k]):o[x][k]/1e7)]))}
function trendNotes(o){const d=Object.keys(o||{}).sort(),a=k=>d.map(x=>o[x][k]).filter(v=>v!=null),out=[];for(const[k,n]of[["TotalRevenue","Sales"],["NetIncome","Net profit"]]){const v=a(k);if(v.length<2)continue;let run=0;const up=v.at(-1)>v.at(-2);for(let i=v.length-1;i>0&&(v[i]>v[i-1])==up;i--)run++;out.push(`${n} has ${up?"risen":"fallen or stayed flat"} for ${run} quarter(s) in a row. The latest is ${v.at(-1)>=Math.max(...v)?"the highest":v.at(-1)<=Math.min(...v)?"the lowest":"between the highest and lowest"} of the ${v.length} quarters shown.`)}return out}
function company(){const h=picker(),s=need(CUR);if(!(CUR in HS)){const k=CUR;HS[k]=null;jget("/api/history/"+encodeURIComponent(k)).catch(()=>(setTimeout(()=>delete HS[k],30000),{err:1})).then(x=>{HS[k]=x;render()})}loadCal();
const x=HS[CUR],e=(CAL||[]).find(c=>c.s==CUR.replace(".BO",""));if(!x||x.err)return h+`<div class="card">${x?"No history for this symbol.":"Loading full history…"}</div>`;
const q=s?.fin?.q,last=q?.at(-1);let o=h;
if(e)o+=grid(`Next result: ${e.d}`,["Expected","Last quarter","Year ago"],[["Sales",[e.rev?e.rev/1e7:null,last?.rev,last?prior(q,last)?.rev:null]],["EPS (₹)",[e.eps,last?.eps,last?prior(q,last)?.eps:null]]]);
o+=statement("Quarterly results",x.quarterly);if(q?.length)o+=`<div class="card"><h3>Quarterly analysis</h3>${[...notes(q),...trendNotes(x.quarterly)].map(n=>`<p>• ${n}</p>`).join("")}${bars(q,"rev","var(--ac)","Sales, ₹ crore")}${bars(q,"ni","var(--wn)","Net profit, ₹ crore")}</div>`;
o+=statement("Yearly profit & loss, balance sheet, cash flow",x.annual);
const yr={};for(const[d,a]of x.dividends)yr[d.slice(0,4)]=(yr[d.slice(0,4)]||0)+a;const ys=Object.keys(yr).sort().reverse(),mx=Math.max(...Object.values(yr));
o+=`<div class="card"><h3>Dividends per share, by year</h3>${ys.map(y=>hbar(y,yr[y],mx,"₹"+f(yr[y],2),"--ac")).join("")||'<p class="d">None recorded.</p>'}</div>`;
if(x.dividends.length)o+=grid("Every dividend",["₹ per share"],x.dividends.map(([d,a])=>[d,[a]]));
o+=x.splits.length?grid("Splits and bonus issues",["Ratio (new : old)"],x.splits.map(([d,r])=>[d,[r]])):'<div class="card"><h3>Splits and bonus issues</h3><p class="d">None recorded.</p></div>';
const up=ls("dl_x:"+CUR);return o+`<div class="card"><h3>Add 10-year history</h3><p class="d">Log in to <a href="https://www.screener.in/company/${encodeURIComponent(CUR.replace(".BO",""))}/" target="_blank" rel="noopener">Screener.in</a>, use “Export to Excel”, then upload that file here.</p><input type="file" accept=".xlsx" onchange="longHist(this)"></div>`+(up||[]).map(t=>grid(t.title,t.cols,t.rows)).join("")}
async function longHist(i){const file=i.files[0];if(!file)return;await xl();const w=XLSX.read(await file.arrayBuffer(),{cellDates:true}),ws=w.Sheets["Data Sheet"];if(!ws)return alert("This is not a Screener.in export.");
const out=[];let t=null,sec="";for(const r of XLSX.utils.sheet_to_json(ws,{header:1})){const a=String(r[0]??"").trim();if(!a){t=null;continue}if(a=="Report Date"){t={title:sec,cols:r.slice(1).map(d=>d instanceof Date?new Date(+d+432e5).toISOString().slice(0,7):String(d??"")),rows:[]};out.push(t)}else if(t)t.rows.push([a,t.cols.map((_,j)=>r[j+1]??null)]);else sec=a}
ls("dl_x:"+CUR,out);render()}
function loadCal(){if(CAL===null){CAL=0;fetch("calendar.json").then(r=>r.ok?r.json():[]).catch(()=>[]).then(x=>{CAL=x;render()})}}
function upcoming(){loadCal();if(!CAL)return'<div class="card">Loading…</div>';const now=new Date(Date.now()+198e5).toISOString().slice(0,10),r=CAL.filter(x=>x.d>=now);
return`<div class="card tw"><h3>Upcoming results (${r.length})</h3><p class="d">Expected figures are analyst estimates and appear only where available. Tap a stock for current and past results.</p><table><tr><th>Stock</th><th>Company</th><th>Date</th><th>Expected sales ₹ cr</th><th>Expected EPS</th></tr>${r.map(x=>`<tr class="r" data-s="${esc(x.s)}" onclick="CUR=this.dataset.s;go('Company')"><td>${H.some(h=>h.s==x.s)?"★ ":""}${esc(x.s)}</td><td style="text-align:left">${esc(x.n)}</td><td>${x.d}</td><td>${x.rev?f(x.rev/1e7):"–"}</td><td>${x.eps==null?"–":f(x.eps,2)}</td></tr>`).join("")}</table>${r.length?"":'<p class="d">No dates yet. Run the GitHub Action.</p>'}</div>`}
MAIN.splice(3,0,"Company","Upcoming");EXTRA.splice(EXTRA.indexOf("Results"),1);TABS.splice(0,TABS.length,...MAIN,...EXTRA);
const render6=render;render=function(){const P={Company:company,Upcoming:upcoming}[tab];if(P)$("app").innerHTML=P();else render6()};
