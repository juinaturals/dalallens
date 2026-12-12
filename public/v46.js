// v46: full company details on every stock page. Reads the nightly files in /details/SYMBOL.json (written by scripts/fetch_details.py).
// Each value is shown as saved. A missing value is labelled "not available from Yahoo", never estimated.
(()=>{
const DT={}, N3=(x,d=2)=>x==null||!isFinite(x)?null:Number(x).toLocaleString("en-IN",{maximumFractionDigits:d});
const na=(x,fmt)=>x==null?`<span class="k">not available</span>`:fmt(x);
const pct=x=>na(x,v=>`${N3(v*100,1)}%`);          // Yahoo ratios are decimals
const num=(x,d=2)=>na(x,v=>N3(v,d));
const cr=x=>na(x,v=>`${v<0?"−":""}₹${N3(Math.abs(v),0)} cr`);
const rupee=x=>na(x,v=>`${v<0?"−":""}₹${N3(Math.abs(v),2)}`);
const yieldPct=x=>na(x,v=>`${N3(v<0.1?v*100:v,2)}%`);   // Yahoo sends the yield as a decimal (0.0031) or as a percent (0.31); a value under 0.1 is a decimal
const ratio=x=>na(x,v=>`${N3(v/100,2)}×`);             // Yahoo reports debt to equity in percent: 218.6 means 2.19 times
const pctRaw=x=>na(x,v=>`${N3(v,1)}%`);           // already in percent (for example, 51.9)
const row=(k,v)=>`<tr><td style="text-align:left">${k}</td><td>${v}</td></tr>`;

function years(stmt,key){const m=stmt&&stmt[key];if(!m)return null;return m}
function table(annual){
 const rows=[["Revenue","income","revenue",cr],["Net income","income","netIncome",cr],["EPS (diluted)","income","epsDiluted",rupee],["Operating income","income","operatingIncome",cr],["Total debt","balance","totalDebt",cr],["Equity","balance","equity",cr],["Operating cash flow","cashflow","operatingCashFlow",cr],["Free cash flow","cashflow","freeCashFlow",cr]];
 const ys=new Set();rows.forEach(([,s,k])=>{const m=annual?.[s]?.[k];if(m)Object.keys(m).forEach(y=>ys.add(y))});
 const Y=[...ys].sort().reverse().slice(0,4);
 if(!Y.length)return`<p class="k">No annual statements saved for this stock.</p>`;
 return`<div class="tw"><table><tr><th style="text-align:left">Year ending</th>${Y.map(y=>`<th>${y}</th>`).join("")}</tr>${rows.map(([n,s,k,fm])=>{const m=annual?.[s]?.[k];if(!m)return"";return`<tr><td style="text-align:left">${n}</td>${Y.map(y=>`<td>${m[y]==null?'<span class="k">–</span>':fm(m[y])}</td>`).join("")}</tr>`}).join("")}</table></div>`;
}
function card(sym){
 const d=DT[sym];
 if(!d||d.loading)return`<div class="card" id="detcard"><h3>Company details</h3><p class="d">Loading…</p></div>`;
 if(d.none)return`<div class="card" id="detcard"><h3>Company details</h3><p class="d">No saved details for ${esc(sym)} yet. They are refreshed each night, so this may appear after the next update.</p></div>`;
 const i=d.info||{}, dv=d.dividends, h=d.holders||{}, ins=(h.institutional||[]).slice(0,5);
 const found=d.coverage?d.coverage.found:null, of=d.coverage?d.coverage.of:null;
 const fresh=d.fetched?String(d.fetched).replace("T"," ").slice(0,16)+" UTC":"–";
 return`<div class="card" id="detcard">
 <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><h3 style="margin:0">Company details</h3><span class="k">Saved ${fresh}${found!=null?` · ${found} of ${of} fields found`:""}</span></div>
 <p class="d" style="margin:6px 0 10px">${i.sector?esc(i.sector):"Sector not available"}${i.industry?" · "+esc(i.industry):""}. Source: Yahoo Finance, nightly.</p>
 <div class="two">
  <div><h4>Valuation</h4><div class="tw"><table>${row("P/E (trailing)",num(i.trailingPE,1))}${row("P/E (forward estimate)",num(i.forwardPE,1))}${row("Price to book",num(i.priceToBook,2))}${row("EPS (trailing)",rupee(i.trailingEps))}${row("Book value per share",rupee(i.bookValue))}${row("Dividend yield",yieldPct(i.dividendYield))}${row("Beta (vs market)",num(i.beta,2))}${row("Market cap",cr(i.marketCap!=null?i.marketCap/1e7:null))}${row("Enterprise value",cr(i.enterpriseValue!=null?i.enterpriseValue/1e7:null))}</table></div></div>
  <div><h4>Profitability and balance sheet</h4><div class="tw"><table>${row("Profit margin",pct(i.profitMargins))}${row("Operating margin",pct(i.operatingMargins))}${row("Return on equity",pct(i.returnOnEquity))}${row("Return on assets",pct(i.returnOnAssets))}${row("Debt to equity",ratio(i.debtToEquity))}${row("Current ratio",num(i.currentRatio,2))}${row("Revenue growth (latest year)",pct(i.revenueGrowth))}${row("Earnings growth (latest year)",pct(i.earningsGrowth))}</table></div></div>
 </div>
 <h4>Analysts</h4><div class="tw"><table>${row("Consensus",i.recommendationKey?esc(String(i.recommendationKey)).toUpperCase():`<span class="k">not available</span>`)}${row("Analysts covering",num(i.numberOfAnalystOpinions,0))}${row("Target price (average)",rupee(i.targetMeanPrice))}${row("Target range ₹",i.targetLowPrice!=null&&i.targetHighPrice!=null?`${N3(i.targetLowPrice,0)} – ${N3(i.targetHighPrice,0)}`:`<span class="k">not available</span>`)}</table></div>
 <h4>Annual financials (₹ crore unless stated)</h4>${table(d.annual)}
 <h4>Dividends</h4><div class="tw"><table>${row("Payments on record",dv?num(dv.count,0):`<span class="k">not available</span>`)}${row("Paid in last 5 years",dv?rupee(dv.total5y):`<span class="k">not available</span>`)}${row("Last payment",dv&&dv.last10&&dv.last10.length?`${esc(dv.last10.at(-1)[0])} · ₹${N3(dv.last10.at(-1)[1],2)}`:`<span class="k">not available</span>`)}${row("Payout ratio",pct(i.payoutRatio))}</table></div>
 <h4>Ownership</h4><div class="tw"><table>${row("Promoters and insiders",pctRaw(i.heldPercentInsiders!=null?i.heldPercentInsiders*100:null))}${row("Institutions",pct(i.heldPercentInstitutions))}</table></div>
 ${ins.length?`<div class="tw" style="margin-top:6px"><table><tr><th style="text-align:left">Top institutional holders</th><th>Shares</th><th>% of company</th><th>Reported</th></tr>${ins.map(x=>`<tr><td style="text-align:left">${esc(x.holder)}</td><td>${N3(x.shares,0)}</td><td>${N3(x.pctOut,2)}%</td><td>${esc(x.reported||"–")}</td></tr>`).join("")}</table></div>`:""}
 ${d.longBusinessSummary?`<details style="margin-top:10px"><summary>About the company</summary><p class="d" style="margin-top:6px">${esc(d.longBusinessSummary)}</p></details>`:""}
 <p class="k" style="margin-top:10px">Missing values are shown as "not available" because Yahoo did not return them. Nothing is estimated. Annual figures may lag the latest quarter.</p>
</div>`;
}
window.detLoad=async sym=>{
 if(DT[sym]&&!DT[sym].loading)return;
 DT[sym]={loading:1};
 try{const r=await fetch("/details/"+encodeURIComponent(sym)+".json");DT[sym]=r.ok?await r.json():{none:1}}catch(e){DT[sym]={none:1}}
 const el=$("detcard");if(el&&SP&&SP.sym===sym)el.outerHTML=card(sym);
};
const dr1=spDraw;
spDraw=function(){dr1();const k=SP.sym,e=$("spc");
 if(e&&!$("detcard"))e.insertAdjacentHTML("afterend",card(k));
 detLoad(k);
};
})();
