/* ---- pro.js ---- */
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
function today(){let h=`<div class="card"><h3>What to do today</h3><div class="row"><label>Money per buy (₹)<input type="number" value="${BUD}" onchange="BUD=+this.value;ls('dl_bud',BUD);render()"></label><button class="btn" onclick="for(const k in C)delete C[k];for(const k in NW)delete NW[k];render()">Refresh</button></div><p class="d">Rules on trend, results, RSI, position size and headlines. Check before placing any order. Sell cards show estimated tax only when matching dated trade lots are available; this is not filing advice.</p></div>`;
const lots={};for(const x of H){const o=lots[x.s]||={s:x.s,q:0,a:0};o.a=(o.a*o.q+x.a*x.q)/(o.q+x.q);o.q+=x.q}const perf=x=>(get(x.s)?.price||x.a)/x.a;const got=Object.values(lots).sort((a,b)=>perf(b)-perf(a)).map(x=>[x,need(x.s)]),total=got.reduce((a,[x,s])=>a+x.q*(s?.price||x.a),0);
if(!H.length)h+=`<div class="card">Import your holdings in the Portfolio tab to get advice for each stock.</div>`;
for(const[x,s]of got){if(!s||s.err){h+=`<div class="card"><b>${esc(x.s)}</b> <span class="k">${s?"No data":"Loading…"}</span></div>`;continue}const a=advise(x,s,total);
h+=`<div class="card"><h3>${esc(x.s)} <span class="tag ${/SELL|REDUCE/.test(a.act)?"b":"s"}">${a.act}</span> ${pc(a.gain)}</h3><div>${a.q?`<b>${a.act=="TOP UP"?"Buy":"Sell"} ${a.q} @ ₹${f(a.at,1)}</b> (≈₹${f(a.q*a.at)}) · `:""}Price ₹${f(a.t.p,1)} · Stop ₹${f(a.t.stop,1)} · Resistance ₹${f(a.t.resi,1)}</div><p class="d">${a.why}${a.loading?" (news still loading)":a.mood<0?" Recent headlines lean negative.":""}</p>${a.q&&/SELL|REDUCE/.test(a.act)&&window.dlSellTaxPreview?`<p class="k">${window.dlSellTaxPreview(x.s,a.q,a.t.p)}</p>`:""}<button class="chip" onclick="CUR='${esc(x.s)}';go('Charts')">Chart</button></div>`}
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
const hbar=(n,p,max,txt,col)=>`<div style="display:flex;gap:8px;align-items:center;font-size:13px;margin:3px 0"><span style="width:150px">${esc(n)}</span><span style="flex:1"><span style="display:block;height:10px;border-radius:3px;width:${Math.min(100,Math.abs(p)/max*100)}%;background:var(${col})"></span></span><span style="width:70px;text-align:right">${txt}</span></div>`;
function dash(){if(!H.length)return"";const lots={};for(const x of H){const o=lots[x.s]||={s:x.s,q:0,a:0};o.a=(o.a*o.q+x.a*x.q)/(o.q+x.q);o.q+=x.q}
const L=Object.values(lots).map(h=>[h,need(h.s)]),ok=L.filter(([h,s])=>s&&!s.err),total=L.reduce((t,[h,s])=>t+h.q*(s?.price||h.a),0);
if(ok.length<L.length)return`<div class="card">Analysing your stocks: ${ok.length} of ${L.length} ready. ${L.filter(x=>x[1]?.err).map(x=>esc(x[0].s)).join(", ")}</div>`+(ok.length?plan(ok,total):"");
const val=([h,s])=>h.q*s.price;ok.sort((a,b)=>val(b)-val(a));const mw=Math.max(...ok.map(x=>val(x)/total*100),CAP),gain=([h,s])=>(s.price/h.a-1)*100,mg=Math.max(...ok.map(x=>Math.abs(gain(x))),1);
let h=`<div class="card"><h3>Share of portfolio by stock</h3><p class="d">Red means above your ${CAP}% limit. Quantities are current units held.</p>${ok.map(x=>{const w=val(x)/total*100;return hbar(`${x[0].s} · ${f(x[0].q)} units`,w,mw,f(w,1)+"%",w>CAP?"--dn":"--ac")}).join("")}</div><div class="card"><h3>Profit or loss by stock</h3>${[...ok].sort((a,b)=>gain(b)-gain(a)).map(x=>hbar(`${x[0].s} · ${f(x[0].q)} units`,gain(x),mg,pc(gain(x)),gain(x)>=0?"--up":"--dn")).join("")}</div>`;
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
const tbl=(a,w)=>a.length?`<div class="tw"><table><tr><th>Stock</th><th>${w} qty</th><th>Price</th><th>Amount</th><th>Why / tax estimate</th></tr>${a.map(x=>`<tr><td>${esc(x[0])}</td><td>${x[1]}</td><td>${f(x[2],2)}</td><td>₹${f(x[1]*x[2])}</td><td style="white-space:normal;text-align:left;min-width:180px">${x[3]}${w==="Sell"&&window.dlSellTaxPreview?`<br>${window.dlSellTaxPreview(x[0],x[1],x[2])}`:""}</td></tr>`).join("")}</table></div>`:'<p class="d">Nothing to do.</p>';
return`<div class="card"><h3>Your next steps</h3><div class="row"><label>Max % per stock<input type="number" value="${CAP}" onchange="CAP=Math.min(100,Math.max(2,+this.value||9));ls('dl_cap',CAP);render()"></label><label>Fresh money to invest (₹)<input type="number" value="${BUD}" onchange="BUD=Math.max(0,+this.value);ls('dl_bud',BUD);render()"></label></div>${ok.length<100/CAP?`<p class="wn">With a ${CAP}% limit you need at least ${Math.ceil(100/CAP)} stocks. You have ${ok.length}, so move gradually.</p>`:""}<h3>1. Sell or trim (frees ₹${f(cash)})</h3>${tbl(sells,"Sell")}<h3>2. Buy</h3>${tbl(buys,"Buy")}<p class="d">Cash left: ₹${f(money)}. Estimated tax is shown when matching dated trade lots are available. Confirm gains and tax with your broker before selling.</p></div>`}

// ---- Every NSE stock ----
function allNse(){if(!ALL){ALL=0;fetch("all.json").then(r=>r.ok?r.json():[]).catch(()=>[]).then(x=>{ALL=x;render()})}if(!ALL)return'<div class="card">Loading…</div>';if(!ALL.length)return'<div class="card">The full list is not built yet. In GitHub, run Actions → Update market data.</div>';
return`<div class="card"><h3>All NSE and BSE stocks (${ALL.length})</h3><p class="d">Best 6-month performers first. Updated once a day. Tap to analyse.</p><input placeholder="Search symbol or company" value="${esc(AN.q)}" oninput="AN.q=this.value;AN.n=50;$('anl').innerHTML=anRows()"></div><div id="anl">${anRows()}</div>`}
function anRows(){const q=AN.q.toLowerCase(),r=ALL.filter(x=>(x[0]+" "+x[1]).toLowerCase().includes(q)).sort((a,b)=>(b[4]??-1e9)-(a[4]??-1e9));return`<div class="card tw"><table><tr><th>Stock</th><th>Company</th><th>Price</th><th>Day</th><th>6M</th><th>Trend</th></tr>${r.slice(0,AN.n).map(x=>`<tr class="r" data-s="${esc(x[0])}" onclick="CUR=this.dataset.s;go('Charts')"><td>${esc(x[0])}</td><td style="text-align:left">${esc(x[1])}</td><td>${f(x[2],2)}</td><td>${pc(x[3])}</td><td>${pc(x[4])}</td><td>${x[5]==null?"–":x[5]?"▲":"▼"}</td></tr>`).join("")}</table>${r.length>AN.n?`<button class="chip" onclick="AN.n+=100;$('anl').innerHTML=anRows()">Show more (${r.length-AN.n})</button> <button class="chip" onclick="AN.n=${r.length};$('anl').innerHTML=anRows()">Show all ${r.length}</button>`:""}</div>`}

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

;
/* ---- engine.js ---- */
/* DalalLens analysis engine. Pure functions, no DOM, no network.
   Runs in the browser (window.Engine), the Cloudflare Worker and Node (scan script).
   Input: daily OHLCV {t (epoch s), o, h, l, c, v}. Weekly and monthly bars are built from it. */
(function (G) {
"use strict";
const E = {};
const mean = (a) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return a.length ? s / a.length : 0; };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const r2 = (x, d = 2) => (typeof x === "number" && isFinite(x) ? +x.toFixed(d) : null);
const maxA = (a, i, j) => { let m = -Infinity; for (let k = Math.max(0, Math.floor(i)); k <= Math.min(a.length - 1, j); k++) if (a[k] > m) m = a[k]; return m; };
const minA = (a, i, j) => { let m = Infinity; for (let k = Math.max(0, Math.floor(i)); k <= Math.min(a.length - 1, j); k++) if (a[k] < m) m = a[k]; return m; };
const argmax = (a, i, j) => { let m = -Infinity, r = i; for (let k = Math.max(0, i); k <= Math.min(a.length - 1, j); k++) if (a[k] > m) { m = a[k]; r = k; } return r; };
const argmin = (a, i, j) => { let m = Infinity, r = i; for (let k = Math.max(0, i); k <= Math.min(a.length - 1, j); k++) if (a[k] < m) { m = a[k]; r = k; } return r; };
const f0 = (x, d = 0) => (x == null || !isFinite(x) ? "–" : Number(x).toLocaleString("en-IN", { maximumFractionDigits: d }));

// ---------------------------------------------------------------- indicators
function sma(a, n) { const o = new Array(a.length).fill(null); let s = 0; for (let i = 0; i < a.length; i++) { s += a[i]; if (i >= n) s -= a[i - n]; if (i >= n - 1) o[i] = s / n; } return o; }
function ema(a, n) { const k = 2 / (n + 1), o = []; let e = a[0]; for (let i = 0; i < a.length; i++) { e = i ? e + k * (a[i] - e) : a[0]; o.push(e); } return o; }
function rsiS(c, n = 14) {
  const o = new Array(c.length).fill(null); if (c.length <= n) return o;
  let g = 0, l = 0;
  for (let i = 1; i <= n; i++) { const d = c[i] - c[i - 1]; if (d > 0) g += d; else l -= d; }
  g /= n; l /= n; o[n] = l ? 100 - 100 / (1 + g / l) : 100;
  for (let i = n + 1; i < c.length; i++) { const d = c[i] - c[i - 1]; g = (g * (n - 1) + (d > 0 ? d : 0)) / n; l = (l * (n - 1) + (d < 0 ? -d : 0)) / n; o[i] = l ? 100 - 100 / (1 + g / l) : 100; }
  return o;
}
function macdS(c) { const a = ema(c, 12), b = ema(c, 26), m = a.map((v, i) => v - b[i]), s = ema(m, 9); return { m, s, h: m.map((v, i) => v - s[i]) }; }
function atrS(h, l, c, n = 14) {
  const o = new Array(c.length).fill(null); if (c.length <= n) return o;
  const tr = (i) => (i ? Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1])) : h[i] - l[i]);
  let s = 0; for (let i = 1; i <= n; i++) s += tr(i);
  let a = s / n; o[n] = a;
  for (let i = n + 1; i < c.length; i++) { a = (a * (n - 1) + tr(i)) / n; o[i] = a; }
  return o;
}
function adxS(h, l, c, n = 14) {
  const N = c.length, adx = new Array(N).fill(null), pdi = adx.slice(), mdi = adx.slice();
  if (N < 2 * n + 1) return { adx, pdi, mdi };
  const dm = (i) => { const up = h[i] - h[i - 1], dn = l[i - 1] - l[i]; return [up > dn && up > 0 ? up : 0, dn > up && dn > 0 ? dn : 0]; };
  const tr = (i) => Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1]));
  let sT = 0, sP = 0, sM = 0; const dx = [];
  for (let i = 1; i <= n; i++) { const [p, m] = dm(i); sT += tr(i); sP += p; sM += m; }
  const push = (i) => { const P = sT ? 100 * sP / sT : 0, M = sT ? 100 * sM / sT : 0; pdi[i] = P; mdi[i] = M; dx[i] = P + M ? 100 * Math.abs(P - M) / (P + M) : 0; };
  push(n);
  for (let i = n + 1; i < N; i++) { const [p, m] = dm(i); sT = sT - sT / n + tr(i); sP = sP - sP / n + p; sM = sM - sM / n + m; push(i); }
  let a = 0; for (let i = n; i < 2 * n; i++) a += dx[i]; a /= n; adx[2 * n - 1] = a;
  for (let i = 2 * n; i < N; i++) { a = (a * (n - 1) + dx[i]) / n; adx[i] = a; }
  return { adx, pdi, mdi };
}
function bbS(c, n = 20, k = 2) {
  const mid = sma(c, n), up = [], lo = [], pb = [], bw = [];
  for (let i = 0; i < c.length; i++) {
    if (mid[i] == null) { up.push(null); lo.push(null); pb.push(null); bw.push(null); continue; }
    let s = 0; for (let j = i - n + 1; j <= i; j++) s += (c[j] - mid[i]) ** 2;
    const sd = Math.sqrt(s / n), u = mid[i] + k * sd, l = mid[i] - k * sd;
    up.push(u); lo.push(l); pb.push(u > l ? (c[i] - l) / (u - l) : 0.5); bw.push(mid[i] ? (u - l) / mid[i] : null);
  }
  return { mid, up, lo, pb, bw };
}
function obvS(c, v) { const o = [0]; for (let i = 1; i < c.length; i++) o.push(o[i - 1] + (c[i] > c[i - 1] ? v[i] : c[i] < c[i - 1] ? -v[i] : 0)); return o; }

// ---------------------------------------------------------------- bars
function clean(b) {
  const o = [], h = [], l = [], c = [], v = [], t = [];
  for (let i = 0; i < b.c.length; i++) {
    const C = b.c[i]; if (typeof C !== "number" || !isFinite(C) || C <= 0) continue;
    let O = b.o && b.o[i], H = b.h && b.h[i], L = b.l && b.l[i];
    if (!(O > 0)) O = C; if (!(H > 0)) H = C; if (!(L > 0)) L = C;
    H = Math.max(H, O, C); L = Math.min(L, O, C);
    o.push(O); h.push(H); l.push(L); c.push(C); v.push(b.v && b.v[i] > 0 ? b.v[i] : 0); t.push(b.t[i]);
  }
  return { t, o, h, l, c, v };
}
const shifted = (ts) => new Date((ts + 19800) * 1000);
function weekKey(ts) { const d = shifted(ts), dow = (d.getUTCDay() + 6) % 7; return Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - dow) / 864e5); }
function monthKey(ts) { const d = shifted(ts); return d.getUTCFullYear() * 12 + d.getUTCMonth(); }
function resample(b, mode) {
  const key = mode === "W" ? weekKey : monthKey, out = { t: [], o: [], h: [], l: [], c: [], v: [], k: [] };
  for (let i = 0; i < b.c.length; i++) {
    const k = key(b.t[i]), j = out.k.length - 1;
    if (j < 0 || out.k[j] !== k) { out.k.push(k); out.t.push(b.t[i]); out.o.push(b.o[i]); out.h.push(b.h[i]); out.l.push(b.l[i]); out.c.push(b.c[i]); out.v.push(b.v[i]); }
    else { out.h[j] = Math.max(out.h[j], b.h[i]); out.l[j] = Math.min(out.l[j], b.l[i]); out.c[j] = b.c[i]; out.v[j] += b.v[i]; }
  }
  return out;
}
function isPartial(mode, tLast, now) {
  if (mode === "D") return false;
  if (mode === "M") return monthKey(now) === monthKey(tLast);
  if (weekKey(now) !== weekKey(tLast)) return false;
  const d = shifted(now), dow = d.getUTCDay();
  if (dow === 0 || dow === 6) return false;
  if (dow === 5 && d.getUTCHours() >= 16) return false;
  return true;
}
function swings(h, l, k) {
  const hi = [], lo = [];
  for (let i = k; i < h.length - k; i++) {
    let H = true, L = true;
    for (let j = 1; j <= k; j++) { if (h[i] <= h[i - j] || h[i] < h[i + j]) H = false; if (l[i] >= l[i - j] || l[i] > l[i + j]) L = false; }
    if (H) hi.push({ i, p: h[i] }); if (L) lo.push({ i, p: l[i] });
  }
  return { hi, lo };
}
function levelsOf(sw, price, atr, n) {
  const tol = Math.max(atr * 0.9, price * 0.008), pts = [...sw.hi, ...sw.lo].map((x) => ({ p: x.p, i: x.i })).sort((a, b) => a.p - b.p), cl = [];
  for (const q of pts) { const c = cl[cl.length - 1]; if (c && q.p - c.max <= tol) { c.ps.push(q.p); c.max = q.p; c.last = Math.max(c.last, q.i); } else cl.push({ ps: [q.p], max: q.p, last: q.i }); }
  const L = cl.map((c) => ({ p: mean(c.ps), n: c.ps.length, age: n - 1 - c.last }));
  return { res: L.filter((x) => x.p > price * 1.003).sort((a, b) => a.p - b.p).slice(0, 3), sup: L.filter((x) => x.p < price * 0.997).sort((a, b) => b.p - a.p).slice(0, 3) };
}

// ---------------------------------------------------------------- candlestick patterns
function candlePats(b, atr, end) {
  const { o, h, l, c } = b, out = [];
  const body = (i) => Math.abs(c[i] - o[i]), rng = (i) => h[i] - l[i], uw = (i) => h[i] - Math.max(o[i], c[i]), lw = (i) => Math.min(o[i], c[i]) - l[i], gr = (i) => c[i] > o[i], rd = (i) => c[i] < o[i];
  for (let ago = 0; ago <= 2; ago++) {
    const i = end - ago; if (i < 12) continue;
    const A = atr[i] || mean(c.slice(i - 10, i)) * 0.02, R = rng(i) || 1e-9, B = body(i);
    const dn = c[i - 6] - c[i - 1] >= 1.2 * A, upc = c[i - 1] - c[i - 6] >= 1.2 * A;
    const atLow = l[i] <= minA(l, i - 10, i - 1) * 1.003, atHigh = h[i] >= maxA(h, i - 10, i - 1) * 0.997;
    const P = (name, dir, str, note) => { if (!out.some((x) => x.name === name)) out.push({ name, dir, str, ago, i, ext: dir > 0 ? atLow : dir < 0 ? atHigh : false, note }); };
    if (R >= 0.5 * A) {
      if (B <= 0.35 * R && lw(i) >= 2 * B && lw(i) >= 0.55 * R && uw(i) <= 0.2 * R) { if (dn) P("Hammer", 1, 2, "Sellers pushed price down but buyers took it back up: a rejection of lower prices."); else if (upc) P("Hanging man", -1, 1, "Long lower shadow after a rise: first sign buyers may be tiring."); }
      if (B <= 0.35 * R && uw(i) >= 2 * B && uw(i) >= 0.55 * R && lw(i) <= 0.2 * R) { if (upc) P("Shooting star", -1, 2, "Buyers pushed price up but sellers took it back down: a rejection of higher prices."); else if (dn) P("Inverted hammer", 1, 1, "Buyers tested higher prices after a fall; needs a green close next to confirm."); }
      if (B <= 0.1 * R) {
        if (lw(i) >= 0.6 * R && uw(i) <= 0.1 * R && dn) P("Dragonfly doji", 1, 1, "Opened and closed at the top after a deep dip: selling exhausted.");
        else if (uw(i) >= 0.6 * R && lw(i) <= 0.1 * R && upc) P("Gravestone doji", -1, 1, "Opened and closed at the bottom after a spike: buying exhausted.");
        else if (ago === 0) P("Doji", 0, 1, "Indecision: buyers and sellers are balanced.");
      }
      if (B >= 1.8 * A && uw(i) <= 0.1 * R && lw(i) <= 0.1 * R) P(gr(i) ? "Bullish marubozu" : "Bearish marubozu", gr(i) ? 1 : -1, 1, gr(i) ? "A full-body green candle: buyers controlled the whole period." : "A full-body red candle: sellers controlled the whole period.");
    }
    const pB = body(i - 1);
    if (rd(i - 1) && gr(i) && c[i] >= o[i - 1] && o[i] <= c[i - 1] && B > pB * 1.02 && dn && pB > 0.3 * A) P("Bullish engulfing", 1, 2, "A green candle fully covers the previous red one: buyers have taken control.");
    if (gr(i - 1) && rd(i) && c[i] <= o[i - 1] && o[i] >= c[i - 1] && B > pB * 1.02 && upc && pB > 0.3 * A) P("Bearish engulfing", -1, 2, "A red candle fully covers the previous green one: sellers have taken control.");
    if (rd(i - 1) && pB >= 0.8 * A && gr(i) && o[i] <= c[i - 1] && c[i] > (o[i - 1] + c[i - 1]) / 2 && c[i] < o[i - 1] && dn) P("Piercing line", 1, 2, "Green candle closes above the middle of the prior red one.");
    if (gr(i - 1) && pB >= 0.8 * A && rd(i) && o[i] >= c[i - 1] && c[i] < (o[i - 1] + c[i - 1]) / 2 && c[i] > o[i - 1] && upc) P("Dark cloud cover", -1, 2, "Red candle closes below the middle of the prior green one.");
    if (pB >= A && B <= 0.5 * pB && Math.max(o[i], c[i]) <= Math.max(o[i - 1], c[i - 1]) && Math.min(o[i], c[i]) >= Math.min(o[i - 1], c[i - 1])) {
      if (rd(i - 1) && dn) P("Bullish harami", 1, 1, "Small candle inside a big red one: the fall is losing steam.");
      if (gr(i - 1) && upc) P("Bearish harami", -1, 1, "Small candle inside a big green one: the rise is losing steam.");
    }
    if (rd(i - 1) && gr(i) && Math.abs(l[i] - l[i - 1]) <= 0.1 * A && dn) P("Tweezer bottom", 1, 1, "Two candles with matching lows: support held twice.");
    if (gr(i - 1) && rd(i) && Math.abs(h[i] - h[i - 1]) <= 0.1 * A && upc) P("Tweezer top", -1, 1, "Two candles with matching highs: resistance held twice.");
    if (i >= 8) {
      const q = i - 2, s = i - 1, bq = body(q), dnq = c[i - 7] - c[i - 2] >= 1.2 * A, upq = c[i - 2] - c[i - 7] >= 1.2 * A;
      if (rd(q) && bq >= 0.8 * A && body(s) <= 0.4 * bq && Math.max(o[s], c[s]) <= c[q] * 1.002 && gr(i) && c[i] > (o[q] + c[q]) / 2 && dnq) P("Morning star", 1, 3, "Big red candle, a small pause, then a big green one: a classic bottom.");
      if (gr(q) && bq >= 0.8 * A && body(s) <= 0.4 * bq && Math.min(o[s], c[s]) >= c[q] * 0.998 && rd(i) && c[i] < (o[q] + c[q]) / 2 && upq) P("Evening star", -1, 3, "Big green candle, a small pause, then a big red one: a classic top.");
      if (gr(q) && gr(s) && gr(i) && c[s] > c[q] && c[i] > c[s] && o[s] > o[q] && o[s] < c[q] && o[i] > o[s] && o[i] < c[s] && bq >= 0.6 * A && body(s) >= 0.6 * A && B >= 0.6 * A && uw(i) <= 0.3 * B) P("Three white soldiers", 1, 3, "Three strong green candles in a row, each closing higher.");
      if (rd(q) && rd(s) && rd(i) && c[s] < c[q] && c[i] < c[s] && o[s] < o[q] && o[s] > c[q] && o[i] < o[s] && o[i] > c[s] && bq >= 0.6 * A && body(s) >= 0.6 * A && B >= 0.6 * A && lw(i) <= 0.3 * B) P("Three black crows", -1, 3, "Three strong red candles in a row, each closing lower.");
    }
  }
  return out;
}

// ---------------------------------------------------------------- chart patterns
const PAR = {
  D: { look: 160, minSep: 8, tol: 0.035, minMove: 0.06, recent: 15, flat: 0.02, triMin: 15, base: 30, baseTight: 0.14, pole: 0.15, flagMax: 15, flagMin: 4, k: 3 },
  W: { look: 110, minSep: 5, tol: 0.05, minMove: 0.10, recent: 8, flat: 0.03, triMin: 10, base: 20, baseTight: 0.20, pole: 0.25, flagMax: 10, flagMin: 3, k: 3 },
  M: { look: 60, minSep: 4, tol: 0.07, minMove: 0.15, recent: 4, flat: 0.05, triMin: 6, base: 12, baseTight: 0.28, pole: 0.40, flagMax: 6, flagMin: 2, k: 2 },
};
function chartPats(b, sw, atr, mode) {
  const { h, l, c, v } = b, n = c.length, P = PAR[mode], price = c[n - 1], A = atr[n - 1] || price * 0.02, out = [];
  const lo = sw.lo.filter((x) => x.i >= n - P.look), hi = sw.hi.filter((x) => x.i >= n - P.look);
  const vAvg = mean(v.slice(-50)) || 1;
  for (const dir of [1, -1]) {
    const X = dir > 0 ? lo : hi;
    // double bottom / top
    if (X.length >= 2) {
      const a = X[X.length - 2], z = X[X.length - 1], sep = z.i - a.i;
      if (sep >= P.minSep && Math.abs(z.p / a.p - 1) <= P.tol) {
        const neck = dir > 0 ? maxA(h, a.i, z.i) : minA(l, a.i, z.i), base = (a.p + z.p) / 2, depth = Math.abs(neck / base - 1);
        const pre = dir > 0 ? maxA(h, a.i - P.look / 3, a.i) / a.p - 1 : 1 - minA(l, a.i - P.look / 3, a.i) / a.p;
        if (depth >= P.minMove && pre >= P.minMove * 0.8) {
          let j = -1; for (let k = z.i + 1; k < n; k++) if (dir > 0 ? c[k] > neck * 1.002 : c[k] < neck * 0.998) { j = k; break; }
          const broke = dir > 0 ? price < Math.min(a.p, z.p) * 0.99 : price > Math.max(a.p, z.p) * 1.01;
          if (!broke && (j < 0 || n - 1 - j <= P.recent * 2)) out.push({ name: dir > 0 ? "Double bottom" : "Double top", dir, status: j >= 0 ? "confirmed" : "forming", ago: j >= 0 ? n - 1 - j : null, level: neck, target: neck + dir * Math.abs(neck - base), stop: dir > 0 ? Math.min(a.p, z.p) * 0.985 : Math.max(a.p, z.p) * 1.015, progress: clamp(Math.abs((price - base) / (neck - base)), 0, 2), note: dir > 0 ? "Price fell to the same low twice and bounced: sellers failed to push lower. Confirmed on a close above the neckline." : "Price rose to the same high twice and fell back: buyers failed to push higher. Confirmed on a close below the neckline." });
        }
      }
    }
    // head and shoulders / inverse
    if (X.length >= 3) {
      const p1 = X[X.length - 3], p2 = X[X.length - 2], p3 = X[X.length - 1];
      const head = dir > 0 ? p2.p < p1.p && p2.p < p3.p : p2.p > p1.p && p2.p > p3.p;
      if (head && Math.abs(p3.p / p1.p - 1) <= P.tol * 1.6 && Math.abs((p1.p + p3.p) / 2 / p2.p - 1) >= P.minMove * 0.5 && p2.i - p1.i >= P.minSep && p3.i - p2.i >= P.minSep) {
        const n1 = dir > 0 ? argmax(h, p1.i, p2.i) : argmin(l, p1.i, p2.i), n2 = dir > 0 ? argmax(h, p2.i, p3.i) : argmin(l, p2.i, p3.i);
        const y1 = dir > 0 ? h[n1] : l[n1], y2 = dir > 0 ? h[n2] : l[n2];
        if (Math.abs(y2 / y1 - 1) <= 0.08 && n2 > n1) {
          const slope = (y2 - y1) / (n2 - n1), neckAt = (k) => y2 + slope * (k - n2);
          let j = -1; for (let k = p3.i + 1; k < n; k++) if (dir > 0 ? c[k] > neckAt(k) * 1.002 : c[k] < neckAt(k) * 0.998) { j = k; break; }
          const failed = dir > 0 ? price < p3.p * 0.99 : price > p3.p * 1.01, avgNeck = (y1 + y2) / 2;
          if (!failed && (j < 0 || n - 1 - j <= P.recent * 2)) out.push({ name: dir > 0 ? "Inverse head & shoulders" : "Head & shoulders", dir, status: j >= 0 ? "confirmed" : "forming", ago: j >= 0 ? n - 1 - j : null, level: neckAt(n - 1), target: avgNeck + dir * Math.abs(avgNeck - p2.p), stop: dir > 0 ? p3.p * 0.985 : p3.p * 1.015, progress: null, note: dir > 0 ? "Three lows with the middle one deepest: a major bottoming pattern. Confirmed on a close above the neckline." : "Three highs with the middle one highest: a major topping pattern. Confirmed on a close below the neckline." });
        }
      }
    }
  }
  // triangles and wedges
  {
    const H = hi.slice(-4), L = lo.slice(-4);
    if (H.length >= 2 && L.length >= 2) {
      const h0 = H[0], h1 = H[H.length - 1], l0 = L[0], l1 = L[L.length - 1];
      if (h1.i - h0.i >= P.triMin && l1.i - l0.i >= P.triMin && Math.max(h1.i, l1.i) >= n - 1 - P.triMin) {
        const hs = (h1.p - h0.p) / (h1.i - h0.i), ls = (l1.p - l0.p) / (l1.i - l0.i);
        const Hnow = h1.p + hs * (n - 1 - h1.i), Lnow = l1.p + ls * (n - 1 - l1.i), w0 = h0.p - (l0.p + ls * (h0.i - l0.i)), wN = Hnow - Lnow;
        const dh = h1.p / h0.p - 1, dl = l1.p / l0.p - 1, F = P.flat;
        if (w0 > 0 && wN > 0 && wN < 0.75 * w0) {
          let name = null, dir = 0;
          if (Math.abs(dh) <= F && dl >= 2 * F) { name = "Ascending triangle"; dir = 1; }
          else if (Math.abs(dl) <= F && dh <= -2 * F) { name = "Descending triangle"; dir = -1; }
          else if (dh < -F && dl > F) { name = "Symmetrical triangle"; dir = 0; }
          else if (dh < -F && dl < -F && Math.abs(dh) > Math.abs(dl) * 1.2) { name = "Falling wedge"; dir = 1; }
          else if (dh > F && dl > F && Math.abs(dl) > Math.abs(dh) * 1.2) { name = "Rising wedge"; dir = -1; }
          if (name) {
            const brk = price > Hnow * 1.002 ? 1 : price < Lnow * 0.998 ? -1 : 0, hgt = w0;
            out.push({ name, dir: brk ? brk : dir, bias: dir, status: brk ? "confirmed" : "forming", ago: null, level: brk ? (brk > 0 ? Hnow : Lnow) : (dir < 0 ? Lnow : Hnow), level2: dir === 0 ? Lnow : null, target: brk ? (brk > 0 ? Hnow + hgt : Lnow - hgt) : null, stop: brk > 0 ? Lnow : brk < 0 ? Hnow : null, progress: null, note: "Price is squeezing between two converging trendlines; the break of either line decides direction." });
          }
        }
      }
    }
  }
  // flat base / range breakout
  {
    const w = P.base, i1 = n - 4;
    if (i1 - w > 5) {
      const hiW = maxA(h, i1 - w + 1, i1), loW = minA(l, i1 - w + 1, i1), tight = (hiW - loW) / hiW <= P.baseTight, surge = mean(v.slice(-3)) / vAvg;
      if (tight) {
        const up = c.slice(-3).some((x) => x > hiW * 1.003) && price > hiW, dn = c.slice(-3).some((x) => x < loW * 0.997) && price < loW;
        if (up) out.push({ name: "Base breakout", dir: 1, status: "confirmed", ago: 0, level: hiW, target: hiW + (hiW - loW), stop: loW * 0.99, surge, progress: null, note: `Price escaped a ${w}-bar sideways range${surge >= 1.3 ? " on strong volume" : " (volume not strong)"}.` });
        else if (dn) out.push({ name: "Base breakdown", dir: -1, status: "confirmed", ago: 0, level: loW, target: loW - (hiW - loW), stop: hiW * 1.01, surge, progress: null, note: `Price fell out of a ${w}-bar sideways range.` });
        else if (price >= loW + 0.6 * (hiW - loW) && price <= hiW) out.push({ name: "Tight base (coiling)", dir: 0, status: "forming", ago: null, level: hiW, level2: loW, target: hiW + (hiW - loW), stop: loW * 0.99, progress: null, note: "Price is coiling just under the top of a quiet range; a close above it would be a breakout." });
      }
    }
  }
  // flags
  for (const dir of [1, -1]) {
    for (let f = P.flagMin; f <= P.flagMax; f++) {
      const s = n - f; if (s - 20 < 0) break;
      const fH = maxA(h, s, n - 1), fL = minA(l, s, n - 1);
      if (dir > 0) {
        const pL = minA(l, s - P.flagMax - 5, s), top = maxA(h, s - 3, s + 1), gain = top / pL - 1;
        if (gain >= P.pole && (top - fL) / (top - pL) <= 0.5 && (fH - fL) / fH <= gain * 0.6 && price >= fL) {
          const brk = c.slice(-2).some((x) => x > fH * 0.999) && price >= fH * 0.998;
          out.push({ name: "Bull flag", dir: 1, status: brk ? "confirmed" : "forming", ago: brk ? 0 : null, level: fH, target: fH + (top - pL), stop: fL * 0.99, progress: null, note: `A ${(gain * 100).toFixed(0)}% rally, then a shallow pause: strong stocks often resume after this.` }); break;
        }
      } else {
        const pH = maxA(h, s - P.flagMax - 5, s), bot = minA(l, s - 3, s + 1), drop = 1 - bot / pH;
        if (drop >= P.pole && (fH - bot) / (pH - bot) <= 0.5 && (fH - fL) / fH <= drop * 0.6 && price <= fH) {
          const brk = c.slice(-2).some((x) => x < fL * 1.001) && price <= fL * 1.002;
          out.push({ name: "Bear flag", dir: -1, status: brk ? "confirmed" : "forming", ago: brk ? 0 : null, level: fL, target: fL - (pH - bot), stop: fH * 1.01, progress: null, note: `A ${(drop * 100).toFixed(0)}% fall, then a weak bounce: weak stocks often resume falling after this.` }); break;
        }
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------- divergence
function divergences(b, sw, rsi, macd, mode) {
  const n = b.c.length, P = PAR[mode], recent = { D: 30, W: 20, M: 10 }[mode], out = [];
  for (const dir of [1, -1]) {
    const X = dir > 0 ? sw.lo : sw.hi; if (X.length < 2) continue;
    const a = X[X.length - 2], z = X[X.length - 1];
    if (z.i - a.i < 5 || z.i < n - 1 - recent) continue;
    const priceDiv = dir > 0 ? z.p < a.p * 0.998 : z.p > a.p * 1.002;
    if (!priceDiv) continue;
    const stillValid = dir > 0 ? b.c[n - 1] > z.p * 0.97 : b.c[n - 1] < z.p * 1.03;
    if (!stillValid) continue;
    const ra = rsi[a.i], rz = rsi[z.i];
    if (ra != null && rz != null && (dir > 0 ? rz > ra + 2 && ra < 48 : rz < ra - 2 && ra > 52)) out.push({ name: dir > 0 ? "Bullish RSI divergence" : "Bearish RSI divergence", dir, kind: "rsi", a: { i: a.i, p: a.p, v: ra }, z: { i: z.i, p: z.p, v: rz }, ago: n - 1 - z.i, note: dir > 0 ? `Price made a lower low (${f0(a.p, 1)} to ${f0(z.p, 1)}) but RSI made a higher low (${f0(ra)} to ${f0(rz)}): selling pressure is fading.` : `Price made a higher high (${f0(a.p, 1)} to ${f0(z.p, 1)}) but RSI made a lower high (${f0(ra)} to ${f0(rz)}): buying pressure is fading.` });
    if (dir > 0 ? macd.m[z.i] > macd.m[a.i] : macd.m[z.i] < macd.m[a.i]) out.push({ name: dir > 0 ? "Bullish MACD divergence" : "Bearish MACD divergence", dir, kind: "macd", a: { i: a.i, p: a.p }, z: { i: z.i, p: z.p }, ago: n - 1 - z.i, note: dir > 0 ? "MACD made a higher low while price made a lower low: downside momentum is weakening." : "MACD made a lower high while price made a higher high: upside momentum is weakening." });
  }
  return out;
}

// ---------------------------------------------------------------- one timeframe
const MAS = { D: [20, 50, 200], W: [10, 30, 40], M: [6, 12, 24] };
const MIN_BARS = { D: 60, W: 30, M: 14 };
const WIN = { D: 250, W: 52, M: 60 };
function trendOf(c, ma) {
  const i = c.length - 1, p = c[i], f = ma[0][i], m = ma[1][i], s0 = ma[2][i];
  if (f == null || m == null) return { dir: 0, label: "Not enough history" };
  const S = s0 == null ? m : s0;
  if (p > f && f > m && m > S) return { dir: 2, label: "Strong uptrend" };
  if (p > m && m > S) return { dir: 1, label: "Uptrend" };
  if (p > S && m > S) return { dir: 1, label: "Pullback in uptrend" };
  if (p < f && f < m && m < S) return { dir: -2, label: "Strong downtrend" };
  if (p < m && m < S) return { dir: -1, label: "Downtrend" };
  if (p < S && m > S) return { dir: -1, label: "Broke below long-term average" };
  if (p > m && m < S) return { dir: 0, label: "Recovery attempt" };
  return { dir: 0, label: "Sideways" };
}
function tfAn(raw, mode, now) {
  const n = raw.c.length; if (n < MIN_BARS[mode]) return { mode, insufficient: true, n };
  const b = raw, { o, h, l, c, v } = b, P = PAR[mode], partial = isPartial(mode, b.t[n - 1], now), endC = partial ? n - 2 : n - 1;
  const atr = atrS(h, l, c), rsi = rsiS(c), mac = macdS(c), adx = adxS(h, l, c), bb = bbS(c), obv = obvS(c, v);
  const periods = MAS[mode], ma = periods.map((p) => sma(c, p)), price = c[n - 1], A = atr[n - 1] || price * 0.02;
  const trend = trendOf(c, ma), sw = swings(h, l, P.k), lev = levelsOf(sw, price, A, n);
  const win = Math.min(n, WIN[mode]), hi = maxA(h, n - win, n - 1), lo = minA(l, n - win, n - 1);
  const candles = candlePats(b, atr, endC), chart = chartPats(b, sw, atr, mode), div = divergences(b, sw, rsi, mac, mode);
  const vw = { D: 10, W: 8, M: 6 }[mode]; let up = 0, dn = 0; for (let i = n - vw; i < n; i++) { if (i < 1) continue; if (c[i] >= c[i - 1]) up += v[i]; else dn += v[i]; }
  const obvNow = obv[n - 1], obvOld = obv[Math.max(0, n - 1 - 20)], vol = { ud: dn ? up / dn : up ? 3 : 1, obv: obvNow > obvOld * 1.0 + Math.abs(obvOld) * 0.02 ? "rising" : obvNow < obvOld - Math.abs(obvOld) * 0.02 ? "falling" : "flat", surge: mean(v.slice(-3)) / (mean(v.slice(-50)) || 1), has: v.some((x) => x > 0) };
  const dd = (k) => { const L = { D: 120, W: 52, M: 36 }[mode], pk = maxA(c, n - L, n - 1), tr = minA(c, n - L, n - 1); return k > 0 ? 1 - price / pk : price / tr - 1; };
  const t = { mode, n, partial, endC, price, atr: A, atrPct: A / price * 100, ma: periods.map((p, k) => ({ n: p, v: ma[k][n - 1] })), trend, rsi: rsi[n - 1], rsiArr: rsi, macd: { h: mac.h[n - 1], hPrev: mac.h[n - 2], m: mac.m[n - 1], s: mac.s[n - 1] }, adx: adx.adx[n - 1], pdi: adx.pdi[n - 1], mdi: adx.mdi[n - 1], bb: { pb: bb.pb[n - 1], bw: bb.bw[n - 1], squeeze: bb.bw[n - 1] != null && bb.bw[n - 1] <= Math.min(...bb.bw.slice(-120).filter((x) => x != null)) * 1.15 }, hi, lo, fromHi: (price / hi - 1) * 100, fromLo: (price / lo - 1) * 100, drawdown: dd(1) * 100, runup: dd(-1) * 100, sw, lev, candles, chart, div, vol };
  t.ser = { adx, mac, bb, atr, ma, rsi }; t.b = b;
  t.bull = revScore(t, 1); t.bear = revScore(t, -1);
  return t;
}

// ---------------------------------------------------------------- reversal scoring (per timeframe, dir=+1 bullish turn, -1 bearish turn)
function revScore(t, dir) {
  const { b, mode, n, price, atr: A } = t, { c, h, l } = b, P = PAR[mode], ev = [], ser = t.ser, rsi = ser.rsi, mac = ser.mac;
  const thr = dir > 0 ? { D: 0.10, W: 0.15, M: 0.20 }[mode] : { D: 0.15, W: 0.25, M: 0.40 }[mode];
  const moved = dir > 0 ? t.drawdown / 100 : t.runup / 100;
  const applicable = moved >= thr || (dir > 0 ? t.trend.dir <= -1 && moved >= thr * 0.5 : t.trend.dir >= 1 && moved >= thr * 0.5);
  const res = { dir, applicable, moved: moved * 100, score: 0, ev };
  if (!applicable) { res.note = dir > 0 ? "No meaningful prior fall on this timeframe, so a bullish turn does not apply." : "No big prior rise on this timeframe, so a bearish turn does not apply."; return res; }
  let s = 0; const add = (pts, key, text) => { s += pts; ev.push({ pts, key, text }); };
  const dvs = t.div.filter((x) => x.dir === dir);
  const rd = dvs.find((x) => x.kind === "rsi"), md = dvs.find((x) => x.kind === "macd");
  if (rd) add(20, "div", rd.note); if (md) add(rd ? 6 : 12, "div", md.note);
  let cp = 0; for (const x of t.candles.filter((x) => x.dir === dir)) { const pts = (x.str * 6 + (x.ext ? 4 : 0)) * (x.ago === 0 ? 1 : x.ago === 1 ? 0.8 : 0.6); if (pts > cp) { cp = pts; var best = x; } }
  if (cp) add(Math.min(22, Math.round(cp)), "candle", `${best.name}${best.ago ? ` (${best.ago} bar${best.ago > 1 ? "s" : ""} ago)` : " (latest bar)"}${best.ext ? ` at a ${dir > 0 ? "recent low" : "recent high"}` : ""}. ${best.note}`);
  for (const p of t.chart) {
    if (p.dir === dir && p.status === "confirmed" && (p.ago == null || p.ago <= P.recent)) add(22, "pattern", `${p.name} confirmed${p.ago != null ? ` ${p.ago} bar${p.ago === 1 ? "" : "s"} ago` : ""}. Level ${f0(p.level, 1)}${p.target ? `, measured target ${f0(p.target, 1)}` : ""}. ${p.note}`);
    else if (p.dir === dir && p.status === "forming" && (p.name !== "Double bottom" && p.name !== "Double top" || p.progress >= 0.25)) add(12, "pattern", `${p.name} forming. Trigger ${f0(p.level, 1)}${p.target ? `, target ${f0(p.target, 1)}` : ""}. ${p.note}`);
    else if (p.dir === 0 && p.status === "forming" && p.name === "Tight base (coiling)" && dir > 0) add(5, "pattern", `${p.name}: ${p.note}`);
  }
  const mh = mac.h, k0 = n - 1, crossIdx = (() => { for (let i = k0; i > k0 - 5; i--) if (dir > 0 ? mac.m[i] > mac.s[i] && mac.m[i - 1] <= mac.s[i - 1] : mac.m[i] < mac.s[i] && mac.m[i - 1] >= mac.s[i - 1]) return i; return -1; })();
  if (crossIdx >= 0) add(10, "mom", `MACD crossed ${dir > 0 ? "above" : "below"} its signal line ${k0 - crossIdx === 0 ? "on the latest bar" : (k0 - crossIdx) + " bar(s) ago"}: momentum has flipped.`);
  else if (dir * (mh[k0] - mh[k0 - 1]) > 0 && dir * (mh[k0 - 1] - mh[k0 - 2]) > 0 && dir * (mh[k0 - 2] - mh[k0 - 3]) > 0 && dir * mh[k0] < Math.abs(mh[k0 - 5]) * 0.9) add(8, "mom", `MACD histogram has improved for 3 bars in a row: ${dir > 0 ? "selling" : "buying"} momentum is easing.`);
  const rmin = Math.min(...rsi.slice(-12).filter((x) => x != null)), rmax = Math.max(...rsi.slice(-12).filter((x) => x != null)), rn = rsi[k0];
  if (dir > 0 && rmin <= 35 && rn >= rmin + 8 && rn >= 38) add(10, "rsi", `RSI is recovering from oversold (low ${f0(rmin)}, now ${f0(rn)}).`);
  else if (dir < 0 && rmax >= 65 && rn <= rmax - 8 && rn <= 62) add(10, "rsi", `RSI is rolling over from overbought (high ${f0(rmax)}, now ${f0(rn)}).`);
  else if (dir > 0 && rn >= 38 && rn <= 60 && rn > rsi[k0 - 4]) add(4, "rsi", `RSI is rising through the middle zone (${f0(rn)}).`);
  else if (dir < 0 && rn >= 40 && rn <= 62 && rn < rsi[k0 - 4]) add(4, "rsi", `RSI is falling through the middle zone (${f0(rn)}).`);
  const [fN, mN] = [t.ma[0], t.ma[1]], recentC = c.slice(-11, -1);
  if (dir > 0) {
    if (mN.v && price > mN.v && recentC.some((x) => x < mN.v)) add(14, "ma", `Price has climbed back above its ${mN.n}-${mode === "D" ? "day" : mode === "W" ? "week" : "month"} average (${f0(mN.v, 1)}).`);
    else if (fN.v && price > fN.v && c.slice(-7, -1).some((x) => x < fN.v)) add(10, "ma", `Price has reclaimed its ${fN.n}-${mode === "D" ? "day" : mode === "W" ? "week" : "month"} average (${f0(fN.v, 1)}).`);
  } else {
    if (mN.v && price < mN.v && recentC.some((x) => x > mN.v)) add(14, "ma", `Price has slipped below its ${mN.n}-${mode === "D" ? "day" : mode === "W" ? "week" : "month"} average (${f0(mN.v, 1)}).`);
    else if (fN.v && price < fN.v && c.slice(-7, -1).some((x) => x > fN.v)) add(10, "ma", `Price has lost its ${fN.n}-${mode === "D" ? "day" : mode === "W" ? "week" : "month"} average (${f0(fN.v, 1)}).`);
  }
  const X = dir > 0 ? t.sw.lo : t.sw.hi;
  if (X.length >= 2) { const a = X[X.length - 2], z = X[X.length - 1]; if (z.i >= n - 1 - P.look / 2 && (dir > 0 ? z.p > a.p * 1.003 : z.p < a.p * 0.997)) add(10, "struct", dir > 0 ? `Higher low formed (${f0(a.p, 1)} then ${f0(z.p, 1)}): sellers are losing ground.` : `Lower high formed (${f0(a.p, 1)} then ${f0(z.p, 1)}): buyers are losing ground.`); }
  if (t.vol.has) { if (dir > 0 ? t.vol.ud >= 1.3 : t.vol.ud <= 0.77) add(8, "vol", dir > 0 ? `Volume is heavier on up bars than down bars (ratio ${t.vol.ud.toFixed(1)}): accumulation.` : `Volume is heavier on down bars than up bars (ratio ${t.vol.ud.toFixed(1)}): distribution.`); else if (dir > 0 ? t.vol.obv === "rising" && c[k0] <= c[k0 - 10] * 1.02 : t.vol.obv === "falling" && c[k0] >= c[k0 - 10] * 0.98) add(6, "vol", dir > 0 ? "On-balance volume is rising while price is flat or lower: quiet buying." : "On-balance volume is falling while price is flat or higher: quiet selling."); }
  const lv = dir > 0 ? t.lev.sup[0] : t.lev.res[0];
  if (lv && Math.abs(price - lv.p) <= 1.3 * A) add(6, "level", `Price is sitting on ${dir > 0 ? "support" : "resistance"} near ${f0(lv.p, 1)} (tested ${lv.n} time${lv.n > 1 ? "s" : ""}).`);
  if (t.adx != null && t.adx > 25 && ser.adx.adx[k0] < ser.adx.adx[k0 - 3] && (dir > 0 ? t.mdi > t.pdi : t.pdi > t.mdi)) add(5, "adx", `The ${dir > 0 ? "downtrend" : "uptrend"} is losing strength (ADX ${f0(t.adx)} and falling).`);
  const bbl = ser.bb; if (dir > 0 && bbl.lo[k0] != null && c[k0] > bbl.lo[k0] && c.slice(-6, -1).some((x, i) => x < bbl.lo[k0 - 5 + i])) add(5, "bb", "Price closed back inside the lower Bollinger Band after piercing it.");
  if (dir < 0 && bbl.up[k0] != null && c[k0] < bbl.up[k0] && c.slice(-6, -1).some((x, i) => x > bbl.up[k0 - 5 + i])) add(5, "bb", "Price closed back inside the upper Bollinger Band after piercing it.");
  const fresh = dir > 0 ? c[k0] <= minA(c, k0 - 10, k0 - 1) : c[k0] >= maxA(c, k0 - 10, k0 - 1);
  if (fresh && !rd) { s -= 15; ev.push({ pts: -15, key: "neg", text: dir > 0 ? "Price is still making new lows with no divergence yet: the fall may not be over." : "Price is still making new highs with no divergence yet: the rise may not be over." }); }
  res.score = Math.round(clamp(s, 0, 100));
  res.level = res.score >= 65 ? "Strong" : res.score >= 45 ? "Developing" : res.score >= 25 ? "Early" : "None";
  return res;
}

// ---------------------------------------------------------------- multi-timeframe reversal
const TFN = { D: "Daily", W: "Weekly", M: "Monthly" };
function stubTF(mode) { const z = (dir) => ({ dir, applicable: false, moved: 0, score: 0, ev: [], level: "None", note: "Not enough history for this timeframe." }); return { mode, insufficient: true, trend: { dir: 0, label: "Not enough history" }, bull: z(1), bear: z(-1), lev: { sup: [], res: [] }, candles: [], chart: [], div: [], ma: [], vol: {}, b: { c: [] } }; }
function combine(tf, dir) {
  const key = dir > 0 ? "bull" : "bear", D = tf.D[key], W = tf.W[key], M = tf.M[key], mDir = tf.M.trend.dir;
  const mSupport = M.applicable ? M.score >= 25 : dir > 0 ? mDir >= 1 : mDir <= -1;
  let bonus = 0; if (D.score >= 45 && W.score >= 45) { bonus += 6; if (mSupport) bonus += 6; }
  const score = Math.round(clamp(0.35 * D.score + 0.40 * W.score + 0.25 * M.score + bonus, 0, 100));
  let grade = null, stage = "";
  if (W.score >= 55 && D.score >= 50 && mSupport) { grade = "A"; stage = "Confirmed: weekly and daily have both turned" + (M.applicable ? ", monthly is backing it" : ", and the monthly trend is on the same side"); }
  else if (W.score >= 40 && D.score >= 40) { grade = "B"; stage = "Developing: weekly and daily both show a turn; wait for the trigger price"; }
  else if (D.score >= 50 || W.score >= 45) { grade = "C"; stage = D.score >= 50 && W.score < 40 ? "Early: only the daily chart has turned; the weekly chart has not confirmed" : "Early: weekly shows a turn but the daily chart has not confirmed"; }
  return { score, grade, stage, d: D.score, w: W.score, m: M.score, mSupport };
}
function tradePlan(tf, dir) {
  const D = tf.D, W = tf.W, b = D.b, n = D.n, price = D.price, A = D.atr, out = { dir };
  const pats = D.chart.filter((p) => p.dir === dir && p.level);
  if (dir > 0) {
    const swl = D.sw.lo.filter((x) => x.i >= n - 40).map((x) => x.p), base = Math.min(minA(b.l, n - 10, n - 1), swl.length ? swl[swl.length - 1] : Infinity);
    let stop = Math.max(base - 0.5 * A, price - 3 * A); if (stop >= price * 0.995) stop = price - 1.5 * A;
    const pf = pats.find((p) => p.status === "forming"), r0 = D.lev.res.find((x) => x.p <= price * 1.12);
    let trig = pf ? pf.level : r0 ? r0.p : maxA(b.h, n - 10, n - 1); const triggered = price >= trig; if (triggered) trig = price;
    const risk = Math.max(trig - stop, price * 0.005), cand = [...D.lev.res, ...W.lev.res, ...tf.M.lev.res].map((x) => x.p).filter((p) => p > trig * 1.01).sort((a, c) => a - c);
    const t1 = cand.find((p) => p - trig >= 1.2 * risk) || trig + 2 * risk, mt = Math.max(0, ...pats.map((p) => p.target || 0)), t2 = Math.max(cand.find((p) => p > t1 * 1.03) || 0, mt > t1 * 1.02 ? mt : 0) || trig + 3.5 * risk;
    Object.assign(out, { trigger: trig, triggered, stop, t1, t2, risk, rr: (t1 - trig) / risk, riskPct: risk / trig * 100, pullback: D.ma[0].v && D.ma[0].v < price ? Math.max(D.ma[0].v, D.lev.sup[0] ? D.lev.sup[0].p : 0) : D.lev.sup[0] ? D.lev.sup[0].p : null });
    out.invalid = `A daily close below ${f0(stop, 1)} cancels the bullish setup.`;
  } else {
    const swh = D.sw.hi.filter((x) => x.i >= n - 40).map((x) => x.p), base = Math.max(maxA(b.h, n - 10, n - 1), swh.length ? swh[swh.length - 1] : -Infinity);
    let stop = Math.min(base + 0.5 * A, price + 3 * A); if (stop <= price * 1.005) stop = price + 1.5 * A;
    const pf = pats.find((p) => p.status === "forming"), s0 = D.lev.sup.find((x) => x.p >= price * 0.88);
    let trig = pf ? pf.level : s0 ? s0.p : minA(b.l, n - 10, n - 1); const triggered = price <= trig; if (triggered) trig = price;
    const risk = Math.max(stop - trig, price * 0.005), cand = [...D.lev.sup, ...W.lev.sup, ...tf.M.lev.sup].map((x) => x.p).filter((p) => p < trig * 0.99).sort((a, c) => c - a);
    const t1 = cand.find((p) => trig - p >= 1.2 * risk) || trig - 2 * risk, mt = Math.min(Infinity, ...pats.map((p) => p.target || Infinity));
    Object.assign(out, { trigger: trig, triggered, stop, t1, t2: Math.min(cand.find((p) => p < t1 * 0.97) || Infinity, mt < t1 * 0.98 ? mt : Infinity) === Infinity ? trig - 3.5 * risk : Math.min(cand.find((p) => p < t1 * 0.97) || Infinity, mt < t1 * 0.98 ? mt : Infinity), risk, rr: (trig - t1) / risk, riskPct: risk / trig * 100 });
    out.invalid = `A daily close above ${f0(stop, 1)} cancels the bearish setup.`;
  }
  return out;
}
function retOver(c, k) { return c.length > k ? (c[c.length - 1] / c[c.length - 1 - k] - 1) * 100 : null; }
function leaderOf(tf, bench) {
  const D = tf.D, W = tf.W, M = tf.M, price = D.price, why = [];
  if (M.insufficient || W.insufficient) return null;
  if (!(M.trend.dir >= 1 || (M.trend.dir === 0 && W.trend.dir === 2)) || W.trend.dir < 1 || D.trend.dir < 1) return null;
  if (D.bear.score >= 35 || W.bear.score >= 40) return null;
  const m50 = D.ma[1].v, m20 = D.ma[0].v, hiNear = D.fromHi >= -8;
  const pb = D.rsi >= 35 && D.rsi <= 58 && price <= m20 * 1.01 && m50 && price >= m50 * 0.97 && W.rsi >= 42;
  const bo = [...D.chart.filter((p) => p.dir > 0 && p.status === "confirmed" && p.ago != null && p.ago <= 5), ...W.chart.filter((p) => p.dir > 0 && p.status === "confirmed" && p.ago != null && p.ago <= 2)];
  const brk = bo.length && hiNear && D.rsi < 78 && (!D.vol.has || D.vol.surge >= 1.2 || bo.some((p) => p.name !== "Base breakout"));
  if (!pb && !brk) return null;
  let s = (M.trend.dir === 2 ? 25 : M.trend.dir === 1 ? 15 : 10) + (W.trend.dir === 2 ? 30 : 18) + (D.trend.dir === 2 ? 15 : 8);
  const r6 = retOver(D.b.c, 126), r12 = retOver(D.b.c, 252), rs = bench && r6 != null ? 0.6 * (r6 - (bench.ret6m || 0)) + 0.4 * ((r12 == null ? r6 : r12) - (bench.ret12m == null ? bench.ret6m || 0 : bench.ret12m)) : null;
  if (rs != null) s += clamp((rs + 10) / 50, 0, 1) * 20; else s += 8;
  why.push(`Monthly: ${M.trend.label.toLowerCase()}. Weekly: ${W.trend.label.toLowerCase()}. Daily: ${D.trend.label.toLowerCase()}.`);
  if (rs != null) why.push(`Beating the Nifty by about ${f0(rs, 0)} points over 6 to 12 months.`);
  let setup;
  if (brk) { setup = "Breakout"; s += 8 + (bo.some((p) => p.name !== "Base breakout") ? 4 : 0); why.push(`${bo[0].name} confirmed ${bo[0].ago === 0 ? "on the latest bar" : bo[0].ago + " bars ago"}${D.vol.has ? `, volume ${D.vol.surge.toFixed(1)}x normal` : ""}.`); }
  else { setup = "Pullback"; s += 10; why.push(`Healthy pullback: price is at its 20-day average with RSI ${f0(D.rsi)}, inside a weekly and monthly uptrend.`); }
  if (D.rsi > 70) s -= 10;
  return { score: Math.round(clamp(s, 0, 100)), setup, why, rs: rs == null ? null : r2(rs, 1) };
}
function macdState(t) { const h = t.macd.h, p = t.macd.hPrev; return h > 0 ? (h >= p ? "bullish and strengthening" : "bullish but fading") : (h >= p ? "bearish but improving" : "bearish and weakening"); }
function volAnn(c) { const r = []; for (let i = Math.max(1, c.length - 90); i < c.length; i++) r.push(Math.log(c[i] / c[i - 1])); const m = mean(r); return Math.sqrt(mean(r.map((x) => (x - m) ** 2))) * Math.sqrt(252) * 100; }
const lvl = (a) => a.map((x) => ({ p: r2(x.p, 2), n: x.n }));
function sumTF(t, series) {
  if (t.insufficient) return { insufficient: true, trend: t.trend, bull: t.bull, bear: t.bear, lev: { sup: [], res: [] }, candles: [], chart: [], div: [], ma: [], vol: {} };
  const o = {
    partial: t.partial, trend: t.trend, price: r2(t.price), rsi: r2(t.rsi, 1), macd: { h: r2(t.macd.h, 3), state: macdState(t) }, adx: r2(t.adx, 1), pdi: r2(t.pdi, 1), mdi: r2(t.mdi, 1), atrPct: r2(t.atrPct, 2),
    bb: { pb: r2(t.bb.pb, 2), squeeze: t.bb.squeeze }, ma: t.ma.map((m) => ({ n: m.n, v: r2(m.v, 2) })), hi: r2(t.hi), lo: r2(t.lo), fromHi: r2(t.fromHi, 1), fromLo: r2(t.fromLo, 1), drawdown: r2(t.drawdown, 1), runup: r2(t.runup, 1),
    lev: { sup: lvl(t.lev.sup), res: lvl(t.lev.res) },
    candles: t.candles.map((x) => ({ name: x.name, dir: x.dir, str: x.str, ago: x.ago, ext: x.ext, note: x.note })),
    chart: t.chart.map((x) => ({ name: x.name, dir: x.dir, status: x.status, ago: x.ago, level: r2(x.level), level2: r2(x.level2), target: r2(x.target), stop: r2(x.stop), progress: r2(x.progress, 2), note: x.note })),
    div: t.div.map((x) => ({ name: x.name, dir: x.dir, kind: x.kind, ago: x.ago, note: x.note })),
    vol: { ud: r2(t.vol.ud, 2), obv: t.vol.obv, surge: r2(t.vol.surge, 2), has: t.vol.has },
    bull: { score: t.bull.score, level: t.bull.level, applicable: t.bull.applicable, moved: r2(t.bull.moved, 1), ev: t.bull.ev, note: t.bull.note }, bear: { score: t.bear.score, level: t.bear.level, applicable: t.bear.applicable, moved: r2(t.bear.moved, 1), ev: t.bear.ev, note: t.bear.note },
  };
  if (series) { const K = { D: 130, W: 104, M: 72 }[t.mode], n = t.n, s = Math.max(0, n - K), ma = t.ser.ma; o.series = { t: t.b.t.slice(s), o: t.b.o.slice(s).map((x) => r2(x, 2)), h: t.b.h.slice(s).map((x) => r2(x, 2)), l: t.b.l.slice(s).map((x) => r2(x, 2)), c: t.b.c.slice(s).map((x) => r2(x, 2)), v: t.b.v.slice(s), ma: ma.map((a) => a.slice(s).map((x) => r2(x, 2))), rsi: t.ser.rsi.slice(s).map((x) => r2(x, 1)) }; }
  return o;
}
E.analyse = function (raw, opt) {
  opt = opt || {}; const now = opt.now || Math.floor(Date.now() / 1000), d = clean(raw);
  if (d.c.length < 130) return null;
  const tf = { D: tfAn(d, "D", now), W: tfAn(resample(d, "W"), "W", now), M: tfAn(resample(d, "M"), "M", now) };
  if (tf.D.insufficient || tf.W.insufficient) return null;
  if (tf.M.insufficient) tf.M = stubTF("M");
  const D = tf.D, W = tf.W, M = tf.M, price = D.price;
  const rev = { bull: combine(tf, 1), bear: combine(tf, -1) }, plan = { bull: tradePlan(tf, 1), bear: tradePlan(tf, -1) };
  const leader = leaderOf(tf, opt.bench || null);
  const wl = W.sw.lo.filter((x) => x.i >= W.n - 30).map((x) => x.p), wStop = Math.max(wl.length ? wl[wl.length - 1] * 0.985 : 0, price - 3.2 * (W.atr || D.atr * 2.2));
  const t50 = D.ma[1].v, turnover = mean(d.c.slice(-50).map((x, i) => x * d.v[d.c.length - 50 + i]));
  const a = {
    asOf: d.t[d.t.length - 1], price: r2(price), chg1d: r2((price / d.c[d.c.length - 2] - 1) * 100, 2), bars: d.c.length, turnover: r2(turnover / 1e7, 2), ret6m: r2(retOver(d.c, 126), 1), ret12m: r2(retOver(d.c, 252), 1),
    tf: { D: sumTF(D, opt.series), W: sumTF(W, opt.series), M: M.insufficient ? sumTF(M) : sumTF(M, opt.series) }, rev, plan, leader,
    ctx: { dirs: { D: D.trend.dir, W: W.trend.dir, M: M.trend.dir }, labels: { D: D.trend.label, W: W.trend.label, M: M.trend.label }, atrPct: r2(D.atrPct, 2), volAnn: r2(volAnn(d.c), 1), ext50: t50 ? r2((price / t50 - 1) * 100, 1) : null, rsiD: r2(D.rsi, 1), rsiW: r2(W.rsi, 1), stopTight: r2(plan.bull.stop), stopWide: r2(wStop), sup: [D.lev.sup[0] && r2(D.lev.sup[0].p), W.lev.sup[0] && r2(W.lev.sup[0].p)], res: [D.lev.res[0] && r2(D.lev.res[0].p), W.lev.res[0] && r2(W.lev.res[0].p)], fromHi52: r2(D.fromHi, 1), above200: D.ma[2].v ? price > D.ma[2].v : null },
  };
  return a;
};

// ---------------------------------------------------------------- narrative report
const U = { D: "day", W: "week", M: "month" };
function narrTF(m, t) {
  const p = [];
  if (t.insufficient) return [`Not enough ${TFN[m].toLowerCase()} history for a reliable reading.`];
  const [f, mid, s] = t.ma, px = t.price, rel = (x) => x == null ? null : (px > x.v ? "above" : "below");
  p.push(`Trend: ${t.trend.label.toLowerCase()}. Price ${f0(px, 1)} is ${rel(f)} its ${f.n}-${U[m]} average (${f0(f.v, 1)}), ${rel(mid)} its ${mid.n}-${U[m]} (${f0(mid.v, 1)})${s && s.v ? ` and ${rel(s)} its ${s.n}-${U[m]} (${f0(s.v, 1)})` : ""}.`);
  const r = t.rsi; p.push(`Momentum: RSI ${f0(r)} (${r >= 70 ? "overbought" : r >= 55 ? "firm" : r >= 45 ? "neutral" : r >= 30 ? "weak" : "oversold"}), MACD ${t.macd.state}${t.adx != null ? `, ADX ${f0(t.adx)} (${t.adx >= 25 ? "a trending market" : "no strong trend"}${t.adx >= 25 ? ", " + (t.pdi > t.mdi ? "buyers lead" : "sellers lead") : ""})` : ""}.`);
  p.push(`Position: ${f0(Math.abs(t.fromHi), 0)}% ${t.fromHi >= 0 ? "above" : "below"} its ${m === "D" ? "52-week" : m === "W" ? "1-year" : "5-year"} high and ${f0(t.fromLo, 0)}% above the low.${t.drawdown >= 10 ? ` It has fallen ${f0(t.drawdown, 0)}% from its recent peak.` : ""}${t.bb.squeeze ? " Volatility is unusually tight (Bollinger squeeze): a sharp move may follow." : ""}`);
  if (t.vol && t.vol.has) p.push(`Volume: ${t.vol.ud >= 1.3 ? "buying volume dominates" : t.vol.ud <= 0.77 ? "selling volume dominates" : "balanced"} (up/down volume ratio ${t.vol.ud.toFixed(1)}), on-balance volume ${t.vol.obv}.`);
  return p;
}
E.narrate = function (a, side) {
  const bull = a.rev.bull, bear = a.rev.bear;
  const dir = side ? (side === "bear" ? -1 : 1) : (bull.score >= bear.score ? 1 : -1), R = dir > 0 ? bull : bear, key = dir > 0 ? "bull" : "bear", plan = a.plan[key];
  const out = [], nm = dir > 0 ? "bullish" : "bearish";
  const lead = R.grade ? `${R.grade === "A" ? "Grade A" : R.grade === "B" ? "Grade B" : "Grade C"} ${nm} reversal setup, score ${R.score}/100. ${R.stage}.` : `No ${nm} reversal setup right now (score ${R.score}/100).`;
  out.push({ h: "Verdict", p: [lead, `Scores by timeframe: monthly ${R.m}, weekly ${R.w}, daily ${R.d}. A reversal is stronger when the weekly chart confirms the daily chart and the monthly trend does not fight it.`, `This is a rule-based reading of price and volume. It finds candidates; it does not predict the future, and many setups fail.`] });
  out.push({ h: "Big picture: monthly chart", p: narrTF("M", a.tf.M) });
  out.push({ h: "Intermediate view: weekly chart", p: narrTF("W", a.tf.W) });
  out.push({ h: "Timing: daily chart", p: narrTF("D", a.tf.D) });
  const ev = []; for (const m of ["M", "W", "D"]) { const t = a.tf[m]; if (t.insufficient) continue; const x = t[key]; if (!x.applicable) { ev.push(`${TFN[m]}: ${x.note}`); continue; } ev.push(`${TFN[m]} (score ${x.score}, ${x.level.toLowerCase()}): ${x.ev.length ? "" : "no confirming signs yet."}`); for (const e of x.ev) ev.push(`  ${e.pts > 0 ? "+" : ""}${e.pts}  ${e.text}`); }
  out.push({ h: `Evidence for a ${nm} turn`, p: ev, list: true });
  const pats = []; for (const m of ["M", "W", "D"]) { const t = a.tf[m]; if (t.insufficient) continue; for (const x of t.chart) pats.push(`${TFN[m]} ${x.name} (${x.status}${x.ago != null ? ", " + x.ago + " bars ago" : ""}): ${x.note}${x.level ? ` Key level ${f0(x.level, 1)}.` : ""}${x.target ? ` Target ${f0(x.target, 1)}.` : ""}`); for (const x of t.candles) if (x.dir !== 0 && x.ago <= 1) pats.push(`${TFN[m]} candle: ${x.name} ${x.ago ? "(1 bar ago)" : "(latest)"}. ${x.note}`); }
  out.push({ h: "Patterns detected", p: pats.length ? pats : ["No clear candlestick or chart pattern on any timeframe right now."], list: true });
  const lv = []; for (const m of ["M", "W", "D"]) { const t = a.tf[m]; if (t.insufficient) continue; lv.push(`${TFN[m]}: support ${t.lev.sup.map((x) => f0(x.p, 1)).join(", ") || "none nearby"}; resistance ${t.lev.res.map((x) => f0(x.p, 1)).join(", ") || "none nearby (near highs)"}.`); }
  out.push({ h: "Key price levels", p: lv, list: true });
  const risk = plan.riskPct; out.push({ h: dir > 0 ? "Trade plan (long)" : "Plan for holders (risk control)", p: dir > 0 ? [
    `${plan.triggered ? "Already triggered: price is at or above the breakout level." : `Trigger: a daily close above ${f0(plan.trigger, 1)} confirms the turn.`}${plan.pullback ? ` Lower-risk alternative: scale in near ${f0(plan.pullback, 1)} if price pulls back.` : ""}`,
    `Stop-loss: ${f0(plan.stop, 1)} (${f0(risk, 1)}% below the trigger). ${plan.invalid}`,
    `Targets: ${f0(plan.t1, 1)} (first), ${f0(plan.t2, 1)} (stretch). Reward to risk on the first target is ${plan.rr.toFixed(1)} to 1${plan.rr < 1.5 ? ", which is thin: prefer waiting for a better entry" : ""}.`,
    `Sizing rule: risk about 1% of your portfolio per idea. Position size = (1% of portfolio) divided by (entry minus stop). Buy half on the trigger and half after a successful retest.`] : [
    `${plan.triggered ? "Weakness is already confirmed: price is at or below the breakdown level." : `Warning level: a daily close below ${f0(plan.trigger, 1)} would confirm weakness.`}`,
    `If you hold it: consider trimming part of the position (a quarter to a half) on confirmation and keep the rest only above ${f0(plan.stop, 1)}. ${plan.invalid}`,
    `Downside levels: ${f0(plan.t1, 1)} then ${f0(plan.t2, 1)}.`,
    `Do not short-sell on this alone. Use it to protect profits or to avoid adding.`] });
  const w = []; if (dir > 0 && a.tf.M.trend.dir <= -1) w.push("The monthly trend is still down: even a good reversal can run into long-term sellers. Keep size small."); if (dir > 0 && a.tf.W.trend.dir <= -1) w.push("The weekly trend is still down: wait for a weekly close above the 10-week average before adding more."); if (dir < 0 && a.tf.M.trend.dir >= 1) w.push("The monthly trend is up: a daily or weekly dip may only be a pullback. Do not exit a quality holding on daily weakness alone."); if (a.turnover < 5) w.push(`Average daily turnover is only about ₹${f0(a.turnover, 1)} crore: wide spreads and slippage are likely.`); if (a.tf.D.rsi > 75 && dir > 0) w.push("Daily RSI is very high: chasing here carries more risk."); w.push("Check results dates, promoter pledging and bulk/block deals on NSE/BSE before acting, since news can break any chart.");
  out.push({ h: "What could go wrong", p: w, list: true });
  return out;
};
E.TFN = TFN; E.f0 = f0; E.r2 = r2; E.clamp = clamp; E.mean = mean;
E._t = { sma, ema, rsiS, macdS, atrS, adxS, bbS, obvS, clean, resample, swings, candlePats, chartPats, divergences, tfAn, trendOf };
G.Engine = Object.assign(G.Engine || {}, E);
})(typeof globalThis !== "undefined" ? globalThis : this);

;
/* ---- v11.js ---- */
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
return`<p class="d">${r.length} stocks shown. Live check ${done}/${live.length}. ${SCAN?.rows?`Full NSE scan: ${SCAN.scanned}/${SCAN.total} on ${SCAN.at.slice(0,10)}.`:"Full NSE scan not run yet (GitHub → Actions → Update market data)."}</p>`+r.slice(0,RV.n).map(x=>`<div class="card"><div data-s="${esc(x.s)}" onclick="openStock(this.dataset.s)" style="cursor:pointer"><b>${esc(x.s)}</b> <span class="tag ${x.g?RV.side=="bull"?"s":"b":""}">${x.g?"Grade "+x.g:"No setup"}</span>${mine().includes(x.s)?'<span class="tag">You own this</span>':""} ₹${f(x.p,1)}<br><span class="k">${esc(x.n)} · Score ${x.sc} · Monthly ${x.m} · Weekly ${x.w} · Daily ${x.d}${x.to!=null&&x.to<5?" · ⚠ thinly traded":""}</span></div></div>`).join("")+(r.length>RV.n?`<button class="chip" onclick="RV.n+=60;rvUp()">Show more (${r.length-RV.n})</button>`:"")}
const rvUp=()=>{const e=$("rvl");if(e)e.innerHTML=rvList()};
reversals=function(){if(SCAN===null){SCAN=0;fetch("reversals.json").then(r=>r.ok?r.json():{}).catch(()=>({})).then(x=>{SCAN=x;later()})}
const chip=(k,v,t)=>`<button class="chip ${RV[k]==v?"on":""}" onclick="RV.${k}='${v}';render()">${t}</button>`;
return`<div class="card"><div class="row">${chip("side","bull","Turning up")}${chip("side","bear","Turning down")}</div><div class="row" style="margin-top:8px">${chip("g","all","All")}${chip("g","A","A: confirmed")}${chip("g","B","B: developing")}${chip("g","C","C: early")}${chip("g","none","No setup")}${chip("g","mine","My stocks")}</div><input placeholder="Search" value="${esc(RV.q)}" oninput="RV.q=this.value;rvUp()" style="margin-top:8px"><p class="d">Tap a stock to open its analysis page. Setups often fail; use the stop level.</p></div><div id="rvl">${rvList()}</div>`};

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
<h3>Stock by stock</h3>${L.map(x=>`<div class="card"><b>${esc(x.h.s)}</b> <span class="tag ${/EXIT|REDUCE/.test(x.act)?"b":"s"}">${x.act}${x.q?" "+x.q:""}</span> ${pc((x.val/x.h.c-1)*100)}<br>₹${f(x.s.price,1)} · weight ${f(x.w,1)}% · target ${f(x.tg,1)}% · ${x.tier}<br><span class="k">Monthly: ${x.a.ctx.labels.M} · Weekly: ${x.a.ctx.labels.W} · Daily: ${x.a.ctx.labels.D} · Exit below ₹${f(x.a.ctx.stopWide,1)}</span><p class="d">${x.why}</p><button class="chip" data-s="${esc(x.h.s)}" onclick="RV.side='bull';openStock(this.dataset.s)">Full report</button></div>`).join("")}
<div class="card"><h3>Add new (long term)</h3>${ideas.map(s=>`<p><b>${esc(s.symbol)}</b> · ${esc(s.sector)} · score ${s.scores.total} · start with about ₹${f(total*0.04)} (${Math.floor(total*0.04/s.price)} shares) in 3 parts</p>`).join("")||'<p class="d">No stock passes right now.</p>'}</div>
<div class="card"><h3>Long-term structure</h3><p>Aim for 15–25 stocks across 6 or more sectors. Core up to 10%, Standard up to 7%, Satellite up to 4% each (never above your ${CAP}% setting, changeable in Portfolio). Keep any sector under 25%. Review every quarter.</p><p class="d">These are common rules of thumb, not a SEBI or industry standard. Check tax before selling.</p></div>`}
plan=()=>"";
MAIN.splice(1,0,"My Analysis");TABS.splice(1,0,"My Analysis");
const render7=render;render=function(){if(tab=="My Analysis")$("app").innerHTML=myTab();else render7()};
nav();render();

;
/* ---- v12.js ---- */
// One verdict everywhere, backtest box, long-term builder, price alerts
call=function(s){if(s.signals.includes("red_flag"))return["🔴 Avoid for now","Results or debt show a warning."];
const a=deep(s.symbol);if(!a||a.err)return["🟡 Not checked yet","Daily, weekly and monthly charts are not loaded."];
const w=a.ctx.dirs.W,bear=a.rev.bear.grade;
if(w<0&&(bear=="A"||bear=="B"))return["🔴 Avoid for now","Weekly trend is down with a topping setup."];
if(w<0)return["🟡 Wait","Weekly trend is down."];
if(s.scores.total>=55&&!bear)return a.ctx.rsiD>70?["🟡 Good, but wait for a dip","It has run up fast."]:["🟢 Can buy in parts","Weekly trend and score are healthy."];
return["🟡 Hold and watch","Nothing strong enough to add."]};


let BT=null;
const baseRv=reversals;
reversals=function(){if(BT===null){BT=0;fetch("backtest.json").then(r=>r.ok?r.json():{}).catch(()=>({})).then(x=>{BT=x;later()})}
const side=RV.side,S=BT?.S,row=(n,o)=>o?`<tr><td>${n}</td><td>${o.n}</td><td>${f(o.win/o.n*100)}%</td><td>${pc(o.sum/o.n)}</td></tr>`:"";
return`<div class="card tw"><h3>How past signals did (3 months later)</h3>${S?`<table><tr><th>Signal</th><th>Cases</th><th>${side=="bull"?"Rose":"Fell"}</th><th>Avg move</th></tr>${["A","B","C"].map(g=>row("Grade "+g,S[side+g])).join("")}${S.all?row("Any stock, any day",side=="bull"?S.all:{...S.all,win:S.all.n-S.all.win}):""}</table><p class="d">${BT.stocks} stocks, tested ${BT.at}. A grade is useful only if it beats the last row. Under 30 cases is too few to trust. Costs ignored; delisted stocks are missing, so results look better than reality.</p>`:'<p class="d">Not run yet. Run the GitHub Action.</p>'}</div>`+baseRv()};

let AMT=+ls("dl_amt")||500000,NS=+ls("dl_ns")||15;
function builder(){const base=D.stocks.filter(s=>!s.partial&&!s.signals.includes("red_flag")&&s.scores.total>=55);
const c=base.map(s=>({s,a:deep(s.symbol)})),wait=c.filter(x=>x.a===null).length;
const per=Math.max(1,Math.floor(NS*0.25)),count={},pick=c.filter(x=>x.a&&!x.a.err&&x.a.ctx.dirs.M>=0).map(x=>({...x,k:x.s.scores.total/Math.max(15,x.a.ctx.volAnn)})).sort((a,b)=>b.k-a.k).filter(x=>(count[x.s.sector]=(count[x.s.sector]||0)+1)<=per).slice(0,NS);
const sum=pick.reduce((t,x)=>t+x.k,0)||1;let used=0;
const rows=pick.map(x=>{const w=Math.min(tier(x.s,x.a)[1],x.k/sum*100),q=Math.floor(AMT*w/100/x.s.price);used+=q*x.s.price;return`<tr><td>${esc(x.s.symbol)}</td><td>${esc(x.s.sector)}</td><td>${f(w,1)}%</td><td>${q}</td><td>₹${f(q*x.s.price)}</td><td>${good(x.s)?"Buy 1/3 now":"Wait"}</td></tr>`}).join("");
return`<div class="card"><h3>Long-term portfolio builder</h3><div class="row"><label>Amount (₹)<input type="number" value="${AMT}" onchange="AMT=Math.max(0,+this.value);ls('dl_amt',AMT);render()"></label><label>Stocks<input type="number" value="${NS}" onchange="NS=Math.min(25,Math.max(5,+this.value||15));ls('dl_ns',NS);render()"></label></div><p class="d">Picks healthy-score stocks whose monthly trend is not down, weights steadier ones higher, and limits stocks per sector. Invest the rest of each position over the next 2–3 months.</p>${wait?`<p class="wn">Still analysing ${wait} stocks. The list will change.</p>`:""}</div><div class="card tw"><table><tr><th>Stock</th><th>Sector</th><th>Weight</th><th>Qty</th><th>Amount</th><th>Entry</th></tr>${rows}</table><p>Allocated ₹${f(used)} · Keep as cash ₹${f(AMT-used)}</p><p class="d">Chosen from ${base.length} stocks that qualify in your list. Add more to universe.csv for a wider choice.</p></div>`}

let AL=ls("dl_alerts")||[];
const saveAl=()=>{ls("dl_alerts",AL);render()};
function addAl(){const s=cleanSym($("as").value),p=+$("ap").value;if(!SYMRE.test(s)||!(p>0))return;AL.push({s,p,up:$("ad").value=="up"});saveAl()}
function stopAl(){for(const s of mine()){const a=deep(s);if(a&&!a.err&&!AL.some(x=>x.s==s&&!x.up))AL.push({s,p:a.ctx.stopWide,up:false})}saveAl()}
function alertsTab(){mine().forEach(deep);const can="Notification"in window;
return`<div class="card"><h3>Price and stop-loss alerts</h3><p class="d">Alerts work only while this site is open in your browser, on prices about 15 minutes delayed. For real stop-losses, place the order with your broker.</p><div class="row"><input id="as" placeholder="Symbol"><select id="ad"><option value="dn">falls below</option><option value="up">rises above</option></select><input id="ap" type="number" placeholder="Price"><button class="btn" onclick="addAl()">Add</button></div><div class="row" style="margin-top:8px"><button class="chip" onclick="stopAl()">Add stop-loss for my holdings</button>${can&&Notification.permission!="granted"?'<button class="chip" onclick="Notification.requestPermission().then(render)">Allow notifications</button>':""}</div></div>${AL.map((x,i)=>`<div class="card"><b>${esc(x.s)}</b> ${x.up?"above":"below"} ₹${f(x.p,1)} · now ₹${f(get(x.s)?.price,1)} ${x.hit?`<span class="tag b">Triggered ${esc(x.hit)}</span>`:""} <button class="btn g" onclick="AL.splice(${i},1);saveAl()">x</button></div>`).join("")}`}
function checkAl(){let n=0;for(const x of AL){if(x.hit)continue;if(!get(x.s)){need(x.s);}const p=(get(x.s)||C[x.s])?.price;if(p&&(x.up?p>=x.p:p<=x.p)){x.hit=new Date().toLocaleString("en-IN");n++;try{new Notification(`${x.s} is ${x.up?"above":"below"} ₹${x.p}`)}catch(e){}}}if(n){ls("dl_alerts",AL);softRender()}}
setInterval(checkAl,30000);

MAIN.splice(2,0,"Builder","Alerts");TABS.splice(2,0,"Builder","Alerts");
const render8=render;render=function(){const P={Builder:builder,Alerts:alertsTab}[tab];if(P){if(tab=="Alerts"&&document.activeElement?.tagName=="SELECT")return;$("app").innerHTML=P()}else render8()};
nav();render();

;
/* ---- v13.js ---- */
// Market health, position size, tax timing, backup/restore
function market(){const a=deep("NIFTYBEES");if(!a||a.err)return"";const d=a.ctx.dirs,bad=d.W<0;
return`<div class="card"><b>Market (Nifty ETF): <span class="${bad?"dn":"up"}">${bad?"Weak: add slowly, keep more cash":"Supportive"}</span></b><br><span class="k">Monthly: ${a.ctx.labels.M} · Weekly: ${a.ctx.labels.W} · Daily: ${a.ctx.labels.D}</span></div>`}
const capital=()=>H.reduce((t,h)=>t+h.q*(get(h.s)?.price||h.a),0)||AMT;
const baseReport=report;
report=function(k){const a=deep(k);let x="";if(a&&!a.err&&RV.side=="bull"){const p=a.plan.bull,c=capital(),q=Math.max(0,Math.floor(Math.min(c*0.01/(p.trigger-p.stop),c*Math.min(10,CAP)/100/p.trigger)));
x=`<div class="card"><b>Position size: ${q} shares</b> (≈₹${f(q*p.trigger)}) at ₹${f(p.trigger,1)}, stop ₹${f(p.stop,1)}<br><span class="k">Risks about 1% of ₹${f(c)} or less if the stop fills, and stays within your per-stock limit.</span></div>`}return x+baseReport(k)};
function taxCard(){const now=Date.now(),r=H.filter(h=>h.d).map(h=>({h,left:Math.ceil((new Date(h.d).setFullYear(new Date(h.d).getFullYear()+1)-now)/864e5)+1,g:get(h.s)?(get(h.s).price/h.a-1)*100:null})).filter(x=>x.left>0).sort((a,b)=>a.left-b.left);
return`<div class="card"><h3>Before you sell: tax timing</h3>${r.map(x=>`<p>${esc(x.h.s)} (${x.h.q}): long-term in <b>${x.left} days</b> ${pc(x.g)}</p>`).join("")||'<p class="d">No dated lots under 12 months.</p>'}<p class="d">${H.some(h=>!h.d)?"Some holdings have no buy date, so they are not checked. ":""}Listed shares sold within 12 months are taxed as short-term. A gain close to 12 months old may be worth waiting for, unless the stop is hit.</p></div>`}
function backup(){const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([JSON.stringify({holds:H,watch:WL,alerts:AL})],{type:"application/json"}));a.download="dalallens-backup.json";a.click()}
async function restore(i){try{const x=JSON.parse(await i.files[0].text());if(!Array.isArray(x.holds))throw 0;if(!confirm("Replace holdings, watchlist and alerts with this backup?"))return;
ls("dl_holds",x.holds.filter(h=>SYMRE.test(h.s)&&h.q>0&&h.a>0).map(h=>({s:h.s,q:+h.q,a:+h.a,d:pd(h.d)})));ls("dl_watch",(x.watch||[]).filter(s=>SYMRE.test(s)));ls("dl_alerts",(x.alerts||[]).filter(a=>SYMRE.test(a.s)&&a.p>0).map(a=>({s:a.s,p:+a.p,up:!!a.up})));location.reload()}catch(e){alert("This is not a DalalLens backup file.")}}
const render9=render;render=function(){const keep=["as","ap","ad"].map(i=>[i,tab=="Alerts"&&$(i)?.value]);render9();
for(const[i,v]of keep)if(v&&$(i))$(i).value=v;
if(["My Analysis","Builder","Reversals"].includes(tab))$("app").insertAdjacentHTML("afterbegin",market());
if(tab=="My Analysis"&&H.length)$("app").insertAdjacentHTML("beforeend",taxCard());
if(tab=="Portfolio")$("app").insertAdjacentHTML("beforeend",`<div class="card"><h3>Backup / move to another device</h3><p class="d">Your data lives only in this browser.</p><div class="row"><button class="btn" onclick="backup()">Download backup</button><label>Restore<input type="file" accept=".json" onchange="restore(this)" style="width:220px"></label></div></div>`)};
nav();render();

;
/* ---- v14.js ---- */
// v14 (Batch 1): smooth rendering, new navigation, Market Pulse home, command palette (Ctrl+K), toasts, theme switch.
// Loaded last, wraps the older layers without changing them.

// ---------- 1. Smooth, error-proof rendering ----------
const UI = { t: 0, last: 0, tm: 0, dirty: false, top: false };
["click", "change", "input", "keydown", "touchstart"].forEach((e) => document.addEventListener(e, () => { UI.t = Date.now(); }, true));
const render0 = render;
render = function () {
  const bg = Date.now() - UI.t > 150; // true when a timer or a data load asked for the redraw, not the person
  if (bg) {
    if (document.hidden) { UI.dirty = true; return; }
    if (tab === "Charts" && $("cv") && $("cv").firstChild) return; // never rebuild a chart the person is looking at
    const wait = 1200 - (Date.now() - UI.last);
    if (wait > 0) { clearTimeout(UI.tm); UI.tm = setTimeout(render, wait); return; }
  }
  UI.last = Date.now();
  const y = window.scrollY;
  try {
    if (tab === "Pulse") { $("app").innerHTML = pulse(); pulseLoad(); } else render0();
  } catch (e) {
    console.error(e);
    $("app").innerHTML = '<div class="card"><h3>This page hit a problem</h3><p class="d">' + esc(e && e.message || e) + '</p><button class="btn" onclick="location.reload()">Reload</button></div>';
  }
  if (UI.top) { window.scrollTo(0, 0); UI.top = false; } else window.scrollTo(0, y);
};
const poll0 = poll;
poll = function () { if (document.hidden) return; return poll0(); };
document.addEventListener("visibilitychange", () => { if (!document.hidden && UI.dirty) { UI.dirty = false; render(); } });

// ---------- 2. Toasts, offline notice ----------
function toast(m, k) {
  let b = $("toasts");
  if (!b) { b = document.createElement("div"); b.id = "toasts"; document.body.appendChild(b); }
  const t = document.createElement("div"); t.className = "toast " + (k || ""); t.textContent = m; b.appendChild(t);
  setTimeout(() => t.classList.add("out"), 3200); setTimeout(() => t.remove(), 3700);
}
window.alert = (m) => toast(String(m), "warn");
window.addEventListener("offline", () => toast("You are offline. Showing saved data.", "warn"));
window.addEventListener("online", () => { toast("Back online.", "ok"); poll(); });

// ---------- 3. Theme ----------
let TH = ls("dl_theme") || "auto";
function applyTheme() {
  document.documentElement.dataset.theme = TH;
  const dark = TH === "dark" || (TH === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  const m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = dark ? "#0d1117" : "#0b6b5c";
  const b = $("thb"); if (b) b.textContent = TH === "auto" ? "🌓" : TH === "dark" ? "🌙" : "☀️";
}
function cycleTheme() { TH = { auto: "light", light: "dark", dark: "auto" }[TH]; ls("dl_theme", TH); applyTheme(); toast("Theme: " + TH, "ok"); }

// ---------- 4. Navigation: 4 main tabs + More ----------
const ICON = { Pulse: "📊", Portfolio: "💼", "My Analysis": "🧠", Stocks: "📈", Reversals: "🔄", News: "📰", Alerts: "🔔", Builder: "🏗️", "All NSE": "🗂️", Company: "🏢", Upcoming: "📅", Charts: "🕯️", Screener: "🔎", Signals: "⚡", Sectors: "🧩" };
const PRI = ["Pulse", "Portfolio", "My Analysis", "Stocks", "Reversals", "News"], PM = ["Pulse", "Portfolio", "Stocks", "Reversals"];
MAIN.splice(0, MAIN.length, ...PRI);
EXTRA.splice(0, EXTRA.length, "Alerts", "Builder", "All NSE", "Company", "Upcoming", "Charts", "Screener", "Signals", "Sectors");
TABS.splice(0, TABS.length, ...MAIN, ...EXTRA);
const small = () => matchMedia("(max-width:720px)").matches;
nav = function () {
  const hide = (t) => (PM.includes(t) ? "" : " x"), moreOn = small() ? !PM.includes(tab) : EXTRA.includes(tab);
  $("nav").innerHTML = PRI.map((t) => '<button class="' + (t == tab ? "on" : "") + hide(t) + '" onclick="go(\'' + t + '\')"><i>' + ICON[t] + "</i><span>" + t + "</span></button>").join("") +
    '<button class="' + (moreOn ? "on" : "") + '" onclick="openMore()"><i>⋯</i><span>More</span></button>';
};
const go0 = go;
go = function (t) {
  UI.top = true; UI.t = Date.now(); go0(t);
  const h = "#/" + encodeURIComponent(t); if (location.hash !== h) history.replaceState(null, "", h);
};
matchMedia("(max-width:720px)").addEventListener("change", () => nav());
window.addEventListener("hashchange", () => { const h = decodeURIComponent((location.hash || "").replace(/^#\/?/, "")); if (h && h !== tab && TABS.includes(h)) go(h); });

// generic bottom sheet / overlay
function ov2(html) {
  closeOv();
  const d = document.createElement("div"); d.id = "ov2"; d.className = "ov"; d.onclick = (e) => { if (e.target === d) closeOv(); };
  d.innerHTML = '<div class="sheet" style="max-width:560px">' + html + "</div>"; document.body.appendChild(d);
}
function closeOv() { const d = $("ov2"); if (d) d.remove(); }
function openMore() {
  const list = small() ? PRI.filter((t) => !PM.includes(t)).concat(EXTRA) : EXTRA;
  ov2('<h3>All tools</h3><div class="tiles">' + list.map((t) => '<button class="tile' + (t == tab ? " on" : "") + '" onclick="closeOv();go(\'' + t + '\')"><i>' + ICON[t] + "</i>" + t + "</button>").join("") + "</div>");
}

// ---------- 5. Command palette (Ctrl/Cmd+K or "/") ----------
let ALLN = null; const PAL = { sel: 0, items: [] };
const recent = () => ls("dl_recent") || [];
const pushRecent = (s) => ls("dl_recent", [s, ...recent().filter((x) => x != s)].slice(0, 6));
function palOpen() {
  if ($("pal")) return;
  const d = document.createElement("div"); d.id = "pal"; d.className = "ov pal-bg"; d.onclick = (e) => { if (e.target === d) palClose(); };
  d.innerHTML = '<div class="pal"><input id="pq" autocomplete="off" spellcheck="false" placeholder="Search a stock, company or page…"><div id="pr"></div><div class="palf">↑ ↓ move · Enter open · Esc close</div></div>';
  document.body.appendChild(d); $("pq").addEventListener("input", palList); $("pq").addEventListener("keydown", palKey); $("pq").focus();
  if (ALLN === null) { ALLN = 0; fetch("all.json").then((r) => (r.ok ? r.json() : [])).catch(() => []).then((x) => { ALLN = x; if ($("pal")) palList(); }); }
  palList();
}
function palClose() { const d = $("pal"); if (d) d.remove(); }
function palList() {
  const q = $("pq").value.trim(), Q = q.toLowerCase(), items = [];
  if (!q) {
    recent().forEach((s) => items.push({ k: "stock", s, t: s, d: (get(s) && get(s).name) || "Recent" }));
    ["Pulse", "Portfolio", "Reversals", "Stocks", "News"].forEach((t) => items.push({ k: "tab", s: t, t: ICON[t] + " " + t, d: "Go to page" }));
  } else {
    TABS.filter((t) => t.toLowerCase().includes(Q)).slice(0, 3).forEach((t) => items.push({ k: "tab", s: t, t: ICON[t] + " " + t, d: "Go to page" }));
    const seen = new Set();
    D.stocks.filter((s) => (s.symbol + " " + s.name + " " + s.sector).toLowerCase().includes(Q)).sort((a, b) => (a.symbol.toLowerCase().startsWith(Q) ? 0 : 1) - (b.symbol.toLowerCase().startsWith(Q) ? 0 : 1)).slice(0, 6).forEach((s) => { seen.add(s.symbol); items.push({ k: "stock", s: s.symbol, t: s.symbol, d: s.name + " · " + s.sector, p: s }); });
    if (ALLN && ALLN.length) ALLN.filter((x) => !seen.has(x[0]) && (x[0] + " " + x[1]).toLowerCase().includes(Q)).slice(0, 6).forEach((x) => { seen.add(x[0]); items.push({ k: "live", s: x[0].replace(".BO", ""), t: x[0], d: x[1] }); });
    const c = cleanSym(q);
    if (SYMRE.test(c) && !seen.has(c)) items.push({ k: "live", s: c, t: "Analyse " + c + " live", d: "Any NSE symbol, technicals + results" });
  }
  PAL.items = items; PAL.sel = Math.min(PAL.sel, Math.max(0, items.length - 1));
  $("pr").innerHTML = items.map((x, i) => '<div class="pi' + (i == PAL.sel ? " on" : "") + '" data-i="' + i + '" onclick="palRun(' + i + ')"><b>' + esc(x.t) + "</b><span>" + esc(x.d) + "</span>" + (x.p ? pc(x.p.chg1d) : "") + "</div>").join("") || '<div class="pi"><span>No match. Type an NSE symbol to analyse it live.</span></div>';
}
function palKey(e) {
  if (e.key === "ArrowDown") { PAL.sel = Math.min(PAL.items.length - 1, PAL.sel + 1); palList(); e.preventDefault(); }
  else if (e.key === "ArrowUp") { PAL.sel = Math.max(0, PAL.sel - 1); palList(); e.preventDefault(); }
  else if (e.key === "Enter") { palRun(PAL.sel); e.preventDefault(); }
}
function palRun(i) {
  const x = PAL.items[i]; if (!x) return; palClose();
  if (x.k === "tab") go(x.s); else { pushRecent(x.s); get(x.s) ? openS(x.s) : liveOpen(x.s); }
}
async function liveOpen(sym) {
  toast("Analysing " + sym + "…");
  try {
    const x = await jget("/api/stock/" + encodeURIComponent(sym));
    if (!get(x.symbol)) D.stocks.push(x);
    const c = ls("dl_custom") || []; if (!c.includes(x.symbol)) { c.push(x.symbol); ls("dl_custom", c); }
    render(); openS(x.symbol);
  } catch (e) { toast("Could not analyse " + sym + ". Check the NSE symbol.", "bad"); }
}
document.addEventListener("keydown", (e) => {
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement && document.activeElement.tagName);
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); $("pal") ? palClose() : palOpen(); }
  else if (e.key === "/" && !typing) { e.preventDefault(); palOpen(); }
  else if (e.key === "Escape") { if ($("pal")) palClose(); else if ($("ov2")) closeOv(); else if ($("modal").innerHTML) $("modal").innerHTML = ""; }
});

// ---------- 6. Market Pulse (new home) ----------
const PU = { q: null, h: null, at: 0, busy: false };
function pulseLoad() {
  if (PU.busy || Date.now() - PU.at < (isOpen() ? 25e3 : 3e5)) return;
  PU.busy = true;
  Promise.all([
    fetch("/api/quotes?symbols=").then((r) => (r.ok ? r.json() : null)).catch(() => null),
    PU.h ? null : fetch("/api/indices").then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ]).then(([q, h]) => { if (q) PU.q = q; if (h && h.indices) PU.h = h.indices; PU.at = Date.now(); PU.busy = false; if (tab === "Pulse") render(); });
}
const spk = (a, up) => {
  if (!a || a.length < 2) return "";
  const lo = Math.min(...a), hi = Math.max(...a), w = 120, h = 34;
  return '<svg viewBox="0 0 ' + w + " " + h + '" class="spk"><polyline fill="none" stroke="var(' + (up ? "--up" : "--dn") + ')" stroke-width="1.6" stroke-linejoin="round" points="' +
    a.map((v, i) => (i / (a.length - 1) * w).toFixed(1) + "," + (h - 2 - (v - lo) / (hi - lo || 1) * (h - 4)).toFixed(1)).join(" ") + '"/></svg>';
};
function vixNote(v) {
  if (v == null) return ["–", "VIX not available right now."];
  if (v < 13) return ["Very calm", "Traders expect small moves. Good for steady buying, but calm markets can turn suddenly."];
  if (v < 18) return ["Normal", "Traders expect ordinary day-to-day swings."];
  if (v < 25) return ["Nervous", "Traders expect bigger swings. Buy in smaller parts and keep stop-losses."];
  return ["Fearful", "Traders expect sharp moves. Protect capital first; avoid adding big positions."];
}
function pulse() {
  const S = D.stocks.filter((s) => s.price != null), M = S.filter((s) => s.chg1d != null), n = M.length;
  const up = M.filter((s) => s.chg1d > 0).length, dn = M.filter((s) => s.chg1d < 0).length;
  const a2 = S.length ? S.filter((s) => s.above200).length / S.length * 100 : 0;
  const ix = PU.q && PU.q.indices || [], vix = (ix.find((x) => x.name === "India VIX") || {}).price, vn = vixNote(vix);
  const sc = Math.round(0.45 * (n ? up / n * 100 : 50) + 0.35 * a2 + 0.2 * (vix == null ? 50 : Math.max(0, Math.min(100, (28 - vix) / 18 * 100))));
  const mood = sc >= 70 ? "Strong" : sc >= 55 ? "Positive" : sc >= 45 ? "Mixed" : sc >= 30 ? "Weak" : "Fearful", mc = sc >= 55 ? "up" : sc >= 45 ? "wn" : "dn";
  const nf = ix.find((x) => x.name === "Nifty 50");
  const words = n
    ? "Market mood is <b class=\"" + mc + '">' + mood + "</b>. " + (nf ? "Nifty 50 is " + (nf.chg >= 0 ? "up " : "down ") + f(Math.abs(nf.chg), 2) + "% today. " : "") + up + " of " + n + " tracked stocks are up and " + f(a2) + "% trade above their 200-day average" + (vix != null ? ". India VIX " + f(vix, 1) + " (" + vn[0].toLowerCase() + "): " + vn[1] : ".")
    : "Loading stock data…";
  // index cards
  const names = PU.h ? PU.h : ix.map((x) => ({ name: x.name, c: null }));
  const cards = names.filter((x) => x.name !== "India VIX").map((x) => {
    const lv = ix.find((y) => y.name === x.name), c = x.c, last = lv ? lv.price : c && c.at(-1), chg = lv ? lv.chg : c && c.length > 1 ? (c.at(-1) / c.at(-2) - 1) * 100 : null;
    const pos = c && c.length > 20 ? (last - Math.min(...c)) / (Math.max(...c) - Math.min(...c) || 1) * 100 : null, r6 = c && c.length > 127 ? (c.at(-1) / c.at(-127) - 1) * 100 : null;
    return '<div class="card idxc"><div class="k">' + esc(x.name) + '</div><div class="v">' + f(last, 1) + "</div><div>" + pc(chg) + "</div>" + spk(c && c.slice(-120), (r6 == null ? chg : r6) >= 0) +
      '<div class="k">' + (r6 != null ? "6M " + (r6 >= 0 ? "+" : "") + f(r6, 1) + "%" : "") + (pos != null ? " · 52W position " + f(pos) + "%" : "") + "</div></div>";
  }).join("") || '<div class="card sk" style="height:90px"></div>'.repeat(3);
  // sectors heatmap
  const sec = {}; M.forEach((s) => (sec[s.sector] = sec[s.sector] || []).push(s));
  const tiles = Object.entries(sec).map(([k, a]) => ({ k, n: a.length, v: a.reduce((t, s) => t + s.chg1d, 0) / a.length, top: [...a].sort((x, y) => y.chg1d - x.chg1d)[0] })).sort((a, b) => b.v - a.v).map((t) => {
    const al = Math.min(0.85, 0.15 + Math.abs(t.v) / 3 * 0.7), col = t.v >= 0 ? "10,125,59" : "192,57,43";
    return '<button class="heat" data-sec="' + esc(t.k) + '" onclick="AS.q=this.dataset.sec;AS.show=\'all\';go(\'Stocks\')" style="background:rgba(' + col + "," + al.toFixed(2) + ');color:' + (al > 0.5 ? "#fff" : "var(--tx)") + '"><b>' + esc(t.k) + "</b><span>" + (t.v >= 0 ? "+" : "") + f(t.v, 2) + "%</span><small>" + t.n + (t.n == 1 ? " stock" : " stocks") + " · best " + esc(t.top.symbol) + "</small></button>";
  }).join("");
  // movers
  const srt = [...M].sort((a, b) => b.chg1d - a.chg1d), mv = (a) => a.map((s) => '<div class="mv" data-s="' + esc(s.symbol) + '" onclick="openS(this.dataset.s)"><b>' + esc(s.symbol) + '</b><span class="k">₹' + f(s.price, 1) + "</span>" + pc(s.chg1d) + "</div>").join("");
  // my day
  let day = 0, prevV = 0, best = null, worst = null;
  H.forEach((h) => { const s = get(h.s); if (!s || s.chg1d == null) return; const pv = s.price / (1 + s.chg1d / 100), d = h.q * (s.price - pv); day += d; prevV += h.q * pv; if (!best || s.chg1d > best.c) best = { s: h.s, c: s.chg1d }; if (!worst || s.chg1d < worst.c) worst = { s: h.s, c: s.chg1d }; });
  const mine = H.length && prevV ? '<div class="card"><h3>Your portfolio today</h3><div class="grid"><div><div class="k">Today\'s change</div><div class="v ' + (day >= 0 ? "up" : "dn") + '">' + (day >= 0 ? "+" : "−") + "₹" + f(Math.abs(day)) + '</div></div><div><div class="k">In percent</div><div class="v">' + pc(day / prevV * 100) + "</div></div>" + (best ? '<div><div class="k">Best</div><div class="v">' + esc(best.s) + " " + pc(best.c) + "</div></div>" : "") + (worst ? '<div><div class="k">Weakest</div><div class="v">' + esc(worst.s) + " " + pc(worst.c) + "</div></div>" : "") + '</div><button class="chip" style="margin-top:10px" onclick="go(\'Portfolio\')">Open portfolio</button></div>' : "";
  // results due for my stocks
  loadCal(); const today = new Date(Date.now() + 198e5).toISOString().slice(0, 10), mySet = new Set(H.map((h) => h.s));
  const due = (CAL || []).filter((x) => mySet.has(x.s) && x.d >= today).slice(0, 4);
  const dueC = due.length ? '<div class="card"><h3>Results due for your stocks</h3>' + due.map((x) => '<div class="mv"><b>' + esc(x.s) + '</b><span class="k">' + esc(x.n || "") + "</span><span>" + esc(x.d) + "</span></div>").join("") + "</div>" : "";
  const sigs = Object.keys(SIG).map((k) => '<button class="chip" onclick="go(\'Signals\')"><span class="' + (k == "red_flag" ? "dn" : "up") + '">●</span> ' + SIG[k][0] + " <b>" + D.stocks.filter((s) => s.signals && s.signals.includes(k)).length + "</b></button>").join("");
  return '<div class="card hero"><div class="row" style="justify-content:space-between;align-items:center"><h3 style="margin:0">Market Pulse</h3><span class="tag ' + (isOpen() ? "s" : "") + '">' + (isOpen() ? "● Market open" : "Market closed") + '</span></div><p style="margin:8px 0 10px">' + words + '</p><div class="meter"><i style="left:' + sc + '%"></i></div><div class="k" style="display:flex;justify-content:space-between"><span>Fearful</span><span>Mood score ' + sc + "/100</span><span>Strong</span></div>" +
    '<div class="row" style="margin-top:10px"><button class="btn" onclick="palOpen()">🔍 Search any stock</button><button class="chip" onclick="go(\'Reversals\')">Turning stocks</button><button class="chip" onclick="go(\'My Analysis\')">My plan</button></div></div>' +
    '<div class="idxg">' + cards + "</div>" +
    '<div class="card grid"><div><div class="k">Advancing</div><div class="v up">' + up + '</div></div><div><div class="k">Declining</div><div class="v dn">' + dn + '</div></div><div><div class="k">Above 200-day avg</div><div class="v">' + f(a2) + '%</div></div><div><div class="k">India VIX</div><div class="v">' + f(vix, 1) + '</div><div class="k">' + vn[0] + "</div></div></div>" +
    mine + dueC + (typeof market === "function" ? market() : "") +
    '<div class="card"><h3>Sector heatmap <span class="k">today, average move</span></h3><div class="heatg">' + (tiles || '<div class="sk" style="height:80px"></div>') + '</div><p class="d">Tap a sector to see its stocks.</p></div>' +
    '<div class="two"><div class="card"><h3>Top gainers</h3>' + (mv(srt.slice(0, 5)) || '<p class="d">Waiting for data…</p>') + '</div><div class="card"><h3>Top losers</h3>' + (mv(srt.slice(-5).reverse()) || '<p class="d">Waiting for data…</p>') + "</div></div>" +
    '<div class="card"><h3>Signal radar</h3><div class="row">' + sigs + '</div><p class="d">Rule-based screens. They surface candidates for research and fail often.</p></div>' +
    '<p class="d" style="text-align:center">' + (D.updated ? "Fundamentals updated " + new Date(D.updated).toLocaleString("en-IN") + " · " : "") + "Prices about 15 minutes delayed. Shortcut: press / or Ctrl+K to search.</p>";
}

// ---------- 7. Look and feel ----------
document.head.insertAdjacentHTML("beforeend", "<style>" + [
  ":root[data-theme=light]{--bg:#f3f5f8;--card:#fff;--tx:#14181f;--mu:#667085;--bd:#e3e6ec;--ac:#0b6b5c;--up:#0a7d3b;--dn:#c0392b;--wn:#b7791f}",
  ":root[data-theme=dark]{--bg:#0d1117;--card:#161b22;--tx:#e8ecf2;--mu:#93a0b3;--bd:#2a323d;--ac:#3fc1a8;--up:#47c47a;--dn:#ef6b5b;--wn:#e0a847}",
  "html{scroll-behavior:smooth;-webkit-tap-highlight-color:transparent}body{padding-bottom:env(safe-area-inset-bottom)}",
  "header{position:relative;padding-right:110px}h1{font-weight:800;letter-spacing:-.5px}h1{background:linear-gradient(90deg,var(--ac),#4a90e2);-webkit-background-clip:text;background-clip:text;color:transparent}h1 span{color:var(--tx);-webkit-text-fill-color:var(--tx)}",
  "#tools{position:absolute;right:16px;top:12px;display:flex;gap:6px}#tools button{width:38px;height:38px;border-radius:50%;border:1px solid var(--bd);background:var(--card);color:var(--tx);font-size:16px;cursor:pointer}",
  ".warn{padding:5px 10px;font-size:11px}",
  "nav#nav{backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);background:color-mix(in srgb,var(--bg) 85%,transparent)}nav#nav button{display:flex;align-items:center;gap:6px;border-radius:10px;border-bottom:2px solid transparent;padding:8px 12px;transition:background .15s}nav#nav button i{font-style:normal}nav#nav button:hover{background:var(--card)}nav#nav button.on{background:var(--card);border-bottom-color:var(--ac)}",
  ".card{border-radius:14px;box-shadow:0 1px 3px #0000000f;transition:box-shadow .2s,transform .2s}",
  ".btn{transition:filter .15s,transform .05s}.btn:hover{filter:brightness(1.08)}.btn:active{transform:scale(.97)}.chip{transition:background .15s}.chip:hover{background:var(--bg)}",
  "button:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid var(--ac);outline-offset:2px}",
  "tr.r:hover,.mv:hover,.pi:hover{background:var(--bg)}",
  ".ov{animation:fade .15s}.sheet{animation:up .22s cubic-bezier(.2,.8,.2,1)}@keyframes fade{from{opacity:0}}@keyframes up{from{transform:translateY(40px);opacity:.4}}",
  ".sk{border-radius:12px;background:linear-gradient(90deg,var(--bd),transparent,var(--bd));background-size:200% 100%;animation:sh 1.2s infinite}@keyframes sh{to{background-position:-200% 0}}",
  ".idxg{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin-bottom:12px}.idxc{margin:0}.idxc .v{font-size:20px}.spk{width:100%;height:34px;margin:4px 0}",
  ".hero{background:linear-gradient(135deg,color-mix(in srgb,var(--ac) 12%,var(--card)),var(--card))}.meter{height:8px;border-radius:5px;background:linear-gradient(90deg,var(--dn),var(--wn),var(--up));position:relative;margin:4px 0}.meter i{position:absolute;top:-4px;width:4px;height:16px;border-radius:2px;background:var(--tx);transform:translateX(-2px)}",
  ".heatg{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:8px}.heat{border:0;border-radius:12px;padding:10px;text-align:left;cursor:pointer;font:inherit;display:flex;flex-direction:column;gap:2px;transition:transform .12s}.heat:hover{transform:translateY(-2px)}.heat span{font-size:18px;font-weight:700}.heat small{opacity:.85;font-size:11px}",
  ".two{display:grid;grid-template-columns:1fr 1fr;gap:12px}.two .card{margin:0 0 12px}.mv{display:flex;justify-content:space-between;gap:8px;padding:8px 6px;border-top:1px solid var(--bd);cursor:pointer;border-radius:6px}",
  ".tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:8px}.tile{border:1px solid var(--bd);background:var(--card);color:var(--tx);border-radius:12px;padding:14px 8px;font:inherit;cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:4px}.tile i{font-style:normal;font-size:22px}.tile.on{border-color:var(--ac);color:var(--ac)}",
  ".pal-bg{align-items:flex-start;padding-top:12vh}.pal{background:var(--card);border:1px solid var(--bd);border-radius:14px;width:min(620px,94vw);box-shadow:0 20px 60px #0007;overflow:hidden;animation:up .18s}.pal input{width:100%;border:0;border-bottom:1px solid var(--bd);border-radius:0;padding:16px;font-size:16px;background:transparent}#pr{max-height:50vh;overflow:auto}.pi{display:flex;gap:10px;align-items:center;padding:10px 16px;cursor:pointer}.pi span{color:var(--mu);font-size:12px;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.pi.on{background:var(--bg);box-shadow:inset 3px 0 var(--ac)}.palf{padding:8px 16px;font-size:11px;color:var(--mu);border-top:1px solid var(--bd)}",
  "#toasts{position:fixed;right:14px;bottom:18px;z-index:60;display:flex;flex-direction:column;gap:8px;pointer-events:none}.toast{background:var(--card);color:var(--tx);border:1px solid var(--bd);border-left:4px solid var(--ac);padding:10px 14px;border-radius:10px;box-shadow:0 8px 24px #0004;font-size:14px;animation:up .2s;transition:opacity .4s}.toast.warn{border-left-color:var(--wn)}.toast.bad{border-left-color:var(--dn)}.toast.out{opacity:0}",
  "@media(max-width:720px){header{padding-right:100px}main{padding-bottom:96px}.two{grid-template-columns:1fr}",
  "nav#nav{position:fixed;top:auto;bottom:0;left:0;right:0;max-width:none;margin:0;justify-content:space-around;padding:6px 6px calc(6px + env(safe-area-inset-bottom));border-top:1px solid var(--bd);border-bottom:0;z-index:30}",
  "nav#nav button{flex-direction:column;gap:0;font-size:11px;padding:4px 8px;flex:1;border-bottom:0;border-top:2px solid transparent}nav#nav button.on{border-top-color:var(--ac);border-bottom:0}nav#nav button i{font-size:19px}nav#nav button.x{display:none}#toasts{bottom:84px;left:12px;right:12px}}",
  "@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important;scroll-behavior:auto!important}}",
].join("\n") + "</style>");

// header tools
document.querySelector("header").insertAdjacentHTML("beforeend", '<div id="tools"><button title="Search (Ctrl+K)" onclick="palOpen()">🔍</button><button id="thb" title="Theme" onclick="cycleTheme()">🌓</button></div>');
applyTheme();

// ---------- 8. Start on Pulse (or the page named in the link) ----------
{
  const h = decodeURIComponent((location.hash || "").replace(/^#\/?/, ""));
  tab = TABS.includes(h) ? h : "Pulse"; MORE = false;
  nav(); render();
}

;
/* ---- v15.js ---- */
// v15 (Batch 2): storage safety, chart/Excel fallbacks, "Why this score" explainer with data freshness.

// ---------- 1. Browser storage never silently fills up ----------
(function () {
  const si = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) {
    try { return si.call(this, k, v); } catch (e) {
      if (this !== window.localStorage) throw e;
      // quota full: drop the oldest third of cached stock analyses, then retry once
      const ks = Object.keys(localStorage).filter((x) => x.startsWith("dl_s:")).map((x) => { let at = 0; try { at = JSON.parse(localStorage.getItem(x)).at || 0; } catch (_) {} return [x, at]; }).sort((a, b) => a[1] - b[1]);
      ks.slice(0, Math.max(3, Math.ceil(ks.length / 3))).forEach(([x]) => localStorage.removeItem(x));
      try { return si.call(this, k, v); } catch (_) { /* still full: skip quietly, data reloads from the server */ }
    }
  };
})();

// ---------- 2. Fallbacks when a CDN is blocked ----------
const draw0 = draw;
draw = async function () {
  try { await draw0(); } catch (e) {
    const el = $("cv"), s = C[CUR];
    if (el && s && !s.err && !el.firstChild) {
      el.style.height = "auto";
      el.innerHTML = '<p class="d">The interactive chart could not load on this network. Showing the built-in chart instead.</p>' + priceChart(s, trend(s)) + (s.hist.v ? volChart(s.hist) : "");
    }
  }
};
const onFile0 = onFile;
onFile = async function (i) { try { return await onFile0(i); } catch (e) { toast("Could not read that file. If it is Excel, save it as CSV and upload again.", "bad"); } };
const tpl0 = tpl;
tpl = async function () { try { await tpl0(); } catch (e) { toast("The Excel tool could not load. Check your connection and try again.", "bad"); } };

// ---------- 3. Why this score (plain language) + data freshness ----------
const FINSEC = /^(Banks|NBFC|Financials|Financial Services|Insurance)$/;
function why(s) {
  const sc = s.scores || {}, fin = FINSEC.test(s.sector || ""), na = "no data, counted as neutral";
  const one = (n, lo, ok) => (n == null ? na : n >= ok ? "good" : n >= lo ? "fair" : "weak");
  const P = [
    ["Quality", 0.3, sc.quality, [s.roe != null ? "ROE " + f(s.roe, 1) + "% (" + one(s.roe, 10, 15) + ")" : "ROE " + na, fin ? "Debt/Equity is ignored for banks and lenders" : s.de != null ? "Debt/Equity " + f(s.de, 2) + " (" + (s.de <= 0.5 ? "low" : s.de <= 1.5 ? "manageable" : "high") + ")" : "Debt " + na]],
    ["Growth", 0.3, sc.growth, [s.salesGrowth != null ? "Sales " + (s.salesGrowth >= 0 ? "+" : "") + f(s.salesGrowth, 1) + "% YoY (" + one(s.salesGrowth, 5, 12) + ")" : "Sales growth " + na, s.profitGrowth != null ? "Profit " + (s.profitGrowth >= 0 ? "+" : "") + f(s.profitGrowth, 1) + "% YoY (" + one(s.profitGrowth, 8, 15) + ")" : "Profit growth " + na]],
    ["Value", 0.2, sc.value, [s.pe != null && s.pe > 0 ? "PE " + f(s.pe, 1) + " (" + (s.pe < 20 ? "cheap to fair" : s.pe < 40 ? "fair to costly" : "costly") + ")" : "PE " + na + " or the company is loss-making"]],
    ["Momentum", 0.2, sc.momentum, [s.above200 ? "Above 200-day average (long-term trend up)" : "Below 200-day average (long-term trend down)", "RSI " + f(s.rsi) + (s.rsi >= 70 ? " (overheated)" : s.rsi <= 30 ? " (washed out)" : " (normal)"), s.relStrength != null ? (s.relStrength >= 0 ? "Beating" : "Trailing") + " Nifty by " + f(Math.abs(s.relStrength), 1) + " points over 6 months" : "Versus Nifty " + na, "Price is " + f(Math.abs(s.fromHigh), 0) + "% below its 52-week high"]],
  ];
  const rows = s.partial ? P.filter((p) => p[0] == "Momentum") : P;
  const have = [s.roe, s.de, s.salesGrowth, s.profitGrowth, s.pe].filter((x) => x != null).length;
  const ranked = rows.filter((p) => p[2] != null).sort((a, b) => b[2] - a[2]), top = ranked[0], low = ranked[ranked.length - 1];
  const col = (v) => (v >= 65 ? "--up" : v >= 45 ? "--wn" : "--dn");
  const asof = [
    s.partial ? "Technicals only: this stock has no results data, so the total equals its Momentum score." : "Results updated " + (D.updated ? new Date(D.updated).toLocaleDateString("en-IN") : "live from Yahoo Finance") + ".",
    LIVE ? (isOpen() ? "Price is live, about 15 minutes delayed." : "Price is the last close.") : "Price is from the last saved update.",
    "Data coverage " + (s.partial ? "price only" : have + " of 5 key numbers") + (have < 4 && !s.partial ? ": a low-coverage score is less reliable." : "."),
  ];
  return '<div class="card"><h3>Why this score? <span class="tag s">' + (sc.total == null ? "–" : sc.total) + "/100</span></h3>" +
    (top && low && top !== low ? '<p style="margin:0 0 8px">Strongest: <b class="up">' + top[0] + " (" + top[2] + ")</b>. Weakest: <b class=\"dn\">" + low[0] + " (" + low[2] + ")</b>.</p>" : "") +
    rows.map((p) => '<div style="margin:8px 0"><div class="wrow"><b>' + p[0] + "</b><span class=\"k\">" + (s.partial ? "100%" : f(p[1] * 100) + "% weight") + " · " + (p[2] == null ? "–" : p[2]) + '/100</span></div><div class="wbar"><i style="width:' + (p[2] || 0) + "%;background:var(" + col(p[2] || 0) + ')"></i></div><div class="k">' + p[3].map(esc).join(" · ") + "</div></div>").join("") +
    '<p class="d" style="margin-top:8px">' + asof.join(" ") + " Scores are rules of thumb, not predictions.</p></div>";
}
const sheet1 = sheet;
sheet = (s) => {
  const h = sheet1(s), m = '<div class="card"><h3>Price, trend and outlook</h3>';
  return h.includes(m) ? h.replace(m, () => why(s) + m) : h + why(s);
};
document.head.insertAdjacentHTML("beforeend", "<style>.wrow{display:flex;justify-content:space-between;gap:8px}.wbar{height:8px;border-radius:5px;background:var(--bd);overflow:hidden;margin:3px 0}.wbar i{display:block;height:100%;border-radius:5px;transition:width .4s}</style>");

;
/* ---- v16.js ---- */
// v16: full-page stock view with one clear call per time frame, candle chart and pivot points.
const SP={sym:"",tf:"D",on:{pivot:1,plan:1,avg:1,zone:0},y:0};
const rs=v=>"₹"+f(v,1);

function calls(a,own){const p=a.plan.bull,d=a.ctx.dirs,sell=/[AB]/.test(a.rev.bear.grade||""),W=a.tf.W,M=a.tf.M,w10=W.ma[0].v;
 const S=sell?[own?"Reduce":"Avoid",`A downward turn is showing. ${own?"Exit":"Stay out"} below ${rs(p.stop)}.`]
 :p.triggered&&d.D>=0&&p.rr>=1.5?["Buy",`Breakout is on. Stop ${rs(p.stop)}, first target ${rs(p.t1)}.`]
 :[own?"Hold, don’t add":"Wait",`${d.D<0?"Daily trend is down. ":""}Buy only after a daily close above ${rs(p.trigger)}.${own?` Exit below ${rs(p.stop)}.`:""}`];
 const Md=d.W>0?[own?"Hold":"Buy on dips",`Weekly trend is up. Dips towards ${rs(w10)} are the better entry.`]
 :d.W<0?[own?(sell?"Reduce":"Hold, don’t add"):"Avoid for now",`Weekly trend is down. Wait for a weekly close above ${rs(w10)}.`]
 :["Wait",`No clear weekly trend. Watch ${rs(w10)}.`];
 const L=M.insufficient?["Too new","Not enough monthly history for a long-term view."]
 :d.M>0?(d.W>=0?[own?"Hold / add":"Accumulate","Long-term trend is up. Build in parts, not all at once."]:["Hold","Long-term trend is up but weekly is weak. Add after weekly recovers."])
 :d.M<0?[own?"Don’t average down":"Avoid for now",`Monthly chart is weak. ${own?`Review your reason to hold if it closes below ${rs(a.ctx.stopWide)}.`:"Wait for the monthly trend to repair."}`]
 :["Watch","Monthly chart is undecided."];
 return[["Short term","days to 4 weeks",S],["Medium term","1 to 6 months",Md],["Long term","1 year or more",L]]}

// Classic floor pivots from the last completed week (daily chart), month (weekly) or year (monthly)
function pivots(a,tf){const s=a.tf[tf==="M"?"M":"D"].series;if(!s)return null;
 const ist=t=>new Date(t*1000+198e5),key=d=>tf==="D"?Math.floor((d/864e5+3)/7):tf==="W"?d.getUTCFullYear()*12+d.getUTCMonth():d.getUTCFullYear();
 const now=ist(Date.now()/1000);let cur=key(now);if(tf==="D"&&(now.getUTCDay()===6||now.getUTCDay()===0||(now.getUTCDay()===5&&now.getUTCHours()>=16)))cur++;
 const k=s.t.map(t=>key(ist(t))),prev=Math.max(...k.filter(x=>x<cur)),ix=k.map((x,i)=>x===prev?i:-1).filter(i=>i>=0);if(!ix.length)return null;
 const H=Math.max(...ix.map(i=>s.h[i])),L=Math.min(...ix.map(i=>s.l[i])),C=s.c[ix.at(-1)],P=(H+L+C)/3;
 return{from:{D:"last week",W:"last month",M:"last year"}[tf],L:[["R2",P+H-L],["R1",2*P-L],["Pivot",P],["S1",2*P-H],["S2",P-H+L]]}}

function chartSVG(a,tf,width){const s=a.tf[tf].series;if(!s)return'<p class="d">Not enough history for this chart.</p>';
 const n=Math.min(s.c.length,width<500?60:110),o=s.c.length-n,W=width,H=420,R=78,PH=330,cut=x=>x.slice(o);
 const h=cut(s.h),l=cut(s.l),c=cut(s.c),op=cut(s.o),v=cut(s.v),t=cut(s.t),last=c[n-1],lines=[];
 const pv=pivots(a,tf),p=a.plan.bull,lv=a.tf[tf].lev;
 if(SP.on.pivot&&pv)pv.L.forEach(([k,y])=>lines.push([y,k,"var(--wn)","5 4"]));
 if(SP.on.plan)lines.push([p.trigger,"Buy","var(--up)",""],[p.stop,"Stop","var(--dn)",""],[p.t1,"Target","var(--ac)",""]);
 if(SP.on.zone)lv.sup.concat(lv.res).forEach(x=>lines.push([x.p,x.p<last?"Support":"Resist","var(--mu)","2 3"]));
 let lo=Math.min(...l),hi=Math.max(...h);const span=hi-lo||1,seen=lines.filter(x=>x[0]>lo-span*.35&&x[0]<hi+span*.35);
 lo=Math.min(lo,...seen.map(x=>x[0]));hi=Math.max(hi,...seen.map(x=>x[0]));
 const X=i=>4+(i+.5)*(W-R-8)/n,Y=q=>10+(hi-q)/(hi-lo||1)*(PH-20),bw=Math.max(1.5,(W-R-8)/n*.65),vm=Math.max(...v)||1;
 let g=c.map((q,i)=>{const col=q>=op[i]?"var(--up)":"var(--dn)";return`<path d="M${X(i)} ${Y(h[i])}V${Y(l[i])}" stroke="${col}"/><rect x="${X(i)-bw/2}" y="${Y(Math.max(q,op[i]))}" width="${bw}" height="${Math.max(1,Math.abs(Y(q)-Y(op[i])))}" fill="${col}"/><rect x="${X(i)-bw/2}" y="${H-18-v[i]/vm*60}" width="${bw}" height="${v[i]/vm*60}" fill="${col}" opacity=".4"/>`}).join("");
 if(SP.on.avg)s.ma.forEach((m,j)=>{const pts=cut(m).map((q,i)=>q!=null&&q>=lo&&q<=hi?X(i)+","+Y(q):null).filter(Boolean).join(" ");g+=`<polyline points="${pts}" fill="none" stroke="${["#3b82f6","#a855f7","#8b8f98"][j]}" stroke-width="1.5"/>`});
 const sw=Engine._t.swings(h,l,5),mark=(a,up)=>a.slice(-4).map(x=>`<text x="${X(x.i)}" y="${Y(x.p)+(up?-5:13)}" text-anchor="middle" font-size="10" fill="var(--tx)">${up?"▼":"▲"} ${f(x.p)}</text>`).join("");
 g+=mark(sw.hi,1)+mark(sw.lo,0);
 let py=-20;seen.sort((a,b)=>b[0]-a[0]).forEach(([q,k,col,dash])=>{py=Math.max(Y(q)+3,py+11);g+=`<path d="M0 ${Y(q)}H${W-R}" stroke="${col}" stroke-dasharray="${dash}" fill="none"/><text x="${W-R+3}" y="${py}" font-size="10" fill="${col}">${k} ${f(q)}</text>`});
 const dt=i=>new Date(t[i]*1000).toLocaleDateString("en-IN",{day:"2-digit",month:"short",year:"2-digit"});
 g+=[0,n>>1,n-1].map((i,j)=>`<text x="${X(i)}" y="${H-4}" font-size="10" fill="var(--mu)" text-anchor="${["start","middle","end"][j]}">${dt(i)}</text>`).join("");
 SP.tip=x=>{const i=Math.max(0,Math.min(n-1,Math.floor((x-4)/((W-R-8)/n))));return`${dt(i)}: open ${f(op[i],1)}, high ${f(h[i],1)}, low ${f(l[i],1)}, close ${f(c[i],1)}`};
 return`<svg width="${W}" height="${H}" role="img" aria-label="Candle chart" onpointermove="$('sptip').textContent=SP.tip(event.offsetX)" onpointerdown="$('sptip').textContent=SP.tip(event.offsetX)">${g}</svg>`}

function spChart(){const a=DP[SP.sym],el=$("spc");if(!el||!a||a.err)return;
 const chip=(on,fn,t)=>`<button class="chip ${on?"on":""}" onclick="${fn}">${t}</button>`,pv=pivots(a,SP.tf);
 el.innerHTML=`<div class="row">${["D","W","M"].map(m=>chip(SP.tf===m,`SP.tf='${m}';spChart()`,Engine.TFN[m])).join("")}</div><div class="row" style="margin-top:6px">${[["pivot","Pivots"],["plan","Buy / stop / target"],["avg","Averages"],["zone","Support / resistance"]].map(([k,t])=>chip(SP.on[k],`SP.on.${k}^=1;spChart()`,t)).join("")}</div><p class="k" id="sptip">Tap a candle for its prices. ▲▼ mark swing lows and highs.</p><div id="spsvg"></div>`+
 (pv?`<p class="k">Pivot points from ${pv.from}</p><div class="sppv">${pv.L.map(([k,v])=>`<div><span class="k">${k}</span><b>${f(v,1)}</b></div>`).join("")}</div><p class="d">Price is ${a.price>=pv.L[2][1]?"above the pivot: buyers have the edge. R1 and R2 are the next hurdles.":"below the pivot: sellers have the edge. S1 and S2 are the next supports."}</p>`:"");
 $("spsvg").innerHTML=chartSVG(a,SP.tf,Math.max(300,$("spsvg").clientWidth))}

function spDraw(){const el=$("sp");if(!el)return;const k=SP.sym,a=deep(k),top=`<button class="btn" onclick="history.back()">‹ Back</button>`;
 if(!a||a.err){el.innerHTML=`<div class="spin">${top}<p class="d">${a?"No analysis for "+esc(k)+". It may have too little price history, or the data source is busy. Go back and try again in a minute.":"Loading "+esc(k)+"…"}</p></div>`;if(!a)setTimeout(spDraw,500);return}
 const own=H.some(h=>h.s===k),s=get(k),tone=t=>/Buy|Accum|add$|^Hold$/.test(t)&&!/don/.test(t)?"up":/Avoid|Reduce|average/.test(t)?"dn":"";
 el.innerHTML=`<div class="spin">${top}<h2>${esc(k)} ${rs(a.price)} ${pc(a.chg1d)}</h2><p class="k">${esc(a.name)}${own?" · You own this":""}. Prices up to ${new Date(a.asOf*1000).toLocaleDateString("en-IN")}, delayed about 15 minutes or more.</p>
 <div class="spcalls">${calls(a,own).map(([n,w,[c,why]])=>`<div class="card"><span class="k">${n}, ${w}</span><h3 class="${tone(c)}">${c}</h3><p>${why}</p></div>`).join("")}</div>
 <div class="card" id="spc"></div>
 ${s?`<div class="card"><span class="k">${facts(s)}</span><br><button class="chip" onclick="openS0('${esc(k)}')">Results and fundamentals</button></div>`:""}
 <details class="card"><summary>Full written analysis</summary>${report(k)}</details>
 <p class="d">These calls are fixed rules applied to price and volume. They are not predictions or investment advice, and many setups fail.</p></div>`;
 spChart()}

function openStock(k){if(!$("sp")){const d=document.createElement("div");d.id="sp";document.body.appendChild(d);history.pushState({sp:1},"","#"+encodeURIComponent(k))}
 SP.sym=k;SP.tf="D";document.body.style.overflow="hidden";spDraw();$("sp").scrollTop=0}
addEventListener("popstate",()=>{$("sp")?.remove();$("modal").innerHTML="";document.body.style.overflow=""});
const openS0=openS;openS=openStock;
document.head.insertAdjacentHTML("beforeend","<style>#sp{position:fixed;inset:0;z-index:40;background:var(--bg);overflow:auto}.spin{max-width:1000px;margin:auto;padding:calc(12px + env(safe-area-inset-top)) 14px 40px}.spcalls{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px}#spsvg svg{display:block;touch-action:pan-y}.sppv{display:grid;grid-template-columns:repeat(5,1fr);text-align:center}.sppv b{display:block}#modal .ov{z-index:50}</style>");

;
/* ---- v17.js ---- */
// v17: long-term portfolio plan (reason, price, quantity) and next-day plan with global cues.
H.forEach(h=>h.s=h.s.replace(/-E$/,""));
const isFund=s=>/ETF|BEES|NIF|MID150|SML250|NEXT50|LIQUID|DEFENCE$/.test(s);
const MA={v:"plan",g:null,gift:""};
const half=v=>(Math.round(v*20)/20).toFixed(2);
function dayPivot(a){const s=a.tf.D.series;let i=s.c.length-1;const ist=t=>new Date(t*1000+198e5),n=ist(Date.now()/1000);
 if(ist(s.t[i]).toDateString()===n.toDateString()&&n.getUTCHours()*60+n.getUTCMinutes()<935)i--;
 const h=s.h[i],l=s.l[i],P=(h+l+s.c[i])/3;return{t:s.t[i],P,R1:2*P-l,S1:2*P-h,R2:P+h-l,S2:P-h+l}}

function ltPlan(){const lots={};for(const x of H){const o=lots[x.s]||={s:x.s,q:0,c:0};o.q+=x.q;o.c+=x.q*x.a}
 const all=Object.values(lots).map(h=>({h,s:get(h.s)||need(h.s),a:deep(h.s)}));
 if(all.some(x=>x.a===null||x.s===null))return null;
 const L=all.filter(x=>x.s&&!x.s.err&&x.a&&!x.a.err),total=L.reduce((t,x)=>t+(x.val=x.h.q*x.s.price),0),sec={},hard=Math.max(Math.max(CAP,10)*1.2,150/(all.length||1));
 L.forEach(x=>{x.w=x.val/total*100;sec[x.s.sector]=(sec[x.s.sector]||0)+x.w});
 for(const x of L){const{s,a,h}=x,p=a.price,d=a.ctx.dirs,sc=s.partial?null:s.scores.total,red=s.signals?.includes("red_flag"),etf=isFund(h.s),cap=etf?10:tier(s,a)[1]||4,pv=dayPivot(a),w10=a.tf.W.ma[0].v;
  Object.assign(x,{act:"HOLD",q:0,cap,pv,why:[`Monthly: ${a.ctx.labels.M}. Weekly: ${a.ctx.labels.W}. ${sc==null?"No results data.":`Company score ${sc}/100.`} Weight ${f(x.w,1)}%.`],how:`Review if it closes the week below ${rs(a.ctx.stopWide)}.`});
  const trim=(q,why)=>{x.act="TRIM";x.q=Math.min(h.q,q);x.why.push(why);x.at=Math.max(p,pv.R1);x.how=`Sell on a bounce, limit near ${rs(x.at)}. If it closes below ${rs(a.ctx.stopWide)} first, do not wait for the bounce.`};
  if(etf)x.why.push("Fund holding: company rules do not apply. Hold as part of your asset mix.");
  else if(red&&d.M<0&&d.W<0){trim(h.q,"Results warning with monthly and weekly downtrends: the long-term case looks broken.");x.act="EXIT"}
  else if(x.w>hard)trim(Math.ceil((x.w-hard)/100*total/p),`One stock is over ${f(hard)}% of the portfolio, which is too much risk in one place.`);
  else if(sc!=null&&sc<40&&d.M<0&&d.W<0)trim(Math.floor(h.q/3),"Weak company score and downtrends on both long charts. Cut a third.");
  else if(d.M<0)x.why.push("Monthly chart is weak. Keep it, but do not average down.");
  else if(x.w>cap)x.why.push(`Already above its ${cap}% size. No need to sell; just do not add.`);
  else if(d.W>=0&&sc>=55&&!red&&(s.sector==="Other"||sec[s.sector]<30)){const q=Math.floor((cap-x.w)/100*total/p);
   if(q>=3){x.act="ADD";x.q=q;x.at=Math.min(p,pv.S1);const n=Math.floor(q/3);x.why.push("Healthy company score, trends not against you, and room to grow.");x.how=`Buy ${q-2*n} near ${rs(x.at)}, ${n} near ${rs(Math.min(w10,pv.S2))}, ${n} after a daily close above ${rs(a.plan.bull.trigger)}.`;x.first=q-2*n}}}
 return{L:L.sort((a,b)=>b.w-a.w),total,sec,lots,miss:all.filter(x=>!L.includes(x)).map(x=>x.h.s)}}

let stockBtn=k=>`<button class="chip" data-s="${esc(k)}" onclick="openStock(this.dataset.s)">Chart and analysis</button>`;
let actCard=x=>`<div class="card"><b>${esc(x.h.s)}</b> <span class="tag ${/EXIT|TRIM/.test(x.act)?"b":"s"}">${x.act}${x.q?" "+x.q:""}</span> ${rs(x.a.price)}<p>${esc(x.why.join(" "))}</p><p><b>${x.how}</b></p>${stockBtn(x.h.s)}</div>`;

function planView(P){const{L,total,sec,lots}=P,sum=k=>L.filter(x=>k.test(x.act)).reduce((t,x)=>t+x.q*x.a.price,0);
 const ideas=D.stocks.filter(s=>!lots[s.symbol]&&!s.partial&&s.above200&&s.scores.total>=65&&!s.signals.includes("red_flag")&&(sec[s.sector]||0)<20&&good(s)).sort((a,b)=>b.scores.total-a.scores.total).filter((s,i,r)=>r.findIndex(y=>y.sector===s.sector)===i).slice(0,3);
 const group=(t,r)=>`<h3>${t} (${r.length})</h3>${r.map(actCard).join("")||'<p class="d">None right now.</p>'}`;
 return`<div class="card"><b>Value ₹${f(total)}</b><p>Sell or trim: ₹${f(sum(/TRIM|EXIT/))}. Add: ₹${f(sum(/ADD/))} (needs that much cash). Everything else: hold.</p></div>
 ${group("Sell or trim",L.filter(x=>/TRIM|EXIT/.test(x.act)))}${group("Add to what you own",L.filter(x=>x.act==="ADD"))}
 <h3>New names to study</h3>${ideas.map(s=>{const a=deep(s.symbol);if(!a||a.err)return`<p class="d">${esc(s.symbol)}: ${a?"no chart data":"loading…"}</p>`;const at=Math.min(a.price,dayPivot(a).S1),q=Math.floor(total*.04/at);return`<div class="card"><b>${esc(s.symbol)}</b> ${esc(s.sector)}, score ${s.scores.total}<p>Up to ${q} shares (about 4%), in three parts. First ${Math.ceil(q/3)} near ${rs(at)}.</p>${stockBtn(s.symbol)}</div>`}).join("")||'<p class="d">No stock passes the filter right now.</p>'}
 ${group("Hold",L.filter(x=>x.act==="HOLD"))}`}

function dayView(P){if(MA.g===null){MA.g=0;fetch("/api/global").then(r=>r.json()).then(x=>{MA.g=x.items||[];render()}).catch(()=>{MA.g=[];render()})}
 const g=MA.g||[],ni=g.find(x=>x.n==="Nifty 50"),vix=g.find(x=>x.n==="India VIX");
 const gap=MA.gift&&ni?(MA.gift/ni.p-1)*100:null;
 let score=0;g.forEach(x=>{if(/S&P|Nasdaq|Nikkei|Hang/.test(x.n))score+=x.c>.5?1:x.c<-.5?-1:0;if(x.n==="Brent crude")score+=x.c>2?-1:x.c<-2?1:0});
 if(vix?.p>18)score--;if(gap!=null)score+=gap>.5?2:gap<-.5?-2:0;
 const mood=!g.length?"Global data not loaded":score>=2?"Positive: do not chase a gap up; keep buy limits where they are":score<=-2?"Negative: buy only at the lower level, and wait 30 minutes after open":"Mixed: follow your levels, no hurry";
 const focus=P.L.filter(x=>x.act!=="HOLD"||x.a.price<x.a.ctx.stopWide*1.03);
 return`<div class="card"><h3>${mood}</h3><div class="sppv">${g.map(x=>`<div><span class="k">${x.n}</span><b>${f(x.p,x.p<200?2:0)}</b>${pc(x.c)}<span class="k">${x.d}</span></div>`).join("")}</div>
 <label>GIFT Nifty now (type it from NSE IX or your broker)<input type="number" value="${MA.gift}" onchange="MA.gift=+this.value||'';render()"></label>${gap!=null?`<p>About ${f(gap,2)}% from the last Nifty value. It is a futures price, so ignore small differences.</p>`:""}</div>
 <h3>Orders and alerts for the next session</h3>${focus.map(x=>{const v=x.pv,o=x.act==="ADD"?`Limit BUY ${x.first} at ${rs(+half(x.at))}. Cancel if it opens below ${rs(v.S2)}.`:/TRIM|EXIT/.test(x.act)?`Limit SELL ${x.q} at ${rs(+half(x.at))}.`:`No order. It is near your review level ${rs(x.a.ctx.stopWide)}: set an alert.`;return`<div class="card"><b>${esc(x.h.s)}</b><p><b>${o}</b></p><p class="k">S2 ${f(v.S2,1)}, S1 ${f(v.S1,1)}, pivot ${f(v.P,1)}, R1 ${f(v.R1,1)}, R2 ${f(v.R2,1)} (from ${new Date(v.t*1000).toLocaleDateString("en-IN")} candle)</p>${stockBtn(x.h.s)}</div>`}).join("")||'<div class="card">Nothing needs an order. Holding is the plan.</div>'}
 <div class="card"><h3>How to read pivots</h3><p>Open above the pivot and holding: buyers lead, R1 is the first hurdle. Open below it: sellers lead, S1 is the first support. A gap beyond R2 or S2 often swings back or runs hard, so wait 15 to 30 minutes.</p><p>Pre-open orders go in from 9:00 to about 9:08. Use limit orders, not market orders. Check company news and result dates first.</p></div>`}

myTab=function(){if(!H.length)return'<div class="card">Import your holdings in the Portfolio tab first.</div>';
 const P=ltPlan();if(!P)return'<div class="card">Analysing your holdings…</div>';
 const chip=(k,t)=>`<button class="chip ${MA.v===k?"on":""}" onclick="MA.v='${k}';render()">${t}</button>`;
 return`<div class="row">${chip("plan","Long-term plan")}${chip("day","Next-day plan")}</div>${P.miss.length?`<p class="wn">No data for: ${P.miss.map(esc).join(", ")}</p>`:""}${(MA.v==="day"?dayView:planView)(P)}`};
render();

;
/* ---- v18.js ---- */
// v18: world markets on the dashboard, daily/weekly/monthly review, recovery ideas.
const GM={at:0};
function loadGlobal(){if(Date.now()-GM.at<3e5)return;GM.at=Date.now();fetch("/api/global").then(r=>r.json()).then(x=>{MA.g=x.items||[];render()}).catch(()=>{GM.at=0})}
const isLive=x=>x.at&&Date.now()/1000-x.at<1800;
const weakWorld=()=>(MA.g||[]).filter(x=>/S&P|Nasdaq|Nikkei|Hang|FTSE|DAX/.test(x.n)&&x.c<-.5).length>=3;

function worldCard(){loadGlobal();const g=MA.g||[];if(!g.length)return'<div class="card"><h3>World markets</h3><p class="d">Loading…</p></div>';
 const row=x=>`<div class="wm"><b>${x.n}</b><span>${f(x.p,x.p<200?2:0)}</span>${pc(x.c)}<span class="k">${x.d}</span></div>`;
 const open=g.filter(isLive),shut=g.filter(x=>!isLive(x));
 return`<div class="card"><h3>World markets</h3><p class="k">Trading now (${open.length})</p>${open.map(row).join("")||'<p class="d">Nothing is trading.</p>'}<p class="k">Closed (${shut.length})</p>${shut.map(row).join("")}</div>`}
const pulse0=pulse;pulse=()=>worldCard()+pulse0();

const ret=(a,n)=>{const c=a?.tf?.D.series?.c;return c&&c.length>n?(c.at(-1)/c.at(-1-n)-1)*100:null};
const nifty=()=>{const a=deep("NIFTYBEES");return a&&!a.err?a:null};
const slow=()=>nifty()?.ctx.dirs.W<0||weakWorld();

function verdict(x){const{a,s,h}=x,p=a.price,gain=(x.val/h.c-1)*100,rsi=a.tf.D.rsi,m=ret(a,21),nm=ret(nifty(),21),lag=m!=null&&nm!=null&&m<nm-3,bull=a.rev.bull.grade,t=a.plan.bull,good=!s.partial&&s.scores.total>=55&&!s.signals.includes("red_flag");
 if(/TRIM|EXIT/.test(x.act))return[x.act+" "+x.q,x.how,lag];
 if(isFund(h.s))return["Hold","Fund holding: judge it by your asset mix, not by company rules.",lag];
 const R=a.tf.W.lev.res[0]?.p;
 if(gain>=20&&(rsi>=70||(R&&p>=R*.97))){const q=Math.floor(h.q/4);if(q)return["Book part: "+q,`Up ${f(gain)}% and stretched or near resistance. Selling a quarter near ${rs(p)} locks some profit. Check tax first.`,lag]}
 if((lag||gain<0)&&bull&&good&&x.w<x.cap){const q=Math.floor(Math.min((x.cap-x.w)/100*x.total,x.total*.03)/t.trigger/(slow()?2:1));
  if(q)return["Possible bottom",`Buy ${q} only after a daily close above ${rs(t.trigger)}. Cancel the idea below ${rs(t.stop)}.`,lag]}
 if(lag||gain<-10)return["Wait",good?`No confirmed turn yet. Do not average down; look again above ${rs(t.trigger)}.`:`Weak or unknown company score. Do not add. Review below ${rs(a.ctx.stopWide)}.`,lag];
 if(x.act==="ADD")return["Add "+x.q,x.how,lag];
 return["Hold",`Review below ${rs(a.ctx.stopWide)}.`,lag]}

function reviewView(P){const n=nifty(),cell=(t,v)=>`<div><span class="k">${t}</span><b class="${v>=0?"up":"dn"}">${v==null?"–":f(v,1)+"%"}</b></div>`;
 const port=k=>{const r=P.L.map(x=>[ret(x.a,k),x.val]).filter(y=>y[0]!=null),w=r.reduce((t,y)=>t+y[1],0);return w?r.reduce((t,y)=>t+y[0]*y[1],0)/w:null};
 const three=fn=>`<div class="g3">${cell("Day",fn(1))}${cell("Week",fn(5))}${cell("Month",fn(21))}</div>`;
 const rows=P.L.map(x=>{x.total=P.total;return[x,verdict(x)]}).sort((a,b)=>(ret(a[0].a,21)??0)-(ret(b[0].a,21)??0));
 return`<div class="card"><b>Your holdings</b>${three(port)}<b>Nifty ETF</b>${three(k=>ret(n,k))}<p class="d">Uses today’s quantities. Weakest month first.${slow()?" Market or world cues are weak, so new buy sizes are halved.":""}</p></div>`+
 rows.map(([x,[v,why,lag]])=>`<div class="card"><b>${esc(x.h.s)}</b> <span class="tag ${/EXIT|TRIM|Wait/.test(v)?"b":"s"}">${v}</span>${lag?' <span class="tag b">Lagging Nifty</span>':""}${three(k=>ret(x.a,k))}<p>${why}</p>${stockBtn(x.h.s)}</div>`).join("")}

function ideaView(P){if(SCAN===null){SCAN=0;fetch("reversals.json").then(r=>r.json()).then(x=>{SCAN=x;render()}).catch(()=>{SCAN={}})}
 const info=new Map(D.stocks.map(s=>[s.symbol,s]));
 const c=(SCAN?.rows||[]).filter(r=>r.side==="bull"&&!P.lots[r.s]&&r.to>=5&&info.get(r.s)?.scores.total>=55&&!info.get(r.s).signals.includes("red_flag")).sort((a,b)=>b.sc-a.sc).slice(0,12);
 const cards=c.map(r=>{const a=deep(r.s);if(!a||a.err)return"";const t=a.plan.bull;if(!a.rev.bull.grade||t.rr<1.5)return"";
  const q=Math.floor(Math.min(P.total*.01/(t.trigger-t.stop),P.total*.05/t.trigger)/(slow()?2:1));if(q<1)return"";
  return`<div class="card"><b>${esc(r.s)}</b> score ${info.get(r.s).scores.total}, setup ${a.rev.bull.grade}<p><b>Buy ${q} (about ₹${f(q*t.trigger)}) ${t.triggered?"near":"after a daily close above"} ${rs(t.trigger)}. Stop ${rs(t.stop)}.</b></p><p>Short term: sell half at ${rs(t.t1)} and move the stop to your buy price.<br>Medium term: hold the rest for ${rs(t.t2)}.</p>${stockBtn(r.s)}</div>`}).filter(Boolean).slice(0,5);
 return`<div class="card"><p>Recovery ideas you don’t own. Each risks about 1% of your portfolio or less if the stop fills; a gap down can lose more.</p><p class="d">In your own backtest these setups have not beaten average picks, so keep this money small.</p></div>${cards.join("")||'<p class="d">Nothing passes right now, or charts are still loading. Staying in cash is fine.</p>'}`}

myTab=function(){if(!H.length)return'<div class="card">Import your holdings in the Portfolio tab first.</div>';
 loadGlobal();const P=ltPlan();if(!P)return'<div class="card">Analysing your holdings…</div>';
 const V={plan:["Long-term plan",planView],review:["Day / week / month",reviewView],ideas:["Recovery ideas",ideaView],day:["Next-day plan",dayView]};
 return`<div class="row">${Object.entries(V).map(([k,[t]])=>`<button class="chip ${MA.v===k?"on":""}" onclick="MA.v='${k}';render()">${t}</button>`).join("")}</div>${P.miss.length?`<p class="wn">No data for: ${P.miss.map(esc).join(", ")}</p>`:""}${V[MA.v][1](P)}`};
document.head.insertAdjacentHTML("beforeend","<style>.wm{display:grid;grid-template-columns:2fr 1.2fr 1fr .8fr;gap:6px;padding:3px 0}.g3{display:grid;grid-template-columns:repeat(3,1fr);margin:4px 0}.g3 b{display:block}</style>");
setInterval(()=>{if(!document.hidden&&(tab==="Pulse"||tab==="My Analysis"))loadGlobal()},6e4);
render();

;
/* ---- v19.js ---- */
// v19: pre-trade checklist, portfolio risk check, and a track record of the app's own calls.
let CALD=null;
setTimeout(()=>fetch("calendar.json").then(r=>r.json()).then(x=>{CALD=new Map(x.map(e=>[e.s,e.d]))}).catch(()=>{}),2500);

function checklist(k){const a=DP[k];if(!a||a.err)return"";const s=get(k),t=a.plan.bull,d=a.ctx.dirs,rd=CALD?.get(k),days=rd?Math.ceil((new Date(rd)-Date.now())/864e5):null;
 const own=H.filter(h=>h.s===k).reduce((n,h)=>n+h.q,0)*a.price,total=H.reduce((n,h)=>n+h.q*(DP[h.s]?.price||get(h.s)?.price||h.a),0);
 const C=[["Company score 55 or more, no results warning",s&&!s.partial?s.scores.total>=55&&!s.signals.includes("red_flag"):null],
 ["Monthly trend not down",a.tf.M.insufficient?null:d.M>=0],["Weekly trend not down",d.W>=0],["Price has reached the buy level "+rs(t.trigger),t.triggered],
 ["Possible gain at least 1.5 times the risk",t.rr>=1.5],["Nifty and world markets not weak",nifty()&&MA.g?.length?!slow():null],
 ["Room left in your portfolio for this stock",total?own/total*100<Math.max(CAP,10):null],["Traded enough (₹5 crore a day or more)",a.turnover>=5],
 ["No results due in the next 7 days",days==null||days<0?null:days>7]];
 const fail=C.filter(c=>c[1]===false).length,unk=C.filter(c=>c[1]==null).length;
 return`<div class="card"><h3>Before you buy: ${fail?fail+" not met":unk?"check "+unk+" unknown":"all checks met"}</h3>${C.map(([n,v])=>`<div><b class="${v?"up":v===false?"dn":""}">${v?"✓":v===false?"✗":"?"}</b> ${n}</div>`).join("")}<p class="d">${fail?"Waiting is the safer choice.":"Passing checks lowers avoidable mistakes. It does not make a gain certain."} ? means the app has no data, so check it yourself.</p></div>`}
const spDraw0=spDraw;spDraw=function(){spDraw0();loadGlobal();const el=$("spc");if(el)el.insertAdjacentHTML("beforebegin",checklist(SP.sym))};

function riskCard(P){const loss=P.L.reduce((n,x)=>n+x.h.q*Math.max(0,x.a.price-x.a.ctx.stopWide),0),sec=Object.entries(P.sec).sort((a,b)=>b[1]-a[1])[0];
 return`<div class="card"><h3>Risk check</h3><p>If every holding fell to its review level, you would lose about <b>₹${f(loss)}</b> (${f(loss/P.total*100,1)}%) from today. A crash or gap can be worse.</p><p>Largest sector: ${esc(sec[0])}, ${f(sec[1])}%${sec[1]>30?". That is concentrated; avoid adding there.":"."}</p></div>`}

// Track record: each new call is saved once, then compared with Nifty
function logCall(s,type,price,entry){const L=ls("dl_log")||[],n=nifty();if(!n)return;
 const last=L.filter(x=>x.s===s).at(-1);if(last&&last.type===type&&Date.now()-last.at<2592e6)return;
 L.push({s,type,price,entry,n:n.price,at:Date.now()});ls("dl_log",L.slice(-300))}
const verdict0=verdict;verdict=x=>{const v=verdict0(x),m=v[0].match(/^(Add|Book|Possible|TRIM|EXIT)/);if(m)logCall(x.h.s,m[1],x.a.price,m[1]==="Possible"?x.a.plan.bull.trigger:null);return v};
const ideaView0=ideaView;ideaView=P=>{const h=ideaView0(P);for(const m of h.matchAll(/data-s="([^"]+)"/g)){const a=DP[m[1].replace(/&amp;/g,"&")];if(a&&!a.err)logCall(m[1].replace(/&amp;/g,"&"),"Idea",a.price,a.plan.bull.trigger)}return h};

function recordView(){const n=nifty(),R=(ls("dl_log")||[]).slice().reverse().map(x=>{const a=deep(x.s);if(!a||a.err||!n)return null;let from=x.price,nf=x.n;
 if(x.entry){const S=a.tf.D.series,i=S.t.findIndex((t,i)=>t*1000>x.at&&S.c[i]>=x.entry);if(i<0)return{...x,wait:1};from=S.c[i];const N=n.tf.D.series,j=N.t.findIndex(t=>t>=S.t[i]);if(j>=0)nf=N.c[j]}
 const r=(a.price/from-1)*100,edge=r-(n.price/nf-1)*100,sell=/Book|TRIM|EXIT/.test(x.type);return{...x,r,edge,ok:sell?edge<0:edge>0,old:Date.now()-x.at>2592e6}}).filter(Boolean);
 const done=R.filter(x=>x.old&&!x.wait),ok=done.filter(x=>x.ok).length;
 return`<div class="card"><h3>${done.length<20?`Too early to judge (${done.length} of 20 calls are a month old)`:`${f(ok/done.length*100)}% of month-old calls beat the test`}</h3><p class="d">A buy call passes if the stock did better than Nifty; a sell call passes if it did worse. Calls are saved in this browser only, when you open the review or ideas views. Costs and tax are ignored.</p></div>`+
 R.slice(0,40).map(x=>`<div class="card"><b>${esc(x.s)}</b> ${x.type}, ${new Date(x.at).toLocaleDateString("en-IN")}<br>${x.wait?"Buy level not reached":`Stock ${f(x.r,1)}%, against Nifty ${f(x.edge,1)} points ${x.old?(x.ok?"✓":"✗"):"(still early)"}`}</div>`).join("")}

const reviewView0=reviewView;reviewView=P=>riskCard(P)+reviewView0(P);
const myTab0=myTab;myTab=function(){const rec=MA.v==="record";if(rec)MA.v="plan";let h=myTab0();if(rec)MA.v="record";
 const btn=`<button class="chip ${rec?"on":""}" onclick="MA.v='record';render()">Track record</button>`;
 if(!h.startsWith('<div class="row">'))return h;
 h=h.replace("</div>",btn+"</div>");
 return rec?h.slice(0,h.indexOf("</div>")+6).replace('class="chip on" onclick="MA.v=\'plan','class="chip " onclick="MA.v=\'plan')+recordView():h};
render();

;
/* ---- v20.js ---- */
// v20: stock-wise circles for today and after each of the three order steps.
const ST={step:0,fresh:true};
const buyLevels=(a,first)=>[first,Math.min(a.tf.W.ma[0].v,dayPivot(a).S2),a.plan.bull.trigger];

function stages(P){const O=[]; // {s, step, q (negative = sell), at}
 for(const x of P.L){if(/TRIM|EXIT/.test(x.act))O.push({s:x.h.s,step:1,q:-x.q,at:x.at});
  if(x.act==="ADD"){const n=Math.floor(x.q/3),q=[x.q-2*n,n,n];buyLevels(x.a,x.at).forEach((at,i)=>O.push({s:x.h.s,step:i+1,q:q[i],at}))}}
 if(ST.fresh)D.stocks.filter(s=>!P.lots[s.symbol]&&!s.partial&&s.above200&&s.scores.total>=65&&!s.signals.includes("red_flag")&&(P.sec[s.sector]||0)<20&&good(s)).sort((a,b)=>b.scores.total-a.scores.total).filter((s,i,r)=>r.findIndex(y=>y.sector===s.sector)===i).slice(0,3).forEach(s=>{
  const a=deep(s.symbol);if(!a||a.err)return;const at=buyLevels(a,Math.min(a.price,dayPivot(a).S1)),n=Math.floor(P.total*.04/at[0]),q1=Math.ceil(n/3),q2=Math.ceil((n-q1)/2);
  [q1,q2,n-q1-q2].forEach((q,i)=>q&&O.push({s:s.symbol,step:i+1,q,at:at[i],isNew:1}))});
 const price={};P.L.forEach(x=>price[x.h.s]=x.a.price);O.forEach(o=>price[o.s]??=DP[o.s].price);
 const W=[0,1,2,3].map(k=>{const q={};P.L.forEach(x=>q[x.h.s]=x.h.q);O.filter(o=>o.step<=k).forEach(o=>q[o.s]=(q[o.s]||0)+o.q);
  const total=Object.entries(q).reduce((t,[s,n])=>t+n*price[s],0)||1;return Object.fromEntries(Object.entries(q).map(([s,n])=>[s,n*price[s]/total*100]))});
 return{O,W}}

function stageCard(P){const{O,W}=stages(P),names=Object.keys(W[3]).sort((a,b)=>Math.max(...W.map(w=>w[b]||0))-Math.max(...W.map(w=>w[a]||0))),k=ST.step;
 const color=i=>`hsl(${(i*137.5)%360} 60% 52%)`,label=["Now","After step 1","After step 2","After step 3"];let off=25;
 const ring=names.map((s,i)=>{const p=W[k][s]||0,c=`<circle cx="21" cy="21" r="15.915" fill="none" stroke="${color(i)}" stroke-width="7" stroke-dasharray="${p} ${100-p}" stroke-dashoffset="${off}"/>`;off-=p;return c}).join("");
 const now=O.filter(o=>o.step===k),cash=now.reduce((t,o)=>t+o.q*o.at,0);
 return`<div class="card"><h3>Stock-wise share: ${label[k].toLowerCase()}</h3><div class="row">${label.map((t,i)=>`<button class="chip ${k===i?"on":""}" onclick="ST.step=${i};render()">${t}</button>`).join("")}</div>
 <label class="k"><input type="checkbox" style="width:auto" ${ST.fresh?"checked":""} onchange="ST.fresh=this.checked;render()"> Include new stocks</label>
 <svg viewBox="0 0 42 42" style="display:block;width:220px;margin:8px auto">${ring}</svg>
 ${k?`<p><b>Orders in step ${k}</b></p>${now.map(o=>`<div>${o.q<0?"Sell":"Buy"} ${Math.abs(o.q)} ${esc(o.s)}${o.isNew?" (new)":""} at about ${rs(o.at)}</div>`).join("")||'<p class="d">No orders in this step.</p>'}<p>${cash>=0?"Cash needed":"Cash freed"}: <b>₹${f(Math.abs(cash))}</b></p>`:""}
 <div class="tw"><table><tr><th>Stock</th><th>Now</th><th>1</th><th>2</th><th>3</th></tr>${names.map((s,i)=>`<tr><td><span style="color:${color(i)}">●</span> ${esc(s)}</td>${W.map(w=>`<td>${f(w[s]||0,1)}%</td>`).join("")}</tr>`).join("")}</table></div>
 <p class="d">Each step assumes the earlier ones filled. Shares use today’s prices; cash uses the order prices, before charges and tax. A buy level may never be reached.</p></div>`}

const planView0=planView;planView=P=>stageCard(P)+planView0(P);
render();

;
/* ---- v21.js ---- */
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
 return`<div class="card"><h3>Today</h3><p>Holdings ₹${f(P.total)}, <b class="${day>=0?"up":"dn"}">${day>=0?"+":"−"}₹${f(Math.abs(day))}</b> in the last session.</p>${items.map(([n,k,t])=>`<div class="td" data-s="${esc(k)}" onclick="openStock(this.dataset.s)"><b class="${n===0?"dn":""}">${esc(k)}</b> ${t}</div>`).join("")||"<p>Nothing needs action. Holding is fine.</p>"}<button class="chip" onclick="MA.v='day';go('My Analysis')">Open next-day plan</button></div>`}
const pulse1=pulse;pulse=()=>todayCard()+pulse1();
document.head.insertAdjacentHTML("beforeend","<style>.td{padding:7px 0;border-top:1px solid var(--bd,#8884);cursor:pointer}</style>");
render();

;
/* ---- v22.js ---- */
// v22: before/after circles, and an early-turn watchlist.
(()=>{
const hue=i=>`hsl(${(i*137.5)%360} 60% 52%)`;
function ring(names,w,title){let off=25;return`<div><svg viewBox="0 0 42 42" style="width:100%;max-width:200px">${names.map((s,i)=>{const p=w[s]||0,c=`<circle cx="21" cy="21" r="15.915" fill="none" stroke="${hue(i)}" stroke-width="7" stroke-dasharray="${p} ${100-p}" stroke-dashoffset="${off}"/>`;off-=p;return c}).join("")}<text x="21" y="22" text-anchor="middle" font-size="3.6" fill="var(--tx)">${Object.values(w).filter(v=>v>0).length} stocks</text></svg><b>${title}</b></div>`}
function compare(P){const{W}=stages(P),a=W[0],b=W[3],names=Object.keys(b).sort((x,y)=>(b[y]||a[y]||0)-(b[x]||a[x]||0));
 const tag=s=>!a[s]?["New","s"]:!b[s]?["Exit","b"]:P.L.find(x=>x.h.s===s)?.act==="ADD"?["Top up","s"]:P.L.find(x=>x.h.s===s)?.act==="TRIM"?["Cut","b"]:null;
 return`<div class="card"><h3>Now and after all recommendations</h3><div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;text-align:center">${ring(names,a,"Now")}${ring(names,b,"After")}</div>${names.map((s,i)=>{const t=tag(s);return`<div><span style="color:${hue(i)}">●</span> ${esc(s)} ${f(a[s]||0,1)}% → <b>${f(b[s]||0,1)}%</b> ${t?`<span class="tag ${t[1]}">${t[0]}</span>`:""}</div>`}).join("")}<p class="d">Assumes every order fills. Circles show stocks only, not cash from sales, so a share can change even if you do not trade it.</p></div>`}

function signs(a){const s=a.tf.D.series,n=s.c.length,t=a.plan.bull,rng=(i,j)=>(Math.max(...s.h.slice(i,j))-Math.min(...s.l.slice(i,j)))/s.c[n-1];
 let up=0,dn=0;for(let i=n-20;i<n;i++)s.c[i]>=s.c[i-1]?up+=s.v[i]:dn+=s.v[i];
 return[["Buyers’ volume is heavier (20 days)",up>dn*1.2],["Last low is higher than the one before",Math.min(...s.l.slice(n-10))>Math.min(...s.l.slice(n-30,n-10))],
 ["Price range is tightening",rng(n-10,n)<rng(n-30,n)*.5],["Within 4% below the breakout level",a.price<t.trigger&&a.price>t.trigger*.96],["Weekly trend not strongly down",a.ctx.dirs.W>-2]]}

function early(){if(SCAN===null){SCAN=0;fetch("reversals.json").then(r=>r.json()).then(x=>{SCAN=x;render()}).catch(()=>{SCAN={}})}
 const c=(SCAN?.rows||[]).filter(r=>r.side==="bull"&&r.to>=5).sort((a,b)=>b.sc-a.sc).slice(0,25);let wait=0;
 const R=c.map(r=>{const a=deep(r.s);if(!a){wait++;return null}if(a.err||!a.tf.D.series)return null;const x=signs(a),n=x.filter(y=>y[1]).length;return n>=3&&a.price<a.plan.bull.trigger?{s:r.s,a,x,n}:null}).filter(Boolean).sort((a,b)=>b.n-a.n).slice(0,8);
 return`<div class="card"><h3>Early turn watchlist</h3><p>Stocks showing signs <i>before</i> a breakout. Many never break out, so buy only if the price closes above the level.</p>${wait?`<p class="d">Checking ${wait} more…</p>`:""}</div>`+
 (R.map(({s,a,x,n})=>{logCall(s,"Early",a.price,a.plan.bull.trigger);return`<div class="card"><b>${esc(s)}</b> ${rs(a.price)}, ${n} of 5 signs<p><b>Alert at ${rs(a.plan.bull.trigger)}. Stop ${rs(a.plan.bull.stop)}.</b></p>${x.map(([t,v])=>`<div class="${v?"":"d"}">${v?"✓":"✗"} ${t}</div>`).join("")}${stockBtn(s)}</div>`}).join("")||'<p class="d">No stock shows 3 or more signs yet.</p>')}

const p0=planView;planView=P=>compare(P)+p0(P);
const i0=ideaView;ideaView=P=>i0(P)+early();
})();
render();

;
/* ---- v23.js ---- */
// v23: month-by-month seasonality from price history, demand seasons, and quarterly result findings.
(()=>{
const HS={},MN="Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");let queue=[],busy=0,timer;
const THEME={FMCG:"Rural demand follows the monsoon; festivals lift sales (Sep–Nov).",Auto:"Navratri to Diwali, weddings and harvest cash lift demand.",Consumer:"Summer helps cooling products; festivals help appliances.",Retail:"Festival and wedding seasons (Oct–Feb) are the busy period.",Cement:"Building slows in the monsoon and is busiest Jan–Mar.",Infra:"Execution slows in the monsoon and peaks near March.",Power:"Electricity demand peaks in summer (Apr–Jun).",IT:"Oct–Dec is often soft because of client holidays.",Banks:"Loan demand tends to rise in festival months and near March.",NBFC:"Festival and harvest months drive loan demand.",Realty:"Bookings often pick up around festivals.",Metals:"Driven mainly by the global commodity cycle.",Energy:"Driven more by crude and gas prices than by season.",Defence:"Deliveries and revenue are usually heaviest Jan–Mar."};
const BY={VOLTAS:"Summer heat drives AC sales (Mar–Jun).",BLUESTARCO:"Summer heat drives AC sales (Mar–Jun).",VBL:"Summer is the peak season for drinks (Apr–Jun).",COROMANDEL:"Monsoon and sowing drive demand.",UPL:"Monsoon and sowing drive demand.",PIIND:"Monsoon and sowing drive demand.",TITAN:"Weddings and Akshaya Tritiya or Diwali drive jewellery.",ASIANPAINT:"Pre-Diwali repainting helps; monsoon slows it."};

function pump(){while(busy<3&&queue.length){const k=queue.shift();busy++;fetch("/api/history/"+encodeURIComponent(k)).then(r=>r.ok?r.json():Promise.reject()).then(x=>HS[k]=x).catch(()=>HS[k]={err:1}).finally(()=>{busy--;pump();clearTimeout(timer);timer=setTimeout(()=>{render();fill()},400)})}}
const hist=k=>{if(!(k in HS)){HS[k]=null;queue.push(k);pump()}return HS[k]};

// monthly returns by calendar month, last 10 years, current month left out
function months(h){const m=Array.from({length:12},()=>[]),p=h?.monthly||[],key=t=>new Date(t*1000+198e5).toISOString().slice(0,7),now=key(Date.now()/1000);
 for(let i=1;i<p.length;i++){const k=key(p[i][0]),gap=p[i][0]-p[i-1][0];if(k<now&&gap<35*86400)m[+k.slice(5)-1].push((p[i][1]/p[i-1][1]-1)*100)}
 return m.map(v=>{const s=[...v].sort((a,b)=>a-b),n=s.length;return{n,med:n?(s[(n-1)>>1]+s[n>>1])/2:0,up:n?v.filter(x=>x>0).length:0}})}
const mood=x=>x.n<5?0:x.up/x.n>=.7&&x.med>1?1:x.up/x.n<=.35&&x.med<-1?-1:0;

function quarters(h){const q=Object.entries(h?.quarterly||{}).map(([d,v])=>({d,rev:v.TotalRevenue,ni:v.NetIncome})).filter(x=>x.rev!=null||x.ni!=null).sort((a,b)=>a.d.localeCompare(b.d));
 const last=q.at(-1);if(!last)return{q,text:"No quarterly results data."};
 const ya=q.find(x=>Math.abs(new Date(last.d)-new Date(x.d)-365*864e5)<20*864e5),g=k=>ya&&ya[k]>0&&last[k]!=null?(last[k]/ya[k]-1)*100:null,s=g("rev"),p=g("ni");
 return{q,text:s==null&&p==null?"Not enough results to compare with last year.":`Latest quarter against a year ago: sales ${s==null?"–":f(s)+"%"}, profit ${p==null?"–":f(p)+"%"}.`}}

function line(k){const h=hist(k);if(!h)return h===null?'<p class="k">Checking season and results…</p>':"";if(h.err)return"";
 const m=months(h),i=(new Date().getMonth()+1)%12,x=m[i],sec=get(k)?.sector,t=BY[k]||THEME[sec];
 return`<p class="k">${MN[i]}: ${x.n<5?"too little history":`rose in ${x.up} of ${x.n} years, typical ${f(x.med,1)}%${mood(x)>0?" (a historically strong month)":mood(x)<0?" (a historically weak month: go slower)":""}`}. ${quarters(h).text}${t?" "+t:""}</p>`}

function body(k){const h=hist(k);if(!h)return'<p class="d">Loading history…</p>';if(h.err)return'<p class="d">History is not available right now.</p>';
 const m=months(h),{q,text}=quarters(h),next=(new Date().getMonth()+1)%12,max=Math.max(1,...m.map(x=>Math.abs(x.med))),t=BY[k]||THEME[get(k)?.sector];
 return`<div class="mg">${m.map((x,i)=>`<div class="${i===next?"nx":""}"><span class="k">${MN[i]}</span><div class="mb"><i style="height:${Math.abs(x.med)/max*50}%;${x.med>=0?"bottom:50%;background:var(--up)":"top:50%;background:var(--dn)"}"></i></div><span class="k">${x.n?x.up+"/"+x.n:"–"}</span></div>`).join("")}</div>
 <p class="d">Bars: typical price move in each month. Numbers: years it rose. Outlined: next month. Past patterns often fail, and some appear by chance.</p>${t?`<p><b>Demand season:</b> ${t} Prices often move before the season arrives.</p>`:""}
 <p><b>Results:</b> ${text}</p>${q.length?`<div class="tw"><table><tr><th>Quarter end</th><th>Sales ₹cr</th><th>Net profit ₹cr</th></tr>${[...q].reverse().map(x=>`<tr><td>${x.d}</td><td>${x.rev==null?"–":f(x.rev/1e7)}</td><td>${x.ni==null?"–":f(x.ni/1e7)}</td></tr>`).join("")}</table></div><p class="d">These are all the quarters the data source returned. Check older ones in company filings.</p>`:""}`}
function fill(){const e=$("spsn");if(e)e.innerHTML=body(SP.sym)}

const btn0=stockBtn;stockBtn=k=>line(k)+btn0(k);
const draw0=spDraw;spDraw=function(){draw0();const e=$("spc");if(e)e.insertAdjacentHTML("afterend",`<div class="card"><h3>Season and results</h3><div id="spsn">${body(SP.sym)}</div></div>`)};
document.head.insertAdjacentHTML("beforeend","<style>.mg{display:grid;grid-template-columns:repeat(6,1fr);gap:6px;text-align:center}.mg>div{border:1px solid transparent;border-radius:6px}.mg .nx{border-color:var(--ac)}.mb{position:relative;height:46px}.mb i{position:absolute;left:30%;width:40%}</style>");
})();
render();

;
/* ---- v24.js ---- */
// v24: long-term investor desk: asset mix, XIRR against Nifty ETF, holding age, quality checks, reasons journal.
(()=>{
const get_=(k,d)=>ls(k)||d,H2={};
const hist=k=>{if(!(k in H2)){H2[k]=null;fetch("/api/history/"+encodeURIComponent(k)).then(r=>r.ok?r.json():Promise.reject()).then(x=>H2[k]=x).catch(()=>H2[k]={err:1}).finally(render)}return H2[k]};
const day=s=>{const m=s.match(/^(\d{2})[-\/](\d{2})[-\/](\d{4})$/);return Date.parse(m?`${m[3]}-${m[2]}-${m[1]}`:s.slice(0,10))};

window.dlTrades=async files=>{const T=[];for(const file of files){const R=(await file.text()).split(/\r?\n/).map(l=>l.split(",").map(c=>c.replace(/"/g,"").trim())),h=R[0].map(c=>c.toLowerCase().replace(/[ .]/g,"_"));
 const col=(...n)=>h.findIndex(c=>n.includes(c)),s=col("symbol","tradingsymbol"),d=col("trade_date","date"),y=col("trade_type","type","side"),q=col("quantity","qty"),p=col("price","trade_price");
 if([s,d,y,q,p].includes(-1))return alert("Could not find symbol, date, type, quantity and price columns in "+file.name);
 R.slice(1).forEach(r=>{const t={s:(r[s]||"").toUpperCase().replace(/-E$/,""),d:day(r[d]||""),buy:/^b/i.test(r[y]),q:+r[q],p:+r[p]};if(t.s&&t.d&&t.q>0&&t.p>0&&/^[bs]/i.test(r[y]))T.push(t)})}
 ls("dl_trades",T.sort((a,b)=>a.d-b.d||b.buy-a.buy));render()};
window.dlNote=(s,k,v)=>{const n=get_("dl_thesis",{});(n[s]||={})[k]=v;ls("dl_thesis",n)};
window.dlMix=(k,v)=>{const m=get_("dl_mix",{});m[k]=+v||0;ls("dl_mix",m);render()};

function xirr(F){let lo=-.95,hi=5;const npv=r=>F.reduce((t,[d,a])=>t+a/(1+r)**((d-F[0][0])/315576e5),0);
 if(npv(lo)*npv(hi)>0)return null;for(let i=0;i<80;i++){const m=(lo+hi)/2;npv(lo)*npv(m)<=0?hi=m:lo=m}return lo*100}

function perf(P){const T=dlAdjust(get_("dl_trades",[])),box=x=>`<div class="card"><h3>Your true return</h3>${x}<label class="k">Import tradebook CSV (all years; select several files together)<input type="file" accept=".csv" multiple onchange="dlTrades([...this.files])"></label></div>`;
 if(!T.length)return box("<p>Import your broker’s tradebook to see yearly return against Nifty and how long you have held each stock. It stays in this browser.</p>");
 const lots={},bad=new Set(),net={},price={};P.L.forEach(x=>price[x.h.s]=x.a.price);T.forEach(t=>net[t.s]=(net[t.s]||0)+(t.buy?t.q:-t.q));
 for(const k of new Set([...Object.keys(net),...Object.keys(P.lots)])){const open=(P.lots[k]?.q||0)-(net[k]||0),L=lots[k]=[];
  if(open){bad.add(k);if(open>0)L.push({q:open,old:1})}
  for(const t of T.filter(t=>t.s===k)){if(t.buy)L.push({...t});else{let q=t.q;while(q>0&&L.length){const n=Math.min(q,L[0].q);L[0].q-=n;q-=n;if(!L[0].q)L.shift()}}}
  if(P.lots[k]&&!price[k])bad.add(k)}
 const used=T.filter(t=>!bad.has(t.s)),F=used.map(t=>[t.d,(t.buy?-1:1)*t.q*t.p]),val=Object.keys(lots).filter(s=>!bad.has(s)).reduce((v,s)=>v+lots[s].reduce((n,l)=>n+l.q,0)*(price[s]||0),0);
 const mine=F.length?xirr([...F,[Date.now(),val]]):null;
 const N=hist("NIFTYBEES"),m=N?.monthly,at=d=>{const k=new Date(d).toISOString().slice(0,7),x=m.find(r=>new Date(r[0]*1000+198e5).toISOString().slice(0,7)===k);return x?.[1]};
 let bench=null;if(m?.length&&F.length&&used.every(t=>at(t.d))){let u=0;used.forEach(t=>u+=(t.buy?1:-1)*t.q*t.p/at(t.d));bench=xirr([...F,[Date.now(),u*m.at(-1)[1]]])}
 const since=new Date(T[0].d).toLocaleDateString("en-IN");
 const age=P.L.map(x=>{const g=[{q:0,g:0},{q:0,g:0}];let old=0;(lots[x.h.s]||[]).forEach(l=>{if(l.old){old+=l.q;return}const b=g[Date.now()-l.d>31536e6?0:1];b.q+=l.q;b.g+=l.q*(x.a.price-l.p)});return`<tr><td>${esc(x.h.s)}</td><td>${g[0].q}<br>₹${f(g[0].g)}</td><td>${g[1].q}<br>₹${f(g[1].g)}</td><td>${old}</td></tr>`}).join("");
 const young=F.length&&Date.now()-F[0][0]<31536e6;
 return box(`<div class="g3"><div><span class="k">You, per year</span><b>${mine==null?"–":f(mine,1)+"%"}</b></div><div><span class="k">Same money in Nifty ETF</span><b>${bench==null?"–":f(bench,1)+"%"}</b></div></div><p class="d">Excludes dividends paid to you and charges. Nifty figure is approximate (month-end prices).${young?" Under one year of history: annual rates can mislead.":""}</p>${bad.size?`<p class="wn">Left out of the return figure because the tradebook does not cover all their shares (add earlier years; bonus, split or transfer can also cause this): ${[...bad].map(esc).join(", ")}</p>`:""}<div class="tw"><table><tr><th>Stock</th><th>Over 1 year: qty, gain</th><th>Under 1 year</th><th>Qty from before ${since}</th></tr>${age}</table></div><p class="d">Holding period affects tax. Confirm with your broker’s tax report.</p>`)}

function mix(P){const m=get_("dl_mix",{}),gold=P.L.filter(x=>/GOLD/.test(x.h.s)).reduce((t,x)=>t+x.val,0),A=[["Equity",P.total-gold,"te"],["Debt",m.debt||0,"td"],["Gold",gold+(m.gold||0),"tg"],["Cash",m.cash||0,"tc"]],all=A.reduce((t,x)=>t+x[1],0),sum=A.reduce((t,x)=>t+(m[x[2]]||0),0);
 const inp=(k,t)=>`<label class="k">${t}<input type="number" value="${m[k]??""}" onchange="dlMix('${k}',this.value)" style="width:100px"></label>`;
 return`<div class="card"><h3>Asset mix</h3><div class="row">${inp("debt","Debt, FD, PF ₹")}${inp("gold","Other gold ₹")}${inp("cash","Cash ₹")}</div><div class="row">${A.map(x=>inp(x[2],x[0]+" target %")).join("")}</div>${A.map(([n,v,k])=>{const gap=(m[k]||0)/100*all-v;return`<div>${n}: <b>${f(v/all*100)}%</b>${sum===100?` of ${m[k]||0}% target. ${Math.abs(gap)<all*.05?"In range.":(gap>0?"Add ":"Reduce ")+"₹"+f(Math.abs(gap))}`:""}</div>`}).join("")}${sum===100?'<p class="d">Rebalance about every six months. Direct new money to what is short before selling anything.</p>':`<p class="wn">Targets add to ${sum}%. Make them 100%.</p>`}</div>`}

function quality(x){const h=hist(x.h.s);if(!h)return"Loading…";const R=Object.entries(h.annual||{}).sort().slice(-4).map(e=>e[1]),fin=/Bank|NBFC/.test(x.s.sector),avg=v=>v.length?v.reduce((a,b)=>a+b,0)/v.length:null;
 const roe=avg(R.filter(r=>r.NetIncome!=null&&r.StockholdersEquity>0).map(r=>r.NetIncome/r.StockholdersEquity*100)),C=R.filter(r=>r.OperatingCashFlow!=null&&r.NetIncome>0),cf=!fin&&C.length?C.reduce((t,r)=>t+r.OperatingCashFlow,0)/C.reduce((t,r)=>t+r.NetIncome,0):null,L=R.at(-1),de=!fin&&L?.TotalDebt!=null&&L.StockholdersEquity>0?L.TotalDebt/L.StockholdersEquity:null;
 const c=(t,v,ok,txt)=>v==null?`${t} –`:`<span class="${ok?"up":"dn"}">${t} ${txt}</span>`;
 return[c("Return on equity",roe,roe>=15,f(roe)+"%"),c("Cash to profit",cf,cf>=.8,f(cf,1)+"×"),c("Debt to equity",de,de<=1,f(de,1))].join(" · ")}

function journal(P){const n=get_("dl_thesis",{}),today=new Date().toISOString().slice(0,10);
 return`<h3>Why you own each stock</h3>${P.L.map(x=>{const s=x.h.s,j=n[s]||{},fld=(k,t,type="text")=>`<label class="k">${t}<input type="${type}" data-s="${esc(s)}" value="${esc(j[k]||"")}" onchange="dlNote(this.dataset.s,'${k}',this.value)" style="width:100%"></label>`;
  return`<details class="card"><summary><b>${esc(s)}</b> ${!j.why?'<span class="tag b">No reason written</span>':j.review&&j.review<=today?'<span class="tag b">Review due</span>':""}</summary><p>${quality(x)}</p>${fld("why","I own it because")}${fld("wrong","I am wrong if")}${fld("review","Review on","date")}</details>`}).join("")}<p class="d">Quality uses up to 4 years of annual figures. Cash and debt tests are skipped for lenders. Check promoter pledging on NSE yourself.</p>`}

const btn0=stockBtn;stockBtn=k=>{const j=get_("dl_thesis",{})[k];return(j?.why?`<p class="k">Your reason: ${esc(j.why)}${j.wrong?". Wrong if: "+esc(j.wrong):""}</p>`:"")+btn0(k)};
const tab0=myTab;myTab=function(){const on=MA.v==="desk";if(on)MA.v="plan";let h=tab0();if(on)MA.v="desk";
 if(!h.startsWith('<div class="row">'))return h;const end=h.indexOf("</div>"),b=`<button class="chip ${on?"on":""}" onclick="MA.v='desk';render()">Investor desk</button>`;
 if(!on)return h.slice(0,end)+b+h.slice(end);
 const P=ltPlan();return h.slice(0,end).replaceAll("chip on","chip")+b+"</div>"+mix(P)+perf(P)+journal(P)};
})();
render();

;
/* ---- v25.js ---- */
// v25: Zerodha Tax P&L import: realised results, habits and per-stock history. Name, PAN and client ID are never read into storage.
(()=>{
window.dlParseTax=sheets=>{const R=n=>(sheets[Object.keys(sheets).find(k=>k.startsWith(n))]||[]).map(r=>r.filter(c=>c!==""&&c!=null));
 let sec="",H=null;const X=[];
 for(const r of R("Tradewise")){if(r.length===1){sec=String(r[0]);H=null}else if(r[0]==="Symbol")H=r;else if(H&&r.length){const v=k=>r[H.indexOf(k)];X.push({s:String(v("Symbol")),i:String(v("ISIN")||""),e:String(v("Entry Date")).slice(0,10),x:String(v("Exit Date")).slice(0,10),q:+v("Quantity"),b:+v("Buy Value"),p:+v("Profit"),d:+v("Period of Holding"),sec})}}
 const val=(n,l)=>+(R(n).find(r=>r[0]===l)?.[1]||0);
 return{X,period:String(R("Tradewise").find(r=>/^Tradewise/.test(r[0]))?.[0]||"").replace("Tradewise Exits ",""),div:val("Dividends","Total Dividend Amount"),st:val("Equity and","Equity Short Term profit"),lt:val("Equity and","Equity Long Term profit"),intra:val("Equity and","Equity Intraday/Speculative profit"),other:val("Equity and","Non Equity Short Term profit"),mst:val("Mutual","Equity Short Term profit"),mlt:val("Mutual","Equity Long Term profit"),stt:val("Equity and","Securities Transaction Tax - Z")}};
window.dlTax=async file=>{try{await xl();const w=XLSX.read(await file.arrayBuffer()),sheets={};w.SheetNames.forEach(n=>sheets[n]=XLSX.utils.sheet_to_json(w.Sheets[n],{header:1,defval:""}));const t=dlParseTax(sheets);if(!t.X.length)throw 0;ls("dl_tax",t);render()}catch(e){alert("Could not read this file. Use the Zerodha Tax P&L .xlsx.")}};

const money=v=>`<b class="${v>=0?"up":"dn"}">${v<0?"−":""}₹${f(Math.abs(v))}</b>`;
function card(){const t=ls("dl_tax"),up='<label class="k">Import Zerodha Tax P&L (.xlsx)<input type="file" accept=".xlsx" onchange="dlTax(this.files[0])"></label>';
 if(!t)return`<div class="card"><h3>Realised results and habits</h3>${up}</div>`;
 const E=t.X.filter(x=>x.sec==="Equity - Short Term"||x.sec==="Equity - Long Term"),W=E.filter(x=>x.p>0),L=E.filter(x=>x.p<=0),avg=a=>a.length?a.reduce((n,x)=>n+x.p,0)/a.length:0,sum=a=>a.reduce((n,x)=>n+x.p,0);
 const by={};E.forEach(x=>by[x.s]=(by[x.s]||0)+x.p);const S=Object.entries(by).sort((a,b)=>a[1]-b[1]);
 const B=[["Up to 30 days",0,30],["31 to 90 days",30,90],["Over 90 days",90,1e9]].map(([n,a,b])=>{const g=E.filter(x=>(x.d>a||!a)&&x.d<=b);return[n,g.length,sum(g)]});
 const tips=[],aw=avg(W),al=-avg(L);
 if(al>aw)tips.push("Your average loss is bigger than your average win. Decide the exit price before you buy.");
 if(B[2][2]<0&&B[2][2]<B[0][2])tips.push("Most damage came from positions held over 90 days. Review any loser at 90 days against your written reason.");
 const net=t.st+t.lt+t.intra+t.other+t.mst+t.mlt;
 return`<div class="card"><h3>Realised results ${esc(t.period)}</h3><p>Booked profit or loss: ${money(net)} before charges. Dividends: ${money(t.div)}.</p>
 <div>Shares, short term ${money(t.st)}, long term ${money(t.lt)}, intraday ${money(t.intra)}</div><div>Mutual funds, short term ${money(t.mst)}, long term ${money(t.mlt)}</div><div class="k">Securities transaction tax paid ₹${f(t.stt)}</div>
 <p><b>${E.length?f(W.length/E.length*100):0}%</b> of ${E.length} share lots sold made money. Average win ₹${f(aw)}, average loss ₹${f(al)}.</p>
 ${B.map(([n,c,v])=>`<div>${n}: ${c} lots, ${money(v)}</div>`).join("")}
 <p><b>Cost you most</b><br>${S.filter(x=>x[1]<0).slice(0,5).map(([s,v])=>`${esc(s)} ${money(v)}`).join("<br>")}</p><p><b>Earned most</b><br>${S.filter(x=>x[1]>0).slice(-5).reverse().map(([s,v])=>`${esc(s)} ${money(v)}`).join("<br>")}</p>
 ${tips.map(x=>`<p class="wn">${x}</p>`).join("")}<p class="d">Sold positions only; shares you still hold are not here. Ask your tax adviser how to use any booked losses.</p>${up}</div>`}

const btn0=stockBtn;stockBtn=k=>{const g=(ls("dl_tax")?.X||[]).filter(x=>x.s===k),v=g.reduce((n,x)=>n+x.p,0);return(g.length?`<p class="k">Your booked result on ${esc(k)} this period: ${money(v)}${v<0?". Check the reason is stronger this time.":""}</p>`:"")+btn0(k)};
const tab0=myTab;myTab=function(){const h=tab0();return MA.v==="desk"&&h.startsWith('<div class="row">')?h.replace("</div>","</div>"+card()):h};
})();
render();

;
/* ---- v26.js ---- */
// v26: build the portfolio from a tradebook: one row per stock, FIFO average cost, booked profit.
(()=>{
const num=v=>+String(v).replace(/[₹,\s]/g,"");
function parse(text){const R=csvRows(text),norm=x=>x.toLowerCase().replace(/[ .-]+/g,"_"),hi=R.findIndex(r=>r.some(c=>/trade[_ ]type|side|^type$/i.test(c))&&r.some(c=>/symbol|tradingsymbol/i.test(c)));if(hi<0)return null;
 const h=R[hi].map(norm),c=(...names)=>h.findIndex(x=>names.includes(x)),is=c("symbol","trading_symbol","tradingsymbol"),idate=c("trade_date","date"),itype=c("trade_type","side","type"),iq=c("quantity","qty"),ip=c("price","trade_price");
 const day=v=>{const x=String(v||"").trim().slice(0,10),ymd=x.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/),dmy=x.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);if(ymd)return Date.UTC(+ymd[1],+ymd[2]-1,+ymd[3]);if(dmy)return Date.UTC(+dmy[3],+dmy[2]-1,+dmy[1]);return NaN};
 if([is,idate,itype,iq,ip].includes(-1))return null;
 return R.slice(hi+1).map(r=>({s:(r[is]||"").toUpperCase().replace(/-(EQ|BE|BL|SM|E)$/,""),d:day(r[idate]),side:r[itype]||"",buy:/^(b|buy)/i.test(r[itype]||""),q:num(r[iq]),p:num(r[ip]),
  i:c("isin")<0?"":(r[c("isin")]||"").trim(),id:c("trade_id")<0?null:[r[c("trade_id")],r[c("order_id")],r[idate],r[is]].join("|")})).filter(t=>t.s&&Number.isFinite(t.d)&&t.q>0&&t.p>0&&/^(b|buy|s|sell)/i.test(t.side))}
window.dlParseTradeSheet=parse;

// FIFO per stock. Same-day buy and sell is intraday. Tax report gives cost of shares bought before the tradebook starts.
window.dlBuild=(T,tax)=>{T=window.dlAdjust?dlAdjust(T):T;const first=Math.min(...T.map(t=>t.d)),out={hold:[],booked:{},first};
 const old=(tax?.X||[]).filter(x=>x.e&&Date.parse(x.e)<first&&!(Date.parse(x.x)<first));
 for(const s of new Set(T.map(t=>t.s))){const lots=old.filter(x=>canon(x)===s).sort((a,b)=>a.e.localeCompare(b.e)).map(x=>({q:x.q,p:x.b/x.q,d:Date.parse(x.e)}));
  const b=out.booked[s]={intra:0,st:0,lt:0,unknown:0},days={};T.filter(t=>t.s===s).forEach(t=>(days[t.d]||=[]).push({...t}));
  const bon=(window.dlBonus?dlBonus(s):[]).sort((a,c)=>a.d-c.d),pop=d=>{while(bon.length&&bon[0].d<=d){const a=bon.shift(),q=lots.reduce((n,l)=>n+l.q,0);if(q>0)lots.push({q:+(q*(a.r-1)).toFixed(6),p:0,d:a.d})}};
  for(const d of Object.keys(days).map(Number).sort((a,c)=>a-c)){pop(d);const B=days[d].filter(t=>t.buy),S=days[d].filter(t=>!t.buy);
   for(const x of S)for(const y of B){const n=Math.min(x.q,y.q);if(n>0){b.intra+=n*(x.p-y.p);x.q-=n;y.q-=n}}
   B.forEach(y=>y.q>0&&lots.push({q:y.q,p:y.p,d}));
   for(const x of S){while(x.q>1e-6&&lots.length){const l=lots[0],n=Math.min(x.q,l.q);b[d-l.d>31536e6?"lt":"st"]+=n*(x.p-l.p);l.q-=n;x.q-=n;if(l.q<1e-6)lots.shift()}b.unknown+=Math.max(0,x.q)}}
  pop(Infinity);const q=lots.reduce((n,l)=>n+l.q,0);if(q>1e-6)out.hold.push({s,q:+q.toFixed(4),a:+(lots.reduce((n,l)=>n+l.q*l.p,0)/q).toFixed(6),d:new Date(lots[0].d).toISOString().slice(0,10)})}
 out.hold.sort((a,b)=>b.q*b.a-a.q*a.a);return out};

const canon=x=>(ls("dl_isin")||{})[x.i]||x.s;
function unify(T){const last={},map={...(ls("dl_isin")||{})};T.forEach(t=>{if(t.i&&(!last[t.i]||t.d>=last[t.i].d))last[t.i]=t});Object.entries(last).forEach(([i,t])=>map[i]=t.s);ls("dl_isin",map);return T.map(t=>t.i&&map[t.i]&&map[t.i]!==t.s?{...t,s:map[t.i]}:t)}
function save(list){const seen=new Set(),T=[...list,...(ls("dl_trades")||[]).filter(t=>t.id)].filter(t=>!t.id||(!seen.has(t.id)&&seen.add(t.id))).sort((a,b)=>a.d-b.d);const U=unify(T);ls("dl_trades",U);return U}
async function read(file){if(!/\.xlsx?$/i.test(file.name))return file.text();await xl();const w=XLSX.read(await file.arrayBuffer(),{cellDates:true});return w.SheetNames.map(n=>XLSX.utils.sheet_to_csv(w.Sheets[n],{dateNF:"yyyy-mm-dd",rawNumbers:true})).join("\n")}
function load(T){const B=dlBuild(T,ls("dl_tax"));PV=B.hold.map(x=>({...x,raw:""}));go("Portfolio");const c=$("pvrep");if(c)c.checked=true;toast(`${T.length} trades combined into ${PV.length} holdings. Check them, then add with Replace ticked.`)}

// Any mix of tradebooks and Tax P&L reports, merged with what is already saved
function addTax(list){const key=t=>(t.period.match(/\d{4}-\d{2}-\d{2}/)||[t.period])[0],all={},old=ls("dl_tax");
 for(const t of [...(old?.parts||(old?[old]:[])),...list])all[key(t)]=t;
 const parts=Object.keys(all).sort().map(k=>all[k]),m={parts,X:parts.flatMap(t=>t.X),period:parts.map(t=>t.period).join("; ")};
 for(const k of ["div","st","lt","intra","other","mst","mlt","stt"])m[k]=parts.reduce((n,t)=>n+(t[k]||0),0);ls("dl_tax",m)}
window.dlImport=async files=>{const trades=[],tax=[],bad=[];
 for(const file of files){try{if(/\.xlsx?$/i.test(file.name)){await xl();const w=XLSX.read(await file.arrayBuffer());
    if(w.SheetNames.some(n=>n.startsWith("Tradewise"))){const sh={};w.SheetNames.forEach(n=>sh[n]=XLSX.utils.sheet_to_json(w.Sheets[n],{header:1,defval:""}));tax.push(dlParseTax(sh));continue}}
   const p=parse(await read(file));p?trades.push(...p):bad.push(file.name)}catch(e){bad.push(file.name)}}
 if(bad.length)alert("Could not read: "+bad.join(", "));
 if(tax.length)addTax(tax);
 const T=trades.length?save(trades):ls("dl_trades");
 if(T?.length&&(trades.length||tax.length))load(T);else render()};
const file0=onFile;onFile=async function(i){const files=[...i.files];if(!files.length||files[0].type.startsWith("image/"))return file0(i);
 if(files.length===1&&!/\.xlsx?$/i.test(files[0].name)&&!parse(await files[0].text()))return file0(i);
 if(files.length===1&&/\.xlsx?$/i.test(files[0].name)){await xl();const w=XLSX.read(await files[0].arrayBuffer());if(!w.SheetNames.some(n=>n.startsWith("Tradewise"))&&!parse(await read(files[0])))return file0(i)}
 i.value="";return dlImport(files)};
window.dlTrades=dlImport;window.dlTax=file=>dlImport([file]);
window.dlClear=()=>{if(!confirm("Remove all saved trades and tax reports from this browser? Your holdings list stays."))return;ls("dl_trades",[]);ls("dl_tax",null);render()};
const adder=()=>{const T=ls("dl_trades")||[],d=t=>new Date(t).toLocaleDateString("en-IN"),tx=ls("dl_tax");
 return`<div class="card"><label class="btn" style="display:inline-block;cursor:pointer">+ Add reports<input type="file" multiple accept=".csv,.tsv,.txt,.xlsx" style="display:none" onchange="const f=[...this.files];this.value='';dlImport(f)"></label><p class="d">Pick all tradebooks and Tax P&L files together, or add more later. New files are merged; repeats are skipped.</p>${T.length?`<p class="k">Saved: ${T.length} trades, ${d(T[0].d)} to ${d(T.at(-1).d)}.${tx?" Tax P&L: "+esc(tx.period)+".":""}</p><button class="chip" onclick="dlClear()">Clear saved reports</button>`:""}</div>`};
function card(){const T=ls("dl_trades");if(!T?.length)return"";const B=dlBuild(T,ls("dl_tax")),rows=Object.entries(B.booked).filter(([,b])=>b.intra||b.st||b.lt||b.unknown),sum=k=>rows.reduce((n,[,b])=>n+b[k],0),m=v=>`<span class="${v>=0?"up":"dn"}">${f(v)}</span>`,unk=rows.filter(([,b])=>b.unknown);
 return`<div class="card"><h3>Booked profit from your trades</h3><p>Short term ₹${m(sum("st"))}, long term ₹${m(sum("lt"))}, intraday ₹${m(sum("intra"))}. Before charges.</p>${unk.length?`<p class="wn">Cost unknown for some shares sold (import the Tax P&L in Investor desk, or older tradebooks): ${unk.map(([s,b])=>esc(s)+" "+f(b.unknown)).join(", ")}</p>`:""}
 <details><summary>Stock by stock</summary><div class="tw"><table><tr><th>Stock</th><th>Short</th><th>Long</th><th>Intraday</th></tr>${rows.map(([s,b])=>`<tr><td>${esc(s)}</td><td>${m(b.st)}</td><td>${m(b.lt)}</td><td>${m(b.intra)}</td></tr>`).join("")}</table></div></details>
 <p class="d">First bought, first sold. Bonus, splits and shares transferred in are not detected. File your return from your broker’s official tax report.</p><button class="btn" onclick="dlRebuild()">Rebuild holdings from trades</button></div>`}
window.dlRebuild=()=>load(ls("dl_trades"));
const render0=render;render=function(){render0();if(tab==="Portfolio"){$("pf")?.setAttribute("multiple","");$("pf")?.setAttribute("accept",".csv,.tsv,.txt,.xlsx,image/*");$("app").insertAdjacentHTML("afterbegin",adder());$("app").insertAdjacentHTML("beforeend",card())}};
})();
render();

;
/* ---- v27.js ---- */
// v27: bug fixes.
(()=>{
// History requests are shared between screens, and retried when the server says it is busy (60 a minute limit)
const f0=window.fetch.bind(window),seen=new Map(),wait=ms=>new Promise(r=>setTimeout(r,ms));
const again=async u=>{for(let i=0;;i++){const r=await f0(u);if(r.ok||![429,503].includes(r.status)||i>=3)return r;await wait(21000)}};
window.fetch=(u,o)=>{if(typeof u!=="string"||!u.startsWith("/api/history/")||o)return f0(u,o);
 if(!seen.has(u))seen.set(u,again(u).then(r=>{if(!r.ok)seen.delete(u);return r},e=>{seen.delete(u);throw e}));return seen.get(u).then(r=>r.clone())};
// A background refresh must not wipe what is being typed in My Analysis
let held=false;const render0=render;
const typing=()=>{const e=document.activeElement;return tab==="My Analysis"&&e?.tagName==="INPUT"&&/text|number|date/.test(e.type)};
render=function(){if(typing()){held=true;return}H.forEach(h=>h.s=h.s.replace(/-E$/,""));render0()};
document.addEventListener("focusout",()=>setTimeout(()=>{if(held&&!typing()){held=false;render()}},50));
// Risk card crashed when no holding had data
const risk0=riskCard;riskCard=P=>P.L.length?risk0(P):'<div class="card">Price data is not available for your holdings right now. Try again in a minute.</div>';
})();
render();

;
/* ---- v28.js ---- */
// v28: accessible tax ledger, dated FIFO estimates, and quantities in portfolio analysis.
(()=>{
const currentFY=()=>{const d=new Date(),y=d.getUTCFullYear()-(d.getUTCMonth()<3?1:0);return`${y}-${y+1}`};
const fyOf=d=>{const x=new Date(d),y=x.getUTCFullYear()-(x.getUTCMonth()<3?1:0);return`${y}-${y+1}`};
const fyLabel=k=>`FY ${k.slice(0,4)}–${k.slice(5)}`;
const settings=()=>({st:20,lt:12.5,exemption:125000,cess:4,...(ls("dl_tax_cfg")||{})});
const validTrades=T=>(window.dlAdjust?dlAdjust(T||[]):(T||[])).filter(t=>t&&t.s&&Number.isFinite(t.d)&&t.d>0&&t.q>0&&t.p>0).slice().sort((a,b)=>a.d-b.d);
const dayKey=d=>new Date(d).toISOString().slice(0,10);
const heldOverYear=(buy,sell)=>{
 const b=new Date(buy),s=new Date(sell),y=b.getUTCFullYear()+1,m=b.getUTCMonth(),day=b.getUTCDate();
 const last=new Date(Date.UTC(y,m+1,0)).getUTCDate(),cutoff=Date.UTC(y,m,Math.min(day,last));
 return sell>cutoff;
};
function ledger(T){
 const matches=[],openLots={},unknown=[];
 const by={};
 for(const t of validTrades(T)){(by[t.s]||=[]).push({...t})}
 const first=Math.min(...validTrades(T).map(t=>t.d)),old=((typeof ls==="function"&&ls("dl_tax")?.X)||[]).filter(x=>x.e&&Date.parse(x.e)<first&&!(Date.parse(x.x)<first));
 for(const [s,rows] of Object.entries(by)){
  // cost of shares bought before the tradebook starts, taken from the Tax P&L
  const lots=old.filter(x=>((typeof ls==="function"&&ls("dl_isin")||{})[x.i]||x.s)===s).sort((a,b)=>a.e.localeCompare(b.e)).map(x=>({s,q:x.q,p:x.b/x.q,d:Date.parse(x.e)}));
  const days={};
  for(const t of rows)(days[dayKey(t.d)]||=[]).push(t);
  for(const day of Object.keys(days).sort()){
   const B=days[day].filter(t=>t.buy),S=days[day].filter(t=>!t.buy),d=Date.parse(`${day}T00:00:00Z`);
   for(const x of S)for(const y of B){
    const n=Math.min(x.q,y.q);
    if(n>0){matches.push({s,d,q:n,p:x.p,b:y.p,e:d,term:"intraday",gain:n*(x.p-y.p)});x.q-=n;y.q-=n}
   }
   for(const x of S)while(x.q>1e-6&&lots.length){
    const l=lots[0],n=Math.min(x.q,l.q),gain=n*(x.p-l.p),term=heldOverYear(l.d,d)?"lt":"st";
    matches.push({s,d,q:n,p:x.p,b:l.p,e:l.d,term,gain});
    l.q-=n;x.q-=n;if(l.q<1e-6)lots.shift();
   }
   for(const x of S)if(x.q>1e-6)unknown.push({s,d,q:x.q,p:x.p});
   B.forEach(x=>{if(x.q>1e-6)lots.push({s,q:x.q,p:x.p,d})});
  }
  if(lots.length)openLots[s]=lots;
 }
 return{matches,openLots,unknown};
}
function due(g,stRate,ltRate,exemption,cessRate){
 const st=g.filter(x=>x.term==="st").reduce((n,x)=>n+x.gain,0);
 const lt=g.filter(x=>x.term==="lt").reduce((n,x)=>n+x.gain,0);
 const stTaxable=Math.max(0,st),ltTaxable=Math.max(0,lt-Math.max(0,-st)-exemption);
 const basic=stTaxable*stRate/100+ltTaxable*ltRate/100;
 return{st,lt,stTaxable,ltTaxable,basic,tax:basic*(1+cessRate/100)};
}
function selectedMatches(L,fy){return L.matches.filter(x=>fyOf(x.d)===fy&&x.term!=="intraday")}
function taxEstimate(symbol,qty,price,fy=currentFY()){
 const T=validTrades(ls("dl_trades")),L=ledger(T),held=(H||[]).filter(h=>h.s===symbol).reduce((n,h)=>n+h.q,0),lots=(L.openLots[symbol]||[]).map(x=>({...x})),out=[];
 if(!lots.length||held+1e-6<qty||Math.abs(lots.reduce((n,l)=>n+l.q,0)-held)>1e-6)return{unknown:true};
 let left=qty,d=Date.now();
 for(const l of lots){
  if(left<=1e-6)break;
  const n=Math.min(left,l.q);
  out.push({s:symbol,d,q:n,p:price,b:l.p,e:l.d,term:heldOverYear(l.d,d)?"lt":"st",gain:n*(price-l.p)});
  left-=n;
 }
 if(left>1e-6)return{unknown:true};
 const cfg=settings(),base=due(selectedMatches(L,fy),cfg.st,cfg.lt,cfg.exemption,cfg.cess),after=due([...selectedMatches(L,fy),...out],cfg.st,cfg.lt,cfg.exemption,cfg.cess);
 return{unknown:false,st:out.filter(x=>x.term==="st").reduce((n,x)=>n+x.gain,0),lt:out.filter(x=>x.term==="lt").reduce((n,x)=>n+x.gain,0),delta:after.tax-base.tax};
}
function preview(symbol,qty,price){
 const x=taxEstimate(symbol,qty,price);
 if(x.unknown)return`Tax impact unavailable: import complete dated trade history for ${esc(symbol)}.`;
 return`Estimated ${f(qty)} shares: short-term gain ₹${f(x.st)}, long-term gain ₹${f(x.lt)}; incremental tax about ₹${f(Math.max(0,x.delta))} including cess.`;
}
window.dlSellTaxPreview=preview;
window.dlTaxEngine={ledger,fyOf,heldOverYear,due,taxEstimate};

function taxPage(){
 const T=validTrades(ls("dl_trades")),L=ledger(T),cfg=settings(),years=[...new Set([currentFY(),...T.map(t=>fyOf(t.d))])].sort().reverse();
 const fy=ls("dl_tax_fy")||currentFY(),M=selectedMatches(L,fy),result=due(M,cfg.st,cfg.lt,cfg.exemption,cfg.cess);
 const cash=x=>`₹${f(x,2)}`,money=x=>`<span class="${x>=0?"up":"dn"}">${cash(x)}</span>`;
 const grouped={};M.forEach(x=>{const o=grouped[x.s]||={st:0,lt:0,units:0};o[x.term]+=x.gain;o.units+=x.q});
 const rows=Object.entries(grouped).sort((a,b)=>(b[1].st+b[1].lt)-(a[1].st+a[1].lt));
 const report=ls("dl_tax"),reports=report?`<div class="card"><h3>Imported broker tax report totals</h3><p class="d">These are the report totals saved in this browser; they are not added to the tradebook estimate below.</p><div class="grid"><div><div class="k">Equity short term</div>${money(report.st||0)}</div><div><div class="k">Equity long term</div>${money(report.lt||0)}</div><div><div class="k">Intraday</div>${money(report.intra||0)}</div><div><div class="k">STT paid</div>${cash(report.stt||0)}</div></div><p class="d">${esc(report.period||"Imported report")}</p></div>`:"";
 const importBox=`<div class="card"><h3>Import trade sheets and broker reports</h3><p class="d">Select one or more dated broker tradebooks (.csv/.tsv/.txt) and Zerodha Tax P&amp;L workbooks (.xlsx). They are stored only in this browser.</p><label class="btn" style="display:inline-block;cursor:pointer">Add reports<input type="file" multiple accept=".csv,.tsv,.txt,.xlsx" style="display:none" onchange="const files=[...this.files];this.value='';dlImport(files)"></label>${T.length?`<p class="k" style="margin-top:8px">${T.length} valid trade rows, ${dayKey(T[0].d)} to ${dayKey(T.at(-1).d)}.</p>`:""}</div>`;
 const settingsBox=`<div class="card"><h3>Estimate assumptions</h3><p class="d">Edit these rates to match the selected financial year and your circumstances. Defaults assume eligible listed-equity delivery trades subject to STT. Surcharge, non-equity assets, other income, deductions, brokerage and prior-year losses are not modelled.</p><div class="row"><label>Short-term rate %<input type="number" step="0.1" value="${cfg.st}" onchange="dlTaxSetting('st',this.value)"></label><label>Long-term rate %<input type="number" step="0.1" value="${cfg.lt}" onchange="dlTaxSetting('lt',this.value)"></label><label>Annual LTCG allowance ₹<input type="number" step="1000" value="${cfg.exemption}" onchange="dlTaxSetting('exemption',this.value)"></label><label>Cess %<input type="number" step="0.1" value="${cfg.cess}" onchange="dlTaxSetting('cess',this.value)"></label></div></div>`;
 const taxable=result.stTaxable*cfg.st/100+result.ltTaxable*cfg.lt/100;
 const trs=rows.map(([s,x])=>`<tr><td>${esc(s)}</td><td>${f(x.units,4)}</td><td>${money(x.st)}</td><td>${money(x.lt)}</td><td>${money(x.st+x.lt)}</td></tr>`).join("");
 return`${importBox}<div class="card"><h3>Capital gains ledger</h3><div class="row"><label>Financial year<select onchange="ls('dl_tax_fy',this.value);render()">${years.map(y=>`<option value="${y}" ${y===fy?"selected":""}>${fyLabel(y)}</option>`).join("")}</select></label><button class="btn" onclick="dlTaxExport()">Export ledger CSV</button></div><div class="grid" style="margin-top:12px"><div><div class="k">Net short-term gain/loss</div><div class="v">${money(result.st)}</div></div><div><div class="k">Net long-term gain/loss</div><div class="v">${money(result.lt)}</div></div><div><div class="k">Estimated tax before cess</div><div class="v">${cash(taxable)}</div></div><div><div class="k">Estimated tax incl. cess</div><div class="v">${cash(result.tax)}</div></div><div><div class="k">Unknown cost sales</div><div class="v">${L.unknown.filter(x=>fyOf(x.d)===fy).length}</div></div></div><p class="d">FIFO matching; ST losses offset ST gains and then LT gains. LT gains use the allowance above. Intraday profit is shown separately below and taxed under different rules. Estimates are not a tax return.</p><div class="tw"><table><tr><th>Stock</th><th>Matched units sold</th><th>Short-term</th><th>Long-term</th><th>Net</th></tr>${trs||'<tr><td colspan="5">No matched delivery sales in this year.</td></tr>'}</table></div>${L.unknown.some(x=>fyOf(x.d)===fy)?`<p class="wn">Some sales have no matching buy lot in the imported trade sheets. Import earlier purchase history or reconcile with your broker before relying on these totals.</p>`:""}</div>${rows.length?`<div class="card"><h3>Realised transactions</h3><div class="tw"><table><tr><th>Date sold</th><th>Stock</th><th>Units</th><th>Holding period</th><th>Sale value</th><th>Cost</th><th>Gain / loss</th></tr>${M.map(x=>`<tr><td>${dayKey(x.d)}</td><td>${esc(x.s)}</td><td>${f(x.q,4)}</td><td>${x.term==="st"?"Short":"Long"}</td><td>${cash(x.q*x.p)}</td><td>${cash(x.q*x.b)}</td><td>${money(x.gain)}</td></tr>`).join("")}</table></div></div>`:""}<div class="card"><h3>Tradebook-only transactions needing review</h3><p>Unmatched sells: ${L.unknown.filter(x=>fyOf(x.d)===fy).reduce((n,x)=>n+x.q,0)} units · intraday matched profit/loss: ${money(L.matches.filter(x=>fyOf(x.d)===fy&&x.term==="intraday").reduce((n,x)=>n+x.gain,0))}</p><p class="d">A complete return also needs salary and other income, deductions, tax regime, carry-forward losses, corporate actions, and broker charges. Reconcile this estimate with your broker’s annual tax report and a tax professional.</p></div>${reports}${settingsBox}`;
}
window.dlTaxSetting=(k,v)=>{const s=settings(),n=Number(v);if(!Number.isFinite(n)||n<0||n>1000000000){alert("Enter a valid non-negative value.");return}ls("dl_tax_cfg",{...s,[k]:n});render()};
window.dlTaxExport=()=>{
 const fy=ls("dl_tax_fy")||currentFY(),M=selectedMatches(ledger(ls("dl_trades")),fy),head=["financial_year","sale_date","symbol","quantity","holding_period","sale_value","cost_basis","gain_loss"];
 const csv=[head,...M.map(x=>[fy,dayKey(x.d),x.s,x.q,x.term,x.q*x.p,x.q*x.b,x.gain])].map(r=>r.map(v=>JSON.stringify(v)).join(",")).join("\n");
 const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv"}));a.download=`dalallens-tax-ledger-${fy}.csv`;a.click();URL.revokeObjectURL(a.href);
};
if(!MAIN.includes("Tax"))MAIN.push("Tax");
if(!EXTRA.includes("Tax"))EXTRA.push("Tax");
if(!TABS.includes("Tax"))TABS.push("Tax");
if(typeof ICON!=="undefined")ICON.Tax="🧾";
const render0=render;
render=function(){if(tab==="Tax"){nav();$("app").innerHTML=taxPage();return}render0()};
nav();
})();

;
/* ---- v29.js ---- */
// v29: your own portfolio rules, monthly money allocator, and tax on suggested sales.
(()=>{
const card0=actCard;actCard=x=>{const h=card0(x);return/TRIM|EXIT/.test(x.act)&&x.q?h.replace(/<\/div>$/,`<p class="wn">${dlSellTaxPreview(x.h.s,x.q,x.at||x.a.price)}</p></div>`):h};
const cfg=()=>({amount:10000,stock:10,sector:30,count:20,target:{},...(ls("dl_rules")||{})});
window.dlRule=(k,v,s)=>{const c=cfg();if(s){v===""?delete c.target[s]:c.target[s]=Math.max(0,+v||0)}else c[k]=Math.max(0,+v||0);ls("dl_rules",c);render()};

function build(P){const c=cfg(),L=P.L,total=P.total+c.amount,sec={};L.forEach(x=>{if(!isFund(x.h.s))sec[x.s.sector]=(sec[x.s.sector]||0)+x.val});
 const set=L.filter(x=>c.target[x.h.s]!=null),used=set.reduce((n,x)=>n+c.target[x.h.s],0),auto=Math.min(c.stock,Math.max(0,100-used)/Math.max(1,L.length-set.length));
 const R=L.map(x=>{const t=c.target[x.h.s]??auto,fund=isFund(x.h.s),why=fund?"":x.s.signals?.includes("red_flag")?"results warning":x.a.ctx.dirs.M<0?"monthly chart is weak":"";return{x,t,fund,why,gap:t/100*total-x.val}}).sort((a,b)=>b.gap-a.gap);
 let left=c.amount;const buys=[];
 for(const r of R){if(r.gap<=0||r.why)continue;const p=r.x.a.price;let room=Math.min(r.gap,left);
  if(!r.fund){room=Math.min(room,c.stock/100*total-r.x.val,c.sector/100*total-(sec[r.x.s.sector]||0))}
  const q=Math.floor(room/p);if(q<1)continue;left-=q*p;if(!r.fund)sec[r.x.s.sector]+=q*p;buys.push({...r,q,cost:q*p})}
 const inp=(k,t)=>`<label class="k">${t}<input type="number" min="0" value="${c[k]}" onchange="dlRule('${k}',this.value)" style="width:110px"></label>`;
 const over=L.filter(x=>!isFund(x.h.s)&&x.w>c.stock).map(x=>`${esc(x.h.s)} ${f(x.w,1)}%`),osec=Object.entries(P.sec).filter(([n,w])=>n!=="Other"&&w>c.sector).map(([n,w])=>`${esc(n)} ${f(w)}%`);
 return`<div class="card"><h3>My rules</h3><div class="row">${inp("amount","Money to invest now ₹")}${inp("stock","Most in one stock %")}${inp("sector","Most in one sector %")}${inp("count","Most holdings")}</div>
 <p>${L.length} holdings of ${c.count} allowed.${L.length>=c.count?" Add to what you own before buying a new name.":""}</p>${over.length?`<p class="wn">Over your stock limit: ${over.join(", ")}</p>`:""}${osec.length?`<p class="wn">Over your sector limit: ${osec.join(", ")}</p>`:""}${used>100?`<p class="wn">Your targets add to ${f(used)}%. Keep them within 100%.</p>`:""}</div>
 <div class="card"><h3>Where to put ₹${f(c.amount)}</h3>${buys.map(b=>`<div><b>Buy ${b.q} ${esc(b.x.h.s)}</b> at about ${rs(b.x.a.price)} = ₹${f(b.cost)} (${f(b.x.w,1)}% → ${f((b.x.val+b.cost)/total*100,1)}%)</div>`).join("")||"<p>Nothing fits your rules now. Keep the cash.</p>"}<p>Left as cash: <b>₹${f(left)}</b></p><p class="d">Fills the biggest gaps to target first. Weak or warned stocks are skipped.</p></div>
 <div class="card"><h3>My target for each holding</h3><p class="d">Leave blank for an automatic equal share (${f(auto,1)}%).</p><div class="tw"><table><tr><th>Holding</th><th>Units</th><th>Now</th><th>Target %</th></tr>${[...L].map(x=>{const r=R.find(r=>r.x===x);return`<tr><td>${esc(x.h.s)}${r.why?`<br><span class="k">${r.why}</span>`:""}</td><td>${f(x.h.q)}</td><td>${f(x.w,1)}%</td><td><input type="number" min="0" data-s="${esc(x.h.s)}" value="${c.target[x.h.s]??""}" onchange="dlRule('',this.value,this.dataset.s)" style="width:70px"></td></tr>`}).join("")}</table></div></div>`}

const tab0=myTab;myTab=function(){const on=MA.v==="build";if(on)MA.v="plan";let h=tab0();if(on)MA.v="build";
 if(!h.startsWith('<div class="row">'))return h;const end=h.indexOf("</div>"),b=`<button class="chip ${on?"on":""}" onclick="MA.v='build';render()">My rules and monthly buy</button>`;
 return on?h.slice(0,end).replaceAll("chip on","chip")+b+"</div>"+build(ltPlan()):h.slice(0,end)+b+h.slice(end)};
})();
render();

;
/* ---- v30.js ---- */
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

;
/* ---- v31.js ---- */
// v31: when each stock tends to do well (festive, wedding, summer, monsoon, budget, year-end), and how cyclical it is, from its own price history.
(()=>{
const MN="Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" "),HC={};
const WIN=[["Festive season","Sep–Nov",[[9,0],[10,0],[11,0]]],["Wedding season","Nov–Feb",[[11,0],[12,0],[1,1],[2,1]]],["Summer","Mar–Jun",[[3,0],[4,0],[5,0],[6,0]]],["Monsoon","Jun–Sep",[[6,0],[7,0],[8,0],[9,0]]],["Budget","Jan–Feb",[[1,0],[2,0]]],["Year end","Dec",[[12,0]]]];
const hist=k=>{if(!(k in HC)){HC[k]=null;fetch("/api/history/"+encodeURIComponent(k)).then(r=>r.ok?r.json():Promise.reject()).then(x=>HC[k]=x).catch(()=>HC[k]={err:1}).finally(()=>{clearTimeout(hist.t);hist.t=setTimeout(()=>{render();fill()},400)})}return HC[k]};
const key=t=>new Date(t*1000+198e5).toISOString().slice(0,7);
function series(h){const m=new Map(),p=h?.monthly||[];for(let i=1;i<p.length;i++)if(p[i][0]-p[i-1][0]<35*864e5/1000*1.1)m.set(key(p[i][0]),(p[i][1]/p[i-1][1]-1)*100);return m}
const comp=(m,y,months)=>{let v=1;for(const[mo,o]of months){const r=m.get(`${y+o}-${String(mo).padStart(2,"0")}`);if(r==null)return null;v*=1+r/100}return(v-1)*100};
const med=a=>{const s=[...a].sort((x,y)=>x-y),n=s.length;return n?(s[(n-1)>>1]+s[n>>1])/2:0};
function stats(m,b,months,lastYear){const R=[];for(let y=lastYear-11;y<=lastYear;y++){const r=comp(m,y,months);if(r==null)continue;const n=b?comp(b,y,months):null;R.push({r,x:n==null?null:r-n})}
 const X=R.filter(x=>x.x!=null);return{n:R.length,up:R.filter(x=>x.r>0).length,med:med(R.map(x=>x.r)),beat:X.filter(x=>x.x>0).length,nb:X.length}}
const rate=s=>s.n<6?0:s.up/s.n>=.7&&s.med>2?1:s.up/s.n<=.3&&s.med<-1?-1:0;
function windows(k){const h=hist(k);if(!h||h.err)return null;const m=series(h),B=hist("NIFTYBEES"),b=B&&!B.err?series(B):null,ly=new Date().getFullYear()-1;
 return WIN.map(([name,r,mo])=>({name,r,...stats(m,b,mo,ly)}))}
function next3(k){const h=hist(k);if(!h||h.err)return null;const m=series(h),b=(()=>{const B=hist("NIFTYBEES");return B&&!B.err?series(B):null})(),now=new Date(),mo=[1,2,3].map(i=>{const t=new Date(now.getFullYear(),now.getMonth()+i,1);return[t.getMonth()+1,t.getFullYear()-now.getFullYear()]});
 const s=stats(m,b,mo,now.getFullYear()-1-(mo[2][1]?0:0));return{...s,label:mo.map(x=>MN[x[0]-1]).join(" "),rate:rate(s)}}
function cycle(k){const h=hist(k);if(!h||h.err)return null;const m=series(h),B=hist("NIFTYBEES"),b=B&&!B.err?series(B):null,ks=[...m.keys()];if(ks.length<36)return null;
 let beta=null,down=null;if(b){const c=ks.filter(x=>b.has(x)),sx=c.map(x=>m.get(x)),bx=c.map(x=>b.get(x)),mx=sx.reduce((a,v)=>a+v,0)/c.length,mb=bx.reduce((a,v)=>a+v,0)/c.length;
  const cov=c.reduce((a,_,i)=>a+(sx[i]-mx)*(bx[i]-mb),0),va=c.reduce((a,_,i)=>a+(bx[i]-mb)**2,0);beta=va?cov/va:null;const d=c.filter((_,i)=>bx[i]<0);if(d.length>=6)down=d.reduce((a,x)=>a+m.get(x),0)/d.reduce((a,x)=>a+b.get(x),0)*100}
 let v=100,pk=100,dd=0;ks.forEach(x=>{v*=1+m.get(x)/100;pk=Math.max(pk,v);dd=Math.max(dd,(1-v/pk)*100)});
 const A=Object.entries(h.annual||{}).sort().map(e=>e[1].NetIncome).filter(x=>x!=null),fell=A.slice(1).filter((x,i)=>x<A[i]).length;
 const label=beta==null?"":beta>=1.2||dd>=55?"Swings a lot: behaves like a cyclical":beta<=.8&&dd<40?"Steadier than the market: defensive-type":"Moves roughly with the market";
 return{beta,down,dd,fell,ny:Math.max(0,A.length-1),label}}

const tone=s=>rate(s)>0?"up":rate(s)<0?"dn":"";
function body(k){const W=windows(k),C=cycle(k);if(!W)return'<p class="d">Loading price history…</p>';
 const best=[...W].filter(w=>w.n>=6).sort((a,b)=>b.up/b.n-a.up/a.n||b.med-a.med)[0];
 return`${C?`<p><b>${C.label||"Cycle profile"}.</b> ${C.beta!=null?`Beta ${f(C.beta,2)} (1 is the market). `:""}${C.down!=null?`In months Nifty fell, it moved about ${f(C.down)}% as much. `:""}Worst fall from a peak: ${f(C.dd)}%.${C.ny?` Yearly profit fell in ${C.fell} of ${C.ny} years.`:""}</p>`:""}
 <div class="tw"><table><tr><th>When</th><th>Rose in</th><th>Typical</th><th>Beat Nifty</th></tr>${W.map(w=>`<tr><td>${w.name}<br><span class="k">${w.r}</span></td><td class="${tone(w)}">${w.n?w.up+" of "+w.n+" yrs":"–"}</td><td>${w.n?f(w.med,1)+"%":"–"}</td><td>${w.nb?w.beat+" of "+w.nb:"–"}</td></tr>`).join("")}</table></div>
 ${best&&rate(best)>0?`<p>Strongest window: <b>${best.name}</b> (${best.r}). Many investors build positions a month or two before it, not inside it.</p>`:'<p class="d">No window stands out for this stock.</p>'}
 <p class="d">From up to 12 years of month-end prices. Windows overlap, so they are not independent. Results season and policy moves are not separated out. Past patterns often fail.</p>`}
function fill(){const e=$("spcy");if(e)e.innerHTML=body(SP.sym)}

// One line for recommendation cards: next three months for that stock
const btn0=stockBtn;stockBtn=k=>{const n=next3(k);return(n&&n.n>=6?`<p class="k ${n.rate<0?"dn":""}">Next 3 months (${n.label}): rose in ${n.up} of ${n.n} years, typical ${f(n.med,1)}%${n.rate>0?". Historically strong.":n.rate<0?". Historically weak, so stagger any buying.":"."}</p>`:"")+btn0(k)};
const draw0=spDraw;spDraw=function(){draw0();const e=$("spc");if(e)e.insertAdjacentHTML("afterend",`<div class="card"><h3>Cycles and festivals</h3><div id="spcy">${body(SP.sym)}</div></div>`)};

function calendar(P){const now=new Date().getMonth(),rows=P.L.map(x=>({x,W:windows(x.h.s),n:next3(x.h.s)})),rk={1:"Historically strong",0:"Mixed",[-1]:"Historically weak"};
 const cell=(w)=>`<td class="${tone(w)}" style="text-align:center">${w.n?w.up+"/"+w.n:"–"}</td>`;
 return`<div class="card"><h3>Season calendar for your holdings</h3><p class="d">How many years each stock rose in each window. Loading fills in as history arrives.</p><div class="tw"><table><tr><th>Stock</th><th>Units</th>${WIN.map(w=>`<th>${w[0].split(" ")[0]}<br><span class="k">${w[1]}</span></th>`).join("")}</tr>${rows.map(({x,W})=>`<tr><td>${esc(x.h.s)}</td><td>${f(x.h.q)}</td>${W?W.map(cell).join(""):'<td colspan="6" class="d">loading…</td>'}</tr>`).join("")}</table></div></div>
 ${[1,-1,0].map(r=>{const g=rows.filter(o=>o.n&&o.n.n>=6&&o.n.rate===r);return g.length?`<div class="card"><h3>Next 3 months: ${rk[r]} (${g.length})</h3>${g.map(o=>`<div><b>${esc(o.x.h.s)}</b> rose in ${o.n.up} of ${o.n.n} years, typical ${f(o.n.med,1)}%${r<0?" · avoid chasing it now":r>0?" · good time to plan top-ups":""}</div>`).join("")}</div>`:""}).join("")}
 <div class="card"><h3>Cycle type of your holdings</h3>${rows.map(({x})=>{const c=cycle(x.h.s);return c?`<div><b>${esc(x.h.s)}</b> ${c.label||""}${c.beta!=null?`, beta ${f(c.beta,2)}`:""}, worst fall ${f(c.dd)}%</div>`:""}).join("")||'<p class="d">Loading…</p>'}<p class="d">Mix steady and cyclical holdings so one economic phase does not hit everything.</p></div>`}
const tab0=myTab;myTab=function(){const on=MA.v==="season";if(on)MA.v="plan";let h=tab0();if(on)MA.v="season";
 if(!h.startsWith('<div class="row">'))return h;const end=h.indexOf("</div>"),b=`<button class="chip ${on?"on":""}" onclick="MA.v='season';render()">Season calendar</button>`;
 return on?h.slice(0,end).replaceAll("chip on","chip")+b+"</div>"+calendar(ltPlan()):h.slice(0,end)+b+h.slice(end)};
window.dlSeason={windows,next3,cycle};
})();
render();

;
/* ---- v32.js ---- */
// v32: results history (every period the data source has, plus a Screener.in Excel import for 10+ years), YoY, EPS, PE against sector PE.
(()=>{
const HF={},cr=1e7,fin=()=>ls("dl_fin")||{};
const load=k=>{if(!(k in HF)){HF[k]=null;fetch("/api/history/"+encodeURIComponent(k)).then(r=>r.ok?r.json():Promise.reject()).then(x=>HF[k]=x).catch(()=>HF[k]={err:1}).finally(()=>{clearTimeout(load.t);load.t=setTimeout(fillFin,300)})}return HF[k]};
const rowsOf=o=>Object.entries(o||{}).map(([d,v])=>({d,s:v.TotalRevenue!=null?v.TotalRevenue/cr:null,n:v.NetIncome!=null?v.NetIncome/cr:null,e:v.BasicEPS??v.DilutedEPS??null,o:v.TotalRevenue>0&&(v.OperatingIncome??v.EBIT)!=null?(v.OperatingIncome??v.EBIT)/v.TotalRevenue*100:null})).filter(r=>r.s!=null||r.n!=null);
const yoy=(R,q)=>{R=[...R].sort((a,b)=>a.d.localeCompare(b.d));return R.map((r,i)=>{const p=q?R.find(x=>Math.abs(Date.parse(r.d)-Date.parse(x.d)-365*864e5)<25*864e5):R[i-1],g=(a,b)=>p&&p[b]>0&&r[b]!=null?(r[b]/p[b]-1)*100:null;return{...r,ys:g(0,"s"),yn:g(0,"n")}}).reverse()};
const merge=(a,b)=>{const m=new Map();[...a,...b].forEach(r=>m.set(r.d.slice(0,7),{...(m.get(r.d.slice(0,7))||{}),...r}));return[...m.values()]};
function data(k){const h=load(k),S=fin()[k]||{},ya=rowsOf(h?.annual),yq=rowsOf(h?.quarterly);return{A:merge(yq.length||ya.length?ya:[],S.A||[]),Q:merge(yq,S.Q||[]),h,imp:!!S.A}}
window.dlSectorPE=s=>{const x=get(s),a=D.stocks.filter(y=>y.sector===x?.sector&&y.pe>0&&y.pe<200&&y.symbol!==s).map(y=>y.pe).sort((p,q)=>p-q);return a.length>=3?a[a.length>>1]:null};
const cell=(v,d=1,s="")=>v==null?"–":f(v,d)+s,g=v=>v==null?"–":`<span class="${v>=0?"up":"dn"}">${f(v,0)}%</span>`;
const table=(R,t)=>R.length?`<div class="tw"><table><tr><th>${t}</th><th>Sales ₹cr</th><th>YoY</th><th>Profit ₹cr</th><th>YoY</th><th>EPS ₹</th><th>OPM</th></tr>${R.map(r=>`<tr><td>${r.d.slice(0,10)}</td><td>${cell(r.s,0)}</td><td>${g(r.ys)}</td><td>${cell(r.n,0)}</td><td>${g(r.yn)}</td><td>${cell(r.e,2)}</td><td>${cell(r.o,0,"%")}</td></tr>`).join("")}</table></div>`:'<p class="d">No data.</p>';

function fv(k){const s=get(k),a=DP[k],d=data(k),A=yoy(d.A,0),Q=yoy(d.Q,1),p=a&&!a.err?a.price:s?.price,ttm=Q.length>=4&&Q.slice(0,4).every(r=>r.e!=null)?Q.slice(0,4).reduce((n,r)=>n+r.e,0):null,eps=ttm??A[0]?.e??null,pe=s?.pe??(eps>0&&p?p/eps:null),sp=dlSectorPE(k);
 return`<div class="g3"><div><span class="k">PE</span><b>${cell(pe)}</b></div><div><span class="k">Sector PE</span><b>${cell(sp)}</b></div><div><span class="k">EPS ${ttm!=null?"(last 4 qtrs)":""}</span><b>${cell(eps,2)}</b></div></div>${pe&&sp?`<p>${pe>sp*1.2?"Priced above its sector":pe<sp*.8?"Priced below its sector":"Priced near its sector"} (${f(pe/sp*100-100,0)}%). A lower PE is not always cheaper: check growth.</p>`:""}
 <p class="k">Sales growth ${cell(s?.salesGrowth,0,"%")}, profit growth ${cell(s?.profitGrowth,0,"%")}, return on equity ${cell(s?.roe,0,"%")}.</p>`}
function body(k){const d=data(k);if(!d.h)return'<p class="d">Loading results…</p>';const A=yoy(d.A,0),Q=yoy(d.Q,1);
 return`${fv(k)}<h3>Quarterly (${Q.length})</h3>${table(Q,"Quarter end")}<h3>Yearly (${A.length})</h3>${table(A,"Year end")}
 <p class="d">${d.imp?"Includes your imported Screener.in history.":"The free data source returns only the latest 4–5 years and 5 quarters."} For results since listing, import the company’s Excel export from Screener.in (Export to Excel on the company page).</p>
 <label class="k">Import Screener.in Excel for ${esc(k)}<input type="file" accept=".xlsx" onchange="dlFin('${esc(k)}',this.files[0])"></label>`}
function fillFin(){const e=$("spfin");if(e)e.innerHTML=body(SP.sym)}

// Screener.in "Data Sheet": annual and quarterly blocks, read by row labels
const eps=(cr_,n)=>n>1e6?cr_*1e7/n:cr_/n; // shares are an actual count, or in crore
window.dlFin=async(sym,file)=>{try{await xl();const w=XLSX.read(await file.arrayBuffer(),{cellDates:true}),sh=w.Sheets["Data Sheet"]||w.Sheets[w.SheetNames[0]],M=XLSX.utils.sheet_to_json(sh,{header:1,defval:""});
 const dt=v=>v instanceof Date?v.toISOString().slice(0,10):typeof v==="number"?new Date(Math.round((v-25569)*864e5)).toISOString().slice(0,10):isNaN(Date.parse(v))?null:new Date(Date.parse(v)).toISOString().slice(0,10);
 let sec="",out={A:[],Q:[]},cur=null,sh2=null;
 for(const r of M){const l=String(r[0]).trim().toLowerCase();if(/^(profit & loss|quarters|balance sheet|cash flow|price|derived)/.test(l)){sec=l;cur=null;continue}
  if(l==="report date"){const D=r.slice(1).map(dt);cur={D,rows:{}};if(sec.startsWith("profit"))cur.t="A";else if(sec.startsWith("quarters"))cur.t="Q";else if(sec.startsWith("balance"))cur.t="B";else cur=null;if(cur)(cur.t==="B"?out:out)[cur.t]=cur;continue}
  if(cur&&l)cur.rows[l]=r.slice(1)}
 const P=t=>{const c=out[t];if(!c?.rows)return[];const get1=n=>c.rows[n]||[],S=get1("sales"),N=get1("net profit"),OP=get1("operating profit");
  return c.D.map((d,i)=>d&&S[i]!==""&&S[i]!=null?{d,s:+S[i],n:N[i]===""?null:+N[i],e:null,o:OP[i]!==""&&OP[i]!=null&&+S[i]>0?+OP[i]/+S[i]*100:null}:null).filter(Boolean)};
 const B=out.B,shares=B?.rows["no. of equity shares"];const A=P("A");if(shares)A.forEach(r=>{const i=B.D.findIndex(d=>d&&d.slice(0,7)===r.d.slice(0,7)),n=i>=0?+shares[i]:null;if(n>0&&r.n!=null)r.e=eps(r.n,n)});
 const Q=P("Q"),last=shares?+shares.filter(x=>x!=="").at(-1):null;if(last>0)Q.forEach(r=>{if(r.n!=null)r.e=eps(r.n,last)});
 if(!A.length&&!Q.length)throw 0;const all=fin();all[sym]={A,Q};ls("dl_fin",all);fillFin()}catch(e){alert("Could not read this file. Use the Excel from Screener.in (Export to Excel) for this company.")}};

const draw0=spDraw;spDraw=function(){draw0();const e=$("spc");if(e)e.insertAdjacentHTML("afterend",`<div class="card"><h3>Results history and valuation</h3><div id="spfin">${body(SP.sym)}</div></div>`)};
})();
render();

;
/* ---- v33.js ---- */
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

;
/* ---- v35.js ---- */
// v35: check the portfolio against the broker's own Holdings file, and copy the broker's units and average cost where they differ.
(()=>{
const BR={rows:null,name:""},num=v=>+String(v??"").replace(/[₹,\s]/g,"")||0,cash=v=>(v<0?"−":"")+"₹"+f(Math.abs(v));
const split=l=>(l.match(/("([^"]|"")*"|[^,\t]*)(?=[,\t]|$)/g)||[]).map(c=>c.replace(/^"|"$/g,"").replace(/""/g,'"').trim());
function read(rows){const hi=rows.findIndex(r=>r.some(c=>/^(instrument|symbol|trading ?symbol)$/i.test(c))&&r.some(c=>/qty|quantity/i.test(c)));if(hi<0)return null;
 const h=rows[hi].map(c=>c.toLowerCase().replace(/[ .]/g,"_")),c=(...n)=>h.findIndex(x=>n.some(y=>x.startsWith(y))),is=c("instrument","symbol","tradingsymbol"),iq=c("qty","quantity_available","quantity"),ia=c("avg_cost","average_price","avg"),il=c("ltp","previous_closing","prev"),ii=c("isin");
 return rows.slice(hi+1).map(r=>({s:String(r[is]||"").toUpperCase().replace(/-E$/,"").trim(),i:ii>=0?r[ii]:"",q:num(r[iq])+(h.includes("quantity_long_term")?num(r[h.indexOf("quantity_long_term")]):0),a:num(r[ia]),l:il>=0?num(r[il]):0})).filter(x=>x.s&&x.q>0&&x.a>0)}
window.dlBroker=async file=>{try{let rows;if(/\.xlsx?$/i.test(file.name)){await xl();const w=XLSX.read(await file.arrayBuffer());rows=w.SheetNames.flatMap(n=>XLSX.utils.sheet_to_json(w.Sheets[n],{header:1,defval:""}).map(r=>r.map(String)))}else rows=(await file.text()).split(/\r?\n/).map(split);
 const R=read(rows);if(!R?.length)throw 0;BR.rows=R;BR.name=file.name;{const m={};R.forEach(x=>x.l>0&&(m[canon(x)]={p:x.l,d:Date.now()}));ls("dl_ltp",m)}render()}catch(e){alert("Could not read this file. Use the Holdings download from Zerodha Console or Kite (CSV or Excel).")}};
const price=s=>dlPx(s)||(deep(s)&&!deep(s).err?deep(s).price:get(s)?.price)||0;
const canon=x=>(ls("dl_isin")||{})[x.i]||x.s;
window.dlBrokerApply=()=>{if(!BR.rows||!confirm("Replace your units and average cost with the broker's figures? Stocks the broker does not list will be removed."))return;
 const old=new Map(H.map(h=>[h.s,h])),next=BR.rows.map(b=>{const s=canon(b),o=old.get(s)||old.get(b.s);return{s,q:b.q,a:b.a,d:o?.d||""}});H.splice(0,H.length,...next);ls("dl_holds",H);BR.rows=null;render()};
const card=()=>{const up=`<label class="k">Holdings file from Zerodha (CSV or Excel)<input type="file" accept=".csv,.xlsx,.xls" onchange="dlBroker(this.files[0])"></label><details style="margin-top:8px"><summary class="k">Or paste the Holdings list from Console</summary><textarea id="bp" rows="6" style="width:100%" placeholder="Qty. 30 • Buy avg. 1,014.32 ..."></textarea><button class="btn" onclick="dlBrokerPaste()">Read pasted holdings</button></details>`;
 if(!BR.rows)return`<div class="card"><h3>Check against your broker</h3><p class="d">In Zerodha, open Holdings and download the file. The portal compares units, average cost and value for each stock and shows what is different.</p>${up}</div>`;
 const A=new Map(H.map(h=>[h.s,h])),seen=new Set();let ai=0,bi=0,av=0,bv=0,pd=0;
 const rows=BR.rows.map(b=>{const s=canon(b),m=A.get(s)||A.get(b.s);seen.add(m?.s);const p=price(m?.s||s),q=m?.q||0,a=m?.a||0;ai+=q*a;bi+=b.q*b.a;av+=q*p;bv+=b.q*(b.l||p);pd+=q*(p-(b.l||p));return{s,q,a,b,p,dq:q-b.q,da:a-b.a}});
 const extra=H.filter(h=>!seen.has(h.s));extra.forEach(h=>{ai+=h.q*h.a;av+=h.q*price(h.s)});
 const bad=rows.filter(r=>Math.abs(r.dq)>1e-6||Math.abs(r.da)>.5||!r.q);
 return`<div class="card"><h3>Check against ${esc(BR.name)}</h3><div class="g3"><div><span class="k">Invested</span><b>${cash(ai)}</b><span class="k">Broker ${cash(bi)}</span></div><div><span class="k">Current value</span><b>${cash(av)}</b><span class="k">Broker ${cash(bv)}</span></div><div><span class="k">Difference</span><b>${cash(ai-bi)}</b><span class="k">${cash(av-bv)}</span></div></div>
 <p class="d">Price timing: our prices differ from the broker's last price by about ${cash(pd)} in total. Units or average cost differences are listed below.</p>
 ${bad.length||extra.length?`<div class="tw"><table><tr><th>Stock</th><th>Units: portal / broker</th><th>Avg: portal / broker</th></tr>${bad.map(r=>`<tr><td>${esc(r.s)}</td><td class="${r.dq?"dn":""}">${f(r.q,2)} / ${f(r.b.q,2)}</td><td class="${Math.abs(r.da)>.5?"dn":""}">${f(r.a,2)} / ${f(r.b.a,2)}</td></tr>`).join("")}${extra.map(h=>`<tr><td>${esc(h.s)}</td><td class="dn">${f(h.q,2)} / not at broker</td><td>${f(h.a,2)}</td></tr>`).join("")}</table></div><button class="btn" onclick="dlBrokerApply()">Use the broker's units and average cost</button>`:'<p class="up"><b>Everything matches.</b></p>'}
 <p class="d">Common causes: shares bought before your first tradebook, bonus or split not detected, a renamed stock, or the broker's different average-cost method.</p><button class="chip" onclick="BR.rows=null;render()">Close</button></div>`};
const r0=render;render=function(){r0();if(tab==="Portfolio")$("app")?.insertAdjacentHTML("afterbegin",card())};
window.BR=BR;
})();
render();

;
/* ---- v36.js ---- */
// v36: trade-based analytics. Real XIRR from every cash flow, booked vs open profit, concentration, holdings export.
(()=>{
const px=s=>dlPx(s)||(deep(s)&&!deep(s).err?deep(s).price:get(s)?.price)||0,DAY=864e5,cash=v=>(v<0?"−":"")+"₹"+f(Math.abs(v),0),pc=v=>v==null?"–":f(v*100,1)+"%";
const xirr=F=>{F=F.filter(x=>x.a);if(F.length<2||!F.some(x=>x.a<0)||!F.some(x=>x.a>0))return null;const t0=Math.min(...F.map(x=>x.t));if((Math.max(...F.map(x=>x.t))-t0)/DAY<30)return null;
 const n=r=>F.reduce((s,x)=>s+x.a/Math.pow(1+r,(x.t-t0)/DAY/365),0);let lo=-.95,hi=20;if(n(lo)*n(hi)>0)return null;for(let i=0;i<100;i++){const m=(lo+hi)/2;n(lo)*n(m)<=0?hi=m:lo=m}return(lo+hi)/2};
window.dlExportHold=()=>{const T=ls("dl_trades")||[],B=dlBuild(T,ls("dl_tax")),c="Symbol,Qty,Avg price,Buy date\n"+B.hold.map(h=>[h.s,h.q,h.a,h.d].join(",")).join("\n"),a=document.createElement("a");a.href=URL.createObjectURL(new Blob([c],{type:"text/csv"}));a.download="holdings.csv";a.click()};
const card=()=>{const T=ls("dl_trades")||[];if(!T.length)return"";const B=dlBuild(T,ls("dl_tax")),now=Date.now(),by={},all=[];
 T.forEach(t=>{const x={t:t.d,a:(t.buy?-1:1)*t.q*t.p};(by[t.s]||=[]).push(x);all.push(x)});
 let inv=0,val=0;const rows=B.hold.map(h=>{const p=px(h.s),v=h.q*p,c=h.q*h.a,b=B.booked[h.s]||{};inv+=c;val+=v;return{h,p,v,c,re:(b.intra||0)+(b.st||0)+(b.lt||0),x:p?xirr([...by[h.s],{t:now,a:v}]):null}}).sort((a,b)=>b.v-a.v);
 const booked=Object.values(B.booked).reduce((n,b)=>n+b.intra+b.st+b.lt,0),W=rows.map(r=>val?r.v/val:0),top5=W.slice(0,5).reduce((n,w)=>n+w,0),eff=1/(W.reduce((n,w)=>n+w*w,0)||1),big=rows.filter((r,i)=>W[i]>.12).map(r=>r.h.s);
 return`<div class="card"><h3>Portfolio analytics from your trades</h3><div class="g3"><div><span class="k">Open profit</span><b class="${val>=inv?"up":"dn"}">${cash(val-inv)}</b><span class="k">${pc(inv?(val-inv)/inv:null)} on ${cash(inv)}</span></div><div><span class="k">Booked profit</span><b class="${booked>=0?"up":"dn"}">${cash(booked)}</b><span class="k">Before charges</span></div><div><span class="k">XIRR, all trades</span><b>${pc(xirr([...all,{t:now,a:val}]))}</b><span class="k">Annualised</span></div></div>
 <p class="d">Top 5 stocks are ${f(top5*100,0)}% of the portfolio. It behaves like about ${f(eff,1)} equal-sized holdings.${big.length?` Above 12% each: ${big.map(esc).join(", ")}.`:""}</p>
 <div class="tw"><table><tr><th>Stock</th><th>Units</th><th>Avg</th><th>LTP</th><th>Value</th><th>Weight</th><th>Open P&amp;L</th><th>Booked</th><th>XIRR</th></tr>${rows.map((r,i)=>`<tr><td>${esc(r.h.s)}</td><td>${f(r.h.q,2)}</td><td>${f(r.h.a,2)}</td><td>${r.p?f(r.p,2):"–"}</td><td>${cash(r.v)}</td><td>${f(W[i]*100,1)}%</td><td class="${r.v>=r.c?"up":"dn"}">${r.p?cash(r.v-r.c):"–"}</td><td class="${r.re>=0?"up":"dn"}">${cash(r.re)}</td><td>${pc(r.x)}</td></tr>`).join("")}</table></div>
 <p class="d">XIRR uses your real purchase and sale dates and amounts, so it is only meaningful after a few months. Bonus shares carry nil cost.</p><button class="btn" onclick="dlExportHold()">Export holdings CSV</button></div>`};
const r0=render;render=function(){r0();if(tab==="Portfolio")$("app")?.insertAdjacentHTML("afterbegin",card())};
})();
render();

;
/* ---- v37.js ---- */
// v37: one price for every screen. Live quote for every holding, broker LTP (file or pasted Console list), never a silent cost fallback.
(()=>{
const HQ={},AL={SBINIFTY50:["SETFNIF50"],SETFNIF50:["SBINIFTY50"]},N=v=>+String(v).replace(/,/g,"");let busy=0,tried=0;
const mode=()=>ls("dl_pxsrc")||"live",bl=s=>(ls("dl_ltp")||{})[s],uni=s=>get(s)?.price??window.dlAll?.[s]?.p;
const qd=q=>q?.t?new Date(q.t+19800000).toISOString().slice(0,10):"";
window.dlPx=s=>{const b=bl(s),q=HQ[s],u=uni(s);if(mode()==="broker"&&b&&b.d>=(q?.t||0))return b.p;
 if(q&&q.c&&!isOpen()&&q.cd===qd(q))return q.c;return q?.p||u||b?.p||0};
window.dlParseConsole=t=>String(t).split(/(?=Qty\.\s*[\d,]+\s*•)/).map(b=>{const m=b.match(/Qty\.\s*([\d,.]+)\s*•\s*Buy avg\.\s*([\d,.]+)/),s=b.split(/\r?\n/).map(x=>x.trim()).find(x=>/^[A-Z][A-Z0-9&-]{1,19}$/.test(x)),i=b.match(/Invested\s*([\d,.]+)/),l=b.match(/LTP\s*([\d,.]+)/);if(!m||!s||!i)return null;const q=N(m[1]);return{s:s.replace(/-(EQ|BE|BL|SM|E)$/,""),i:"",q,a:N(i[1])/q,l:l?N(l[1]):0}}).filter(Boolean);
window.dlBrokerPaste=()=>{const R=dlParseConsole($("bp").value);if(!R.length)return alert("No holdings found. Paste the Holdings list from Console, starting at the first 'Qty.' line.");const m={};R.forEach(x=>x.l>0&&(m[x.s]={p:x.l,d:Date.now()}));ls("dl_ltp",m);ls("dl_pxsrc","broker");BR.rows=R;BR.name="pasted Console holdings";render()};
async function hq(force){if(busy||(!force&&Date.now()-tried<45e3)||!H.length)return;busy=1;tried=Date.now();
 try{const S=[...new Set(H.flatMap(h=>[h.s,...(AL[h.s]||[])]))],J={};
  const grab=async arr=>{for(let i=0;i<arr.length;i+=40){try{const r=await fetch("/api/ltp?symbols="+encodeURIComponent(arr.slice(i,i+40).join(",")));if(r.ok){const j=await r.json();Object.assign(J,j.quotes||{})}}catch(e){}}};
  await grab(S);
  const miss=S.filter(k=>!(J[k]?.price>0));if(miss.length&&miss.length<=60){for(const k of miss){try{const r=await fetch("/api/ltp?symbols="+encodeURIComponent(k));if(r.ok){const j=await r.json();Object.assign(J,j.quotes||{})}}catch(e){}}}
  for(const h of H)for(const k of[h.s,...(AL[h.s]||[])]){const x=J[k];if(x?.price>0){HQ[h.s]={p:x.price,t:(x.t||0)*1000,c:x.c,cd:x.cd,chg:x.chg,pv:x.prev};break}}
  const a=document.activeElement;busy=0;if(tab==="Portfolio"&&(!a||a.tagName!=="INPUT"))render()}catch(e){busy=0}}
window.dlPxMode=m=>{ls("dl_pxsrc",m);render()};
const ist=t=>new Date(t+19800000),lastDay=()=>{let t=Date.now()+19800000;const d=new Date(t);if(d.getUTCHours()*60+d.getUTCMinutes()<555)t-=864e5;while([0,6].includes(new Date(t).getUTCDay()))t-=864e5;return new Date(t).toISOString().slice(0,10)};
const card=()=>{if(!H.length)return"";hq();const nc=H.filter(h=>{const q=HQ[h.s];return q&&q.c&&!isOpen()&&q.cd===qd(q)}).length;const k=H.map(h=>({s:h.s,l:HQ[h.s]?1:0,u:uni(h.s)?1:0,p:dlPx(h.s)})),nl=k.filter(x=>x.l).length,none=k.filter(x=>!x.p).map(x=>x.s),B=ls("dl_ltp")||{},hasB=Object.keys(B).length,m=mode(),ts=H.map(h=>HQ[h.s]?.t).filter(Boolean),old=ts.length&&Math.min(...ts),od=old&&ist(old).toISOString().slice(0,10),stale=old&&od<lastDay(),bd=hasB&&new Date(Math.max(...Object.values(B).map(x=>x.d))).toLocaleString("en-IN");
 return`<div class="card"><h3>Price source</h3><p class="d">${nl}/${k.length} holdings have a live quote${ts.length?` (oldest quote ${od})`:""}. Using: <b>${m==="broker"&&hasB?"Console LTP saved "+bd:(nc?"NSE official closing prices":"live quotes")}</b>${nc&&m!=="broker"?` (${nc}/${k.length}, same as Zerodha)`:""}.${stale?` <span class="wn">Quotes are older than the last trading day (${lastDay()}). The price feed is lagging, so use the Console LTP below for exact figures.</span>`:""}${(()=>{const sn=H.filter(h=>!HQ[h.s]).map(h=>h.s);return sn.length?` <span class="wn">No live quote for ${sn.map(esc).join(", ")}; using last snapshot.</span>`:""})()}${none.length?` <span class="wn">No price for ${none.map(esc).join(", ")}; counted at cost.</span>`:""}</p>
 ${hasB?`<button class="chip" onclick="dlPxMode('${m==="broker"?"live":"broker"}')">Switch to ${m==="broker"?"live quotes":"Console LTP"}</button>`:'<p class="d">To match Console to the rupee, paste its Holdings list or load its Holdings file under "Check against your broker".</p>'}</div>`};
const r0=render;render=function(){r0();if(tab==="Portfolio")$("app")?.insertAdjacentHTML("afterbegin",card())};
window.dlHQ=HQ;window.dlHQfetch=f=>hq(f);
})();
render();

;
/* ---- v38.js ---- */
// v38: full NSE list for the Add-holding dropdown and snapshot fallback; quotes refresh every minute on the Portfolio tab.
(()=>{let P=null;
const ld=()=>P||(P=fetch("/all.json").then(r=>r.json()).then(a=>{const L=a.filter(x=>x&&x[0]);window.dlAll={};L.forEach(x=>{window.dlAll[x[0]]={n:x[1]||"",p:x[2],chg:x[3]}});return L}).catch(()=>{window.dlAll={};return []}));
const fill=async()=>{const first=!P;const L=await ld();const dl=document.getElementById("sl");if(dl&&!dl.dataset.f){dl.dataset.f=1;dl.innerHTML=L.map(x=>`<option value="${esc(x[0])}" label="${esc(x[1]||"")}">`).join("")}if(first&&tab==="Portfolio")render()};
const r0=render;render=function(){r0();if(tab==="Portfolio")fill()};
setInterval(()=>{if(tab==="Portfolio"&&!document.hidden&&H.length&&window.dlHQfetch)window.dlHQfetch(true)},60000);
})();

;
/* ---- v39.js ---- */
// v39: export the portfolio (with value, P&L, weight and day P&L) to CSV.
window.exportPort=()=>{
 const rows=H.map(h=>{const p=dlPx(h.s)||get(h.s)?.price||0;return{...h,p,v:h.q*p}});
 const cur=rows.reduce((t,r)=>t+r.v,0);
 const head=["Symbol","Qty","Avg","LTP","Value","PnL","PnL%","Weight%","DayPnL","BuyDate"];
 const lines=rows.map(r=>{const ch=chgOf(r.s);const cost=r.q*r.a,pl=r.v-cost;const day=ch==null||!r.p?"":(r.q*(r.p-r.p/(1+ch/100))).toFixed(2);
  return [r.s,r.q,r.a.toFixed(2),r.p.toFixed(2),r.v.toFixed(2),pl.toFixed(2),cost?(pl/cost*100).toFixed(2):"",cur?(r.v/cur*100).toFixed(2):"",day,r.d||""].join(",")});
 const blob=new Blob([[head.join(","),...lines].join("\n")],{type:"text/csv"});
 const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="dalallens-portfolio.csv";a.click();
};

;
/* ---- v40.js ---- */
// v40: deep analysis panel on every stock sheet, and a Compare tab with tabled side-by-side metrics.
(()=>{
const med=(sec,key)=>{const v=D.stocks.filter(x=>x.sector===sec&&x[key]>0).map(x=>x[key]).sort((a,b)=>a-b);if(!v.length)return null;const m=v.length>>1;return v.length%2?v[m]:(v[m-1]+v[m])/2};
const col=n=>n>0?"up":n<0?"dn":"";

window.deepAnalysis=s=>{
 const R=[],add=(area,metric,reading,verdict,good)=>R.push({area,metric,reading,verdict,good});
 const sm=med(s.sector,"pe");
 if(s.pe>0&&sm){const r=s.pe/sm;add("Valuation","PE vs sector median",f(s.pe,1)+" vs "+f(sm,1),r<0.8?"Cheaper than peers":r<=1.2?"In line with peers":"Premium to peers",r<0.8?1:r<=1.2?0:-1)}
 else add("Valuation","PE ratio",s.pe>0?f(s.pe,1):"–","Not enough peers to compare",0);
 if(s.roe!=null){const bank=/bank/i.test(s.sector||"");add("Quality","Return on equity",f(s.roe,1)+"%",(s.roe>=18?"Strong":s.roe>=12?"Adequate":"Weak")+(s.roe<12&&bank?" (banks run lower, judge vs peers)":""),s.roe>=18?1:s.roe>=12?0:-1)}
 if(s.de==null)add("Balance sheet","Debt/Equity","n/a","Debt-free or bank, not measured",0);
 else add("Balance sheet","Debt/Equity",f(s.de,2),s.de<=0.5?"Low debt":s.de<=1?"Moderate debt":"High debt",s.de<=0.5?1:s.de<=1?0:-1);
 if(s.salesGrowth!=null)add("Growth","Sales growth YoY",f(s.salesGrowth,1)+"%",s.salesGrowth>=15?"Strong":s.salesGrowth>=5?"Moderate":"Weak",s.salesGrowth>=15?1:s.salesGrowth>=5?0:-1);
 if(s.profitGrowth!=null)add("Growth","Profit growth YoY",f(s.profitGrowth,1)+"%",s.profitGrowth>=15?"Strong":s.profitGrowth>=0?"Moderate":"Falling",s.profitGrowth>=15?1:s.profitGrowth>=0?0:-1);
 if(s.profitQoQ!=null)add("Growth","Profit change QoQ",f(s.profitQoQ,1)+"%",s.profitQoQ>0?"Improving":"Slipping",s.profitQoQ>0?1:-1);
 if(s.above200!=null)add("Trend","Price vs 200-day average",s.above200?"Above":"Below",s.above200?"Long-term uptrend intact":"Long-term trend weak",s.above200?1:-1);
 if(s.rsi!=null){const r=s.rsi;add("Momentum","RSI",f(r,0),r>70?"Overbought, pullback risk":r>=50?"Healthy momentum":r>=30?"Weak but not broken":"Oversold, possible bounce",r>=50&&r<=70?1:0)}
 if(s.fromHigh!=null)add("Price","Distance from 52-week high",f(s.fromHigh,1)+"%",s.fromHigh>=-10?"Near highs":s.fromHigh>=-30?"Pullback":"Deep discount, check why",s.fromHigh>=-10?1:s.fromHigh>=-30?0:-1);
 if(s.relStrength!=null)add("Momentum","6-month return vs Nifty",f(s.relStrength,1)+"%",s.relStrength>0?"Beating the index":"Lagging the index",s.relStrength>0?1:-1);
 if(s.promoter!=null){const p=s.promoter<=1?s.promoter*100:s.promoter;add("Ownership","Promoter holding",f(p,1)+"%",p>=50?"High promoter control":p>=30?"Reasonable stake":"Low promoter stake",0)}
 const tot=R.reduce((t,r)=>t+r.good,0),pos=R.filter(r=>r.good>0).length,neg=R.filter(r=>r.good<0).length;
 const v=tot>=3?"Constructive":tot<=-2?"Cautious":"Mixed";
 add("Overall","Balance of evidence",`${pos} positive, ${neg} negative of ${R.length}`,v,tot>=3?1:tot<=-2?-1:0);
 return `<div class="card"><h3>Deep analysis</h3><p class="d">Rule-based reading of the company numbers and price action, for your own research. Not investment advice.</p><div class="tw"><table><tr><th>Area</th><th>Metric</th><th>Reading</th><th>Assessment</th></tr>${R.map(r=>`<tr><td>${r.area}</td><td>${r.metric}</td><td>${r.reading}</td><td class="${col(r.good)}"><b>${r.verdict}</b></td></tr>`).join("")}</table></div></div>`;
};

// ---- Compare tab ----
const cp=()=>window.CPL||(window.CPL=ls("dl_cmp")||["HDFCBANK","ICICIBANK"]);
const save=l=>{window.CPL=l;ls("dl_cmp",l);render()};
const RW=[["Price","price",v=>"₹"+f(v,2),0],["Market cap","mcap",v=>f(v/1e7,0)+" cr",0],["PE","pe",v=>f(v,1),-1],["ROE %","roe",v=>f(v,1)+"%",1],["Debt/Equity","de",v=>f(v,2),-1],["Sales YoY %","salesGrowth",v=>f(v,1)+"%",1],["Profit YoY %","profitGrowth",v=>f(v,1)+"%",1],["Profit QoQ %","profitQoQ",v=>f(v,1)+"%",1],["EPS","eps",v=>f(v,2),1],["OPM %","opm",v=>f(v,1)+"%",1],["6M return %","ret6m",v=>f(v,1)+"%",1],["vs Nifty 6M %","relStrength",v=>f(v,1)+"%",1],["vs 52W high %","fromHigh",v=>f(v,1)+"%",1],["RSI","rsi",v=>f(v,0),0],["Score: quality","scores.quality",v=>f(v,0),1],["Score: growth","scores.growth",v=>f(v,0),1],["Score: value","scores.value",v=>f(v,0),1],["Score: momentum","scores.momentum",v=>f(v,0),1],["Score: total","scores.total",v=>f(v,0),1]];

window.cmpView=()=>{
 const L=cp(),S=L.map(get).filter(Boolean);
 const add=`<div class="card"><h3>Compare stocks</h3><p class="d">Pick up to 4 scored stocks. The strongest value in each row is shaded green. Tap a symbol to open its full analysis.</p><div class="row"><label>Add symbol<input id="cin" list="cl" placeholder="e.g. TCS" style="width:160px"></label><button class="btn" onclick="cmpAdd()">Add</button><button class="btn g" style="color:var(--dn)" onclick="cmpClear()">Clear</button></div><datalist id="cl">${D.stocks.map(x=>`<option value="${esc(x.symbol)}" label="${esc(x.name)}">`).join("")}</datalist><div class="row" style="margin-top:8px">${S.map(s=>`<span class="tag s">${esc(s.symbol)} <a style="cursor:pointer" onclick="cmpDel('${esc(s.symbol)}')">×</a></span>`).join("")||'<span class="k">No stocks yet</span>'}</div></div>`;
 if(S.length<2)return add+`<div class="card"><p class="d">Add at least two stocks to compare.</p></div>`;
 const wins=S.map(()=>0);
 const body=RW.map(([label,key,fmt,dir])=>{
  const vals=S.map(s=>g(s,key));
  const nums=vals.filter(v=>typeof v==="number"&&isFinite(v));
  const best=dir&&nums.length>1?(dir>0?Math.max(...nums):Math.min(...nums)):null;
  if(best!=null)vals.forEach((v,i)=>{if(v===best)wins[i]++});
  return `<tr><td>${label}</td>${vals.map(v=>`<td class="${best!=null&&v===best?"up":""}">${typeof v==="number"&&isFinite(v)?fmt(v):"–"}</td>`).join("")}</tr>`;
 }).join("");
 return add+`<div class="card tw"><table><tr><th>Metric</th>${S.map(s=>`<th><a style="cursor:pointer" onclick="openS('${esc(s.symbol)}')">${esc(s.symbol)}</a><br><span class="k">${esc(s.sector)}</span></th>`).join("")}</tr>${body}<tr><td><b>Rows won</b></td>${wins.map(w=>`<td><b>${w}</b></td>`).join("")}</tr></table><p class="d">Higher is better for growth, ROE and scores. Lower is better for PE and debt. Price, market cap and RSI are shown without a verdict.</p></div>`;
};
window.cmpAdd=()=>{const v=normSym($("cin").value),L=cp();if(!get(v)){alert("Only scored stocks can be compared. Pick one from the suggestions.");return}if(L.includes(v))return;if(L.length>=4){alert("Compare up to 4 stocks. Remove one first.");return}save([...L,v])};
window.cmpDel=s=>save(cp().filter(x=>x!==s));
window.cmpClear=()=>save([]);

TABS.length<5&&TABS.push("Compare");nav();
const r0=render;
render=function(){if(tab==="Compare"){$("app").innerHTML=cmpView();return}r0()};
})();

;
/* ---- v41.js ---- */
// v41: import your own results history (CSV) for any stock, merged into its sheet. Back to listing if you have the data.
(()=>{
const MON={jan:1,feb:2,mar:3,apr:4,may:5,jun:6,jul:7,aug:8,sep:9,oct:10,nov:11,dec:12};
const endOf=(y,m)=>new Date(Date.UTC(y,m,0)).toISOString().slice(0,10);
function parsePeriod(v){v=String(v||"").trim();let m;
 if(m=v.match(/^(\d{4})[-\/](\d{1,2})(?:[-\/]\d{1,2})?$/))return endOf(+m[1],+m[2]);
 if(m=v.match(/^(\d{1,2})[-\/](\d{4})$/))return endOf(+m[2],+m[1]);
 if(m=v.match(/^([A-Za-z]{3})[a-z]*\.?[\s-]+(\d{4})$/)){const mo=MON[m[1].toLowerCase()];if(mo)return endOf(+m[2],mo)}
 return null}
const num=v=>{const n=parseFloat(String(v??"").replace(/[₹,\s]/g,""));return isFinite(n)?n:null};
const hist=()=>ls("dl_hist")||{};
window.mergedFin=s=>{if(s.fin===undefined)return undefined;const H=hist()[s.symbol];if(!H)return s.fin;
 const base=s.fin||{q:[],a:[]};
 const mrg=(A,B)=>{const m={};[...(A||[]),...(B||[])].forEach(x=>{if(!m[x.d])m[x.d]={...x};else for(const k in x)if(m[x.d][k]==null&&x[k]!=null)m[x.d][k]=x[k]});return Object.values(m).sort((a,b)=>a.d<b.d?-1:1)};
 return {q:mrg(base.q,H.q),a:mrg(base.a,H.a),imported:true}};
window.histBox=s=>{const H=hist()[s.symbol];const n=H?H.q.length:0,y=H?H.a.length:0;
 return `<div class="card"><h3>Results history</h3><p class="d">Upload your own results CSV to extend this stock's history back to listing. Columns: period (e.g. 2019-03-31 or Mar 2019), type (Q or Y), sales, operating_profit, net_profit, eps. Figures in ₹ crore. Imported rows fill gaps; the data source is used where both exist.</p><div class="row"><label>CSV file<input type="file" accept=".csv,.txt" onchange="histImport(this,'${esc(s.symbol)}')" style="max-width:100%"></label>${H?`<button class="btn g" style="color:var(--dn)" onclick="histClear('${esc(s.symbol)}')">Clear imported</button>`:""}</div><p class="d" id="hmsg">${H?`Imported ${n} quarters and ${y} years.`:"No history imported yet."}</p></div>`};
window.histImport=async(inp,sym)=>{const file=inp.files[0];inp.value="";if(!file)return;const msg=t=>{const e=document.getElementById("hmsg");if(e)e.textContent=t};
 const text=await file.text();const lines=text.split(/\r?\n/).filter(l=>l.trim());if(lines.length<2){msg("The file has no data rows.");return}
 const head=lines[0].split(",").map(h=>h.trim().toLowerCase());
 const ix=re=>head.findIndex(h=>re.test(h));
 const iP=ix(/period|date|quarter|year/),iT=ix(/^type|^kind|^freq/),iS=ix(/sales|revenue/),iO=ix(/operating|^op/),iN=ix(/net|profit|^ni/),iE=ix(/eps/);
 if(iP<0||iT<0||iS<0){msg("Header needs period, type and sales columns.");return}
 const q=[],a=[];let bad=0;
 for(const l of lines.slice(1)){const c=l.split(",");const d=parsePeriod(c[iP]);const t=String(c[iT]||"").trim().toUpperCase();
  if(!d){bad++;continue}
  const row={d,rev:num(c[iS]),op:iO>=0?num(c[iO]):null,ni:iN>=0?num(c[iN]):null,eps:iE>=0?num(c[iE]):null,eq:null,debt:null,ocf:null,fcf:null};
  if(row.rev==null){bad++;continue}
  (t.startsWith("Q")?q:t.startsWith("Y")||t.startsWith("A")?a:[]).push(row)}
 if(!q.length&&!a.length){msg("No valid rows found. Check the period format and type column.");return}
 const all=hist();all[sym]={q:[...(all[sym]?.q||[]),...q],a:[...(all[sym]?.a||[]),...a]};
 const seen=(arr)=>{const m={};arr.forEach(x=>{m[x.d]=x});return Object.values(m).sort((x,y)=>x.d<y.d?-1:1)};
 all[sym]={q:seen(all[sym].q),a:seen(all[sym].a)};ls("dl_hist",all);
 const s=get(sym);if(s){const sh=document.getElementById("modal");if(sh&&sh.dataset.cur===sym)sh.innerHTML=sheet(s)}
 setTimeout(()=>{const e=document.getElementById("hmsg");if(e)e.textContent=`Imported ${q.length} quarters and ${a.length} years${bad?`, skipped ${bad} unreadable rows`:""}.`},0)};
window.histClear=sym=>{const all=hist();delete all[sym];ls("dl_hist",all);const s=get(sym);const sh=document.getElementById("modal");if(s&&sh&&sh.dataset.cur===sym)sh.innerHTML=sheet(s)};
})();

;
