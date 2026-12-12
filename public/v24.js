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
