// v46: company details on every stock page, as tables. Reads /details/SYMBOL.json (written by scripts/fetch_details.py).
// Missing values show "not available" and are never estimated.
(()=>{
const DT={}, N3=(x,d=2)=>x==null||!isFinite(x)?null:Number(x).toLocaleString("en-IN",{maximumFractionDigits:d});
const NA='<span class="k">n/a</span>';
const sgnNum=(x,d=2)=>x==null?NA:`${x<0?"−":""}${N3(Math.abs(x),d)}`;
const cr=x=>x==null?NA:`${x<0?"−":""}₹${N3(Math.abs(x),0)} cr`;
const rupee=x=>x==null?NA:`${x<0?"−":""}₹${N3(Math.abs(x),2)}`;
const pct=x=>x==null?NA:`${N3(x*100,1)}%`;                       // Yahoo ratios as decimals
const pctRaw=x=>x==null?NA:`${x<0?"−":""}${N3(Math.abs(x),1)}%`; // already percent
const growth=x=>x==null?NA:`<span class="${x>=0?"up":"dn"}">${x>=0?"+":"−"}${N3(Math.abs(x),1)}%</span>`;
const yieldPct=x=>x==null?NA:`${N3(x<0.1?x*100:x,2)}%`;          // Yahoo sends yield as a decimal (0.0031) or percent (0.31)
const ratio=x=>x==null?NA:`${N3(x/100,2)}×`;                     // Yahoo sends debt to equity in percent (218.6 = 2.19×)
const row=(k,v)=>`<tr><td style="text-align:left">${k}</td><td>${v}</td></tr>`;
const tbl=(head,rows)=>`<div class="tw"><table><tr>${head.map((h,i)=>`<th style="text-align:${i?"right":"left"}">${h}</th>`).join("")}</tr>${rows.map(r=>`<tr>${r.map((c,i)=>`<td style="text-align:${i?"right":"left"}">${c}</td>`).join("")}</tr>`).join("")}</table></div>`;
window.DETAILS=DT;   // shared with v47 so it knows when the newer results table is available

function quarters(d){
 if(!Array.isArray(d.quarterly))return`<p class="k">This saved file was made before this section was added. Run the Update market data workflow, then redeploy, to load it.</p>`;
 const Q=d.quarterly;
 if(!Q.length)return`<p class="k">The data source returned no quarterly figures for this stock.</p>`;
 return tbl(["Quarter end","Revenue ₹cr","Revenue YoY","Net profit ₹cr","Profit YoY","Profit QoQ","Op. margin","EPS ₹","Debt ₹cr"],
  Q.slice(0,8).map(q=>[q.quarterEnd,N3(q.revenue,0)??NA,growth(q.revYoY),sgnNum(q.netIncome,0),growth(q.profitYoY),growth(q.profitQoQ),q.opm==null?NA:N3(q.opm,1)+"%",rupee(q.epsDiluted),cr(q.totalDebt)]))+`<p class="k" style="margin-top:6px">Quarter-end figures from Yahoo. YoY compares with the same quarter a year earlier; QoQ with the previous quarter. "n/a" means the source did not return it.</p>`;
}
function annual(d){
 const A=d.annual||{};const rows=[["Revenue","income","revenue",cr],["Net income","income","netIncome",cr],["Operating income","income","operatingIncome",cr],["EPS (diluted) ₹","income","epsDiluted",rupee],["Total debt","balance","totalDebt",cr],["Equity","balance","equity",cr],["Operating cash flow","cashflow","operatingCashFlow",cr],["Free cash flow","cashflow","freeCashFlow",cr]];
 const ys=new Set();rows.forEach(([,s,k])=>{Object.keys(A[s]?.[k]||{}).forEach(y=>ys.add(y))});
 const Y=[...ys].sort().reverse().slice(0,4);
 if(!Y.length)return`<p class="k">No annual statements saved for this stock.</p>`;
 const body=rows.map(([n,s,k,fm])=>[n,...Y.map(y=>{const v=A[s]?.[k]?.[y];return v==null?NA:fm(v)})]);
 const rev=A.income?.revenue||{}, ni=A.income?.netIncome||{};
 const g=(m,y)=>{const all=Object.keys(m).sort().reverse(),k=all.indexOf(y);const a=m[y],b=k>=0?m[all[k+1]]:null;return a!=null&&b?(a/b-1)*100:null};
 body.push(["Revenue growth (YoY)",...Y.map(y=>growth(g(rev,y)))]);
 body.push(["Profit growth (YoY)",...Y.map(y=>growth(g(ni,y)))]);
 return tbl(["Year ending",...Y],body);
}
function dividends(d){
 if(!d.corporate){
  const o=d.dividends;
  if(o&&o.count)return`<p class="k">This saved file was made before this section was added. Run the Update market data workflow, then redeploy, to load it. Until then, the saved summary: ${o.count} payments found, ₹${N3(o.total5y,2)} per share in the last 5 years.</p>`;
  return`<p class="k">This saved file was made before this section was added. Run the Update market data workflow, then redeploy, to load it.</p>`;
 }
 const c=d.corporate||{}, by=c.dividendsByYear||{}, list=c.dividends||[];
 const years=Object.keys(by).sort().reverse(), total=Object.values(by).reduce((a,b)=>a+b,0);
 const cnt={};list.forEach(x=>{const y=x.date.slice(0,4);cnt[y]=(cnt[y]||0)+1});
 if(!years.length)return`<p class="k">No dividends found in the source for this stock${c.listed?` since ${esc(c.listed)}`:""}.</p>`;
 return`<div class="grid" style="margin-bottom:8px"><div><div class="k">Paid since listing</div><div class="v">${rupee(total)}</div><div class="k">per share</div></div><div><div class="k">Listed</div><div class="v" style="font-size:16px">${esc(c.listed||"n/a")}</div></div><div><div class="k">Years with a dividend</div><div class="v">${years.length}</div></div><div><div class="k">Payments on record</div><div class="v">${list.length}</div></div></div>`
 +tbl(["Year","Dividend per share ₹","Payments"],years.map(y=>[y,rupee(by[y]),cnt[y]||"–"]))
 +`<details style="margin-top:6px"><summary>Every payment (date and amount)</summary>${tbl(["Ex-date","Amount ₹"],[...list].reverse().map(x=>[x.date,rupee(x.amount)]))}</details>`;
}
function splits(d){
 if(!d.corporate)return`<p class="k">This saved file was made before this section was added. Run the Update market data workflow, then redeploy, to load it.</p>`;
 const S=d.corporate.splits||[];
 if(!S.length)return`<p class="k">No splits or bonus issues found in the source for this stock.</p>`;
 const meaning=r=>r>1&&Math.abs(r-Math.round(r))<1e-6?`Split 1 into ${Math.round(r)}, or a 1:1 bonus (each share becomes ${Math.round(r)})`:r>1?`Bonus: 1 new share for every ${N3(1/(r-1),1)} held`:`Reverse split`;
 return tbl(["Date","Factor","What it means"],[...S].reverse().map(x=>[x.date,`×${N3(x.ratio,2)}`,meaning(x.ratio)]))+`<p class="k" style="margin-top:6px">Yahoo lists splits and bonus issues together. A whole-number factor can be a split or a 1:1 bonus, so check the company's notice. Your holdings are already adjusted in the portal for those you recorded.</p>`;
}
function card(sym){
 const d=DT[sym];
 if(!d||d.loading)return`<div class="card" id="detcard"><h3>Company details</h3><p class="d">Loading…</p></div>`;
 if(d.none)return`<div class="card" id="detcard"><h3>Company details</h3><p class="d">No saved details for ${esc(sym)} yet. They are refreshed each night, so this may appear after the next update.</p></div>`;
 const i=d.info||{}, h=d.holders||{}, ins=(h.institutional||[]).slice(0,5);
 const found=d.coverage?d.coverage.found:null, of=d.coverage?d.coverage.of:null;
 const fresh=d.fetched?String(d.fetched).replace("T"," ").slice(0,16)+" UTC":"–";
 return`<div class="card" id="detcard">
 <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><h3 style="margin:0">Company details</h3><span class="k">Saved ${fresh}${found!=null?` · ${found} of ${of} fields`:""}</span></div>
 <p class="d" style="margin:6px 0 4px">${i.sector?esc(i.sector):"Sector n/a"}${i.industry?" · "+esc(i.industry):""}. Yahoo Finance, nightly. Live price is from NSE above.</p>
 <h4>Quarterly results</h4>${quarters(d)}
 <h4>Annual results</h4>${annual(d)}
 <div class="two">
  <div><h4>Valuation</h4>${tbl(["Measure","Value"],[["P/E (trailing)",N3(i.trailingPE,1)??NA],["P/E (forward estimate)",N3(i.forwardPE,1)??NA],["Price to book",N3(i.priceToBook,2)??NA],["EPS (trailing)",rupee(i.trailingEps)],["Book value per share",rupee(i.bookValue)],["Dividend yield",yieldPct(i.dividendYield)],["Beta (vs market)",N3(i.beta,2)??NA],["Market cap",cr(i.marketCap!=null?i.marketCap/1e7:null)],["Enterprise value",cr(i.enterpriseValue!=null?i.enterpriseValue/1e7:null)]])}</div>
  <div><h4>Profitability and balance sheet</h4>${tbl(["Measure","Value"],[["Profit margin",pct(i.profitMargins)],["Operating margin",pct(i.operatingMargins)],["Return on equity",pct(i.returnOnEquity)],["Return on assets",pct(i.returnOnAssets)],["Debt to equity",ratio(i.debtToEquity)],["Current ratio",N3(i.currentRatio,2)??NA],["Revenue growth (latest year)",pct(i.revenueGrowth)],["Earnings growth (latest year)",pct(i.earningsGrowth)]])}</div>
 </div>
 <h4>Analysts</h4>${tbl(["Measure","Value"],[["Consensus",i.recommendationKey?esc(String(i.recommendationKey)).toUpperCase():NA],["Analysts covering",N3(i.numberOfAnalystOpinions,0)??NA],["Target price (average)",rupee(i.targetMeanPrice)],["Target range",i.targetLowPrice!=null&&i.targetHighPrice!=null?`₹${N3(i.targetLowPrice,0)} – ₹${N3(i.targetHighPrice,0)}`:NA]])}
 <h4>Dividends since listing</h4>${dividends(d)}
 <h4>Splits and bonus issues</h4>${splits(d)}
 <h4>Ownership</h4>${tbl(["Holder group","Share"],[["Promoters and insiders",pctRaw(i.heldPercentInsiders!=null?i.heldPercentInsiders*100:null)],["Institutions",pct(i.heldPercentInstitutions)]])}
 ${ins.length?`<h4>Top institutional holders</h4>${tbl(["Holder","Shares","% of company","Reported"],ins.map(x=>[esc(x.holder),N3(x.shares,0),N3(x.pctOut,2)+"%",esc(x.reported||"–")]))}`:""}
 ${d.longBusinessSummary?`<details style="margin-top:10px"><summary>About the company</summary><p class="d" style="margin-top:6px">${esc(d.longBusinessSummary)}</p></details>`:""}
 <p class="k" style="margin-top:10px">"n/a" means the source did not return the value. Nothing is estimated.</p>
</div>`;
}
window.detLoad=async sym=>{
 if(DT[sym]&&!DT[sym].loading)return;
 DT[sym]={loading:1};
 try{const r=await fetch("/details/"+encodeURIComponent(sym)+".json");DT[sym]=r.ok?await r.json():{none:1}}catch(e){DT[sym]={none:1}}
 const el=$("detcard");if(el&&SP&&SP.sym===sym)el.outerHTML=card(sym);
 if(window.X&&X.refreshStockHeader)X.refreshStockHeader();
};
const dr1=spDraw;
spDraw=function(){dr1();const k=SP.sym,e=$("spc");
 if(e&&!$("detcard"))e.insertAdjacentHTML("afterend",card(k));
 detLoad(k);
};
})();
