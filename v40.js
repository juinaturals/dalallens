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

if(!TABS.includes("Compare"))TABS.push("Compare");nav();
const r0=render;
render=function(){if(tab==="Compare"){$("app").innerHTML=cmpView();return}r0()};
})();
