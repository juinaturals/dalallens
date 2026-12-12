// v46 (store v2): company details on every stock page, as tables, for every listed stock.
// Data is read from compressed files and unpacked in the browser (DecompressionStream, no library):
//   /dd.bin          daily table, all stocks: price, returns, RSI, volume, PE, PB, market cap, yield, analyst targets, status
//   /dq/SYMBOL.bin   quarterly tier, one stock: results, statements, dividends, splits, holders (refreshed when the company reports)
// Written by scripts/fetch_daily.py and scripts/fetch_details.py. Missing values show "n/a" and are never estimated.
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
const x2=x=>x==null?NA:`${N3(x,2)}×`;
const tbl=(head,rows)=>`<div class="tw"><table><tr>${head.map((h,i)=>`<th style="text-align:${i?"right":"left"}">${h}</th>`).join("")}</tr>${rows.map(r=>`<tr>${r.map((c,i)=>`<td style="text-align:${i?"right":"left"}">${c}</td>`).join("")}</tr>`).join("")}</table></div>`;
const kv=(rows)=>tbl(["Measure","Value"],rows);
const sec=(t,body)=>`<h4>${t}</h4>${body}`;
const sub=(t,body)=>body?`<h5>${t}</h5>${body}`:"";
if(typeof document!=="undefined"&&document.head&&!document.getElementById("detcss")){const st=document.createElement("style");st.id="detcss";st.textContent="#detcard h5{margin:12px 0 4px;font-size:13px;font-weight:600;color:var(--mu)}";document.head.appendChild(st)}
window.DETAILS=DT;   // shared with v47 so it knows when the newer results table is available

// ---------- compressed files ----------
const fn=s=>String(s).toUpperCase().replace(/[^A-Za-z0-9-]/g,c=>"_"+c.charCodeAt(0).toString(16).padStart(2,"0")); // same rule as scripts/dlstore.py
async function unpack(url){
 const r=await fetch(url);
 if(!r.ok)return null;
 const b=new Uint8Array(await r.arrayBuffer());
 if(b[0]===0x1f&&b[1]===0x8b){                                      // gzip magic bytes
  if(typeof DecompressionStream==="undefined")throw new Error("nodecomp");
  const s=new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"));
  return JSON.parse(await new Response(s).text());
 }
 return JSON.parse(new TextDecoder().decode(b));                    // already unpacked by a proxy
}
let DDP=null;
function ddLoad(){
 if(!DDP)DDP=unpack("/dd.bin").then(d=>{
  if(!d||!d.rows)return null;
  const ix={};d.cols.forEach((c,i)=>ix[c]=i);
  d.get=s=>{const r=d.rows[String(s).toUpperCase()];if(!r)return null;const o={};d.cols.forEach((c,i)=>o[c]=r[i]);return o};
  window.DD=d;return d;
 }).catch(e=>{DDP=null;return e&&e.message==="nodecomp"?{err:"nodecomp"}:null});
 return DDP;
}

// ---------- results tables ----------
const CNOTE=d=>d.currency&&d.currency!=="INR"?`<p class="k" style="margin-top:6px">This company reports in ${esc(d.currency)}; statement figures are in units of 10 million ${esc(d.currency)}, not rupees.</p>`:"";
function ttm(Q){
 if(!Q||Q.length<4)return null;
 const q=Q.slice(0,4),ds=q.map(r=>new Date(r.quarterEnd));
 for(let i=0;i<3;i++){const g=(ds[i]-ds[i+1])/864e5;if(!(g>=55&&g<=125))return null}
 const sum=k=>q.every(r=>r[k]!=null)?q.reduce((a,r)=>a+r[k],0):null;
 return{revenue:sum("revenue"),netIncome:sum("netIncome"),operatingIncome:sum("operatingIncome"),epsDiluted:sum("epsDiluted")};
}
function quarters(d){
 if(!Array.isArray(d.quarterly))return`<p class="k">This saved file was made before this section was added. It is rebuilt when the company next reports.</p>`;
 // EPS fallback: net profit (crore) / current shares outstanding, marked as estimate.
 const sh=d.info&&d.info.sharesOutstanding;
 const Q0=d.quarterly.map(q=>q.epsDiluted==null&&q.epsBasic==null&&q.netIncome!=null&&sh>0?{...q,epsDiluted:q.netIncome*1e7/sh,epsDerived:true,epsNow:true}:q);
 if(!Q0.length)return`<p class="k">The data source returned no quarterly figures for this stock.</p>`;
 // One table: a row per line item, a column per quarter (newest first). Quarters that carry only balance-sheet items are left out.
 const has=q=>q.revenue!=null||q.netIncome!=null;
 const Q=(Q0.some(has)?Q0.filter(has):Q0).slice(0,12);
 const fin=/financ/i.test((d.info&&d.info.sector)||"");
 const T=ttm(Q0);
 const n0=v=>sgnNum(v,0), pc=v=>v==null?NA:N3(v,1)+"%";
 const div=(a,b)=>a!=null&&b?a/b*100:null;
 const derived=new Set();
 const R=[];                                    // [label, getter(q)->value, formatter, ttm value, core?]
 const add=(label,get,fm,tt,core)=>R.push({label,get,fm,tt,core:!!core});
 add("Revenue ₹cr",q=>q.revenue,v=>N3(v,0)??NA,T&&T.revenue,1);
 add("Revenue YoY",q=>q.revYoY,growth,null,1);
 add(fin?"Operating profit ₹cr (not reported for banks and finance companies)":"Operating profit ₹cr",q=>{if(q.opDerived)derived.add("op");return q.operatingIncome},n0,T&&T.operatingIncome,1);
 add("Operating margin",q=>q.opm,pc,T&&T.revenue&&T.operatingIncome!=null?T.operatingIncome/T.revenue*100:null,1);
 add("Net profit ₹cr",q=>q.netIncome,n0,T&&T.netIncome,1);
 add("Net margin (computed)",q=>div(q.netIncome,q.revenue),pc,T&&T.revenue&&T.netIncome!=null?T.netIncome/T.revenue*100:null,1);
 add("Profit YoY",q=>q.profitYoY,growth,null,1);
 add("Profit QoQ",q=>q.profitQoQ,growth,null,1);
 add("EPS ₹",q=>{if(q.epsDerived)derived.add("eps");return q.epsDiluted!=null?q.epsDiluted:q.epsBasic},rupee,T&&T.epsDiluted,1);
 add("Debt ₹cr",q=>q.totalDebt,n0,null,1);
 add("Gross profit ₹cr",q=>q.grossProfit,n0);
 add("Total expenses ₹cr",q=>q.totalExpenses,n0);
 add("EBITDA ₹cr",q=>q.ebitda,n0);
 add("Interest expense ₹cr",q=>q.interestExpense,n0);
 add(fin?"Revenue after interest ₹cr (computed)":"Net interest income ₹cr",q=>q.netInterestIncome!=null?q.netInterestIncome:(fin&&q.revenue!=null&&q.interestExpense!=null?q.revenue-q.interestExpense:null),n0);
 add("Profit before tax ₹cr",q=>q.pretaxIncome,n0);
 add("Pre-tax margin (computed)",q=>div(q.pretaxIncome,q.revenue),pc);
 add("Tax ₹cr",q=>q.taxProvision,n0);
 add("Tax rate (computed)",q=>div(q.taxProvision,q.pretaxIncome),pc);
 add("Equity ₹cr",q=>q.equity,n0);
 add("Cash ₹cr",q=>q.cash,n0);
 add("Operating cash flow ₹cr",q=>q.operatingCashFlow,n0);
 add("Free cash flow ₹cr",q=>q.freeCashFlow,n0);
 add("EPS basic ₹",q=>q.epsBasic,rupee);
 add("Average shares (crore)",q=>q.dilutedShares!=null?q.dilutedShares:q.basicShares,v=>N3(v,2)??NA);
 const shown=R.filter(r=>r.core||Q.some(q=>{const v=r.get(q);return v!=null&&isFinite(v)}));
 const stick="position:sticky;left:0;background:var(--card);text-align:left;white-space:nowrap";
 const head=`<tr><th style="${stick}">₹ crore, quarter ending</th>${T?`<th style="text-align:right"><b>Last 4 quarters (sum)</b></th>`:""}${Q.map(q=>`<th style="text-align:right">${esc(q.quarterEnd)}</th>`).join("")}</tr>`;
 const body=shown.map(r=>`<tr><td style="${stick}">${r.core?`<b>${r.label}</b>`:r.label}</td>${T?`<td style="text-align:right">${r.tt==null?NA:r.fm(r.tt)}</td>`:""}${Q.map(q=>{const v=r.get(q);return`<td style="text-align:right">${v==null||!isFinite(v)?NA:r.fm(v)}</td>`}).join("")}</tr>`).join("");
 const notes=[];
 if(derived.has("eps"))notes.push("in some quarters EPS is computed from net profit and share count (average, or today's count), because Yahoo did not report it");
 if(derived.has("op"))notes.push("in some quarters operating profit is EBIT, because Yahoo did not report it");
 return`<div class="tw"><table>${head}${body}</table></div>`
  +`<p class="k" style="margin-top:6px">Quarter-end figures from Yahoo, refreshed when the company reports. YoY compares with the same quarter a year earlier and needs that quarter to be saved; QoQ compares with the previous quarter. The first column adds up the latest four consecutive quarters. Yahoo publishes balance-sheet items (debt, equity, cash) only half-yearly for most Indian companies, so those rows show n/a in the other quarters. Rows marked computed are arithmetic on the saved figures${notes.length?"; "+notes.join("; "):""}.</p>`;
}
const YG=(m,y)=>{const all=Object.keys(m||{}).sort().reverse(),k=all.indexOf(y);const a=m?.[y],b=k>=0?m[all[k+1]]:null;return a!=null&&b?(a-b)/Math.abs(b)*100:null};
function stmtTable(d,title,spec,Y){
 const A=d.annual||{};
 const rows=spec.filter(([,s,k])=>Y.some(y=>A[s]?.[k]?.[y]!=null)).map(([n,s,k,fm])=>[n,...Y.map(y=>{const v=A[s]?.[k]?.[y];return v==null?NA:fm(v)})]);
 return rows.length?sub(title,tbl(["Year ending",...Y],rows)):"";
}
function annual(d){
 const A=d.annual||{};
 const ys=new Set();Object.values(A).forEach(st=>Object.values(st||{}).forEach(m=>Object.keys(m).forEach(y=>ys.add(y))));
 const Y=[...ys].sort().reverse().slice(0,5);
 if(!Y.length)return`<p class="k">No annual statements saved for this stock.</p>`;
 const inc=[["Revenue","income","revenue",cr],["Gross profit","income","grossProfit",cr],["Total expenses","income","totalExpenses",cr],["Operating income","income","operatingIncome",cr],["EBITDA","income","ebitda",cr],["Interest expense","income","interestExpense",cr],["Profit before tax","income","pretaxIncome",cr],["Tax","income","taxProvision",cr],["Net income","income","netIncome",cr],["EPS (diluted) ₹","income","epsDiluted",rupee],["EPS (basic) ₹","income","epsBasic",rupee]];
 const bal=[["Total assets","balance","totalAssets",cr],["Current assets","balance","currentAssets",cr],["Total liabilities","balance","totalLiabilities",cr],["Current liabilities","balance","currentLiabilities",cr],["Total debt","balance","totalDebt",cr],["Equity","balance","equity",cr],["Cash","balance","cash",cr],["Receivables","balance","receivables",cr],["Inventory","balance","inventory",cr],["Net fixed assets","balance","netPPE",cr],["Retained earnings","balance","retainedEarnings",cr]];
 const cf=[["Operating cash flow","cashflow","operatingCashFlow",cr],["Investing cash flow","cashflow","investingCashFlow",cr],["Financing cash flow","cashflow","financingCashFlow",cr],["Capital expenditure","cashflow","capex",cr],["Free cash flow","cashflow","freeCashFlow",cr],["Dividends paid","cashflow","dividendsPaid",cr]];
 const g=[["Revenue growth (YoY)","revenue"],["Profit growth (YoY)","netIncome"]].map(([n,k])=>[n,...Y.map(y=>growth(YG(A.income?.[k],y)))]);
 const r=(a,b,y)=>a?.[y]!=null&&b?.[y]?a[y]/b[y]*100:null;
 const I=A.income||{},B=A.balance||{},C=A.cashflow||{};
 const ratios=[
  ["Operating margin",...Y.map(y=>pctRaw(r(I.operatingIncome,I.revenue,y)))],
  ["Net margin",...Y.map(y=>pctRaw(r(I.netIncome,I.revenue,y)))],
  ["Return on equity (year-end equity)",...Y.map(y=>pctRaw(r(I.netIncome,B.equity,y)))],
  ["Debt to equity",...Y.map(y=>B.totalDebt?.[y]!=null&&B.equity?.[y]>0?x2(B.totalDebt[y]/B.equity[y]):NA)],
  ["Interest cover (operating income / interest)",...Y.map(y=>I.interestExpense?.[y]>0&&I.operatingIncome?.[y]!=null?x2(I.operatingIncome[y]/I.interestExpense[y]):NA)],
  ["Free cash flow margin",...Y.map(y=>pctRaw(r(C.freeCashFlow,I.revenue,y)))],
  ["Cash profit conversion (operating cash flow / net income)",...Y.map(y=>C.operatingCashFlow?.[y]!=null&&I.netIncome?.[y]>0?x2(C.operatingCashFlow[y]/I.netIncome[y]):NA)],
 ];
 return stmtTable(d,"Income statement (₹ crore)",inc,Y)
  +tbl(["Growth",...Y],g)
  +stmtTable(d,"Balance sheet (₹ crore)",bal,Y)
  +stmtTable(d,"Cash flow (₹ crore)",cf,Y)
  +sub("Key ratios by year",tbl(["Computed from the statements above",...Y],ratios))
  +CNOTE(d);
}
function dividends(d){
 if(!d.corporate)return`<p class="k">Not saved for this stock yet.</p>`;
 const c=d.corporate, by=c.dividendsByYear||{}, list=c.dividends||[];
 const years=Object.keys(by).sort().reverse(), total=Object.values(by).reduce((a,b)=>a+b,0);
 const cnt={};list.forEach(([dt])=>{const y=dt.slice(0,4);cnt[y]=(cnt[y]||0)+1});
 if(!years.length)return`<p class="k">No dividends found in the source for this stock${c.listed?` since ${esc(c.listed)}`:""}.</p>`;
 return`<div class="grid" style="margin-bottom:8px"><div><div class="k">Paid since listing</div><div class="v">${rupee(total)}</div><div class="k">per share</div></div><div><div class="k">Listed</div><div class="v" style="font-size:16px">${esc(c.listed||"n/a")}</div></div><div><div class="k">Years with a dividend</div><div class="v">${years.length}</div></div><div><div class="k">Payments on record</div><div class="v">${list.length}</div></div></div>`
 +tbl(["Year","Dividend per share ₹","Payments"],years.map(y=>[y,rupee(by[y]),cnt[y]||"–"]))
 +`<details style="margin-top:6px"><summary>Every payment (date and amount)</summary>${tbl(["Ex-date","Amount ₹"],[...list].reverse().map(([dt,a])=>[dt,rupee(a)]))}</details>`;
}
function splits(d){
 if(!d.corporate)return`<p class="k">Not saved for this stock yet.</p>`;
 const S=d.corporate.splits||[];
 if(!S.length)return`<p class="k">No splits or bonus issues found in the source for this stock.</p>`;
 const meaning=r=>r>1&&Math.abs(r-Math.round(r))<1e-6?`Split 1 into ${Math.round(r)}, or a 1:1 bonus (each share becomes ${Math.round(r)})`:r>1?`Bonus: 1 new share for every ${N3(1/(r-1),1)} held`:`Reverse split`;
 return tbl(["Date","Factor","What it means"],[...S].reverse().map(([dt,r])=>[dt,`×${N3(r,2)}`,meaning(r)]))+`<p class="k" style="margin-top:6px">Yahoo lists splits and bonus issues together. A whole-number factor can be a split or a 1:1 bonus, so check the company's notice. Your holdings are already adjusted in the portal for those you recorded.</p>`;
}

// ---------- daily numbers ----------
const ago=(dt)=>{if(!dt)return null;const n=Math.round((Date.now()-new Date(dt))/864e5);return n<=0?"today":n===1?"1 day ago":n+" days ago"};
const yn=v=>v==null?NA:v?'<span class="up">Yes</span>':'<span class="dn">No</span>';
const rec=k=>k?esc(String(k).replace(/_/g," ")).toUpperCase():NA;
function daily(d,r,dd){
 if(!r)return`<p class="k">No price history was found for this stock in the daily update.</p>`;
 const eps=d&&d.quarterly?(ttm(d.quarterly)||{}).epsDiluted:null, i=(d&&d.info)||{};
 const stale=r.pd&&dd&&r.pd!==dd.asOf;
 const L=kv([
  ["Last close",`${rupee(r.px)}${stale?` <span class="k">(${esc(r.pd)})</span>`:""}`],
  ["1-day change",growth(r.chg)],
  ["52-week high",rupee(r.hi52)+(r.hi52&&r.px?` <span class="k">(${pctRaw((r.px/r.hi52-1)*100)} from high)</span>`:"")],
  ["52-week low",rupee(r.lo52)+(r.lo52&&r.px?` <span class="k">(${pctRaw((r.px/r.lo52-1)*100)} above low)</span>`:"")],
  ["Return, 1 month",growth(r.r1m)],["Return, 6 months",growth(r.r6m)],["Return, 1 year",growth(r.r1y)],
  ["RSI (14 days)",r.rsi==null?NA:N3(r.rsi,0)],
  ["Above 50-day average",yn(r.a50==null?null:!!r.a50)],["Above 200-day average",yn(r.a200==null?null:!!r.a200)],
  ["Average volume (20 days)",N3(r.vol,0)??NA],
  ["Volume surge (5 days vs 50 days)",r.vsr==null?NA:N3(r.vsr,2)+"×"],
  ["Average traded value per day",r.tov==null?NA:`₹${N3(r.tov,1)} cr`],
 ]);
 const R=kv([
  ["P/E (price ÷ last 4 quarters' EPS)",r.pe==null?NA:N3(r.pe,1)],
  ["P/B (price ÷ book value)",r.pb==null?NA:N3(r.pb,2)],
  ["Market cap",cr(r.mc)],
  ["Dividend yield (last 12 months)",r.dy==null?NA:N3(r.dy,2)+"%"],
  ["EPS, last 4 quarters",rupee(eps!=null?eps:i.trailingEps)],
  ["Book value per share",rupee(i.bookValue)],
  ["Analyst consensus",rec(r.rec)],
  ["Analysts covering",r.na==null?NA:N3(r.na,0)],
  ["Target price (average)",rupee(r.tp)+(r.up!=null?` <span class="k">(${r.up>=0?"+":"−"}${N3(Math.abs(r.up),1)}% from close)</span>`:"")],
  ["Target range",r.tl!=null&&r.th!=null?`₹${N3(r.tl,0)} – ₹${N3(r.th,0)}`:NA],
  ["Beta (vs market)",r.beta==null?NA:N3(r.beta,2)],
 ]);
 const nr=r.nr?(r.nr>=new Date().toISOString().slice(0,10)?`Results expected on <b>${esc(r.nr)}</b>.`:`Results were due on <b>${esc(r.nr)}</b>; the quarterly figures below refresh when Yahoo publishes them.`):"";
 return`<div class="two"><div>${sub("Price and trading",L)}</div><div>${sub("Valuation and analysts",R)}</div></div>
 <p class="k" style="margin-top:6px">${nr} P/E, P/B, market cap and yield are recalculated every day from the close and the saved per-share figures. Analyst columns are refreshed on a rolling basis${r.an?` (this stock: ${esc(r.an)})`:""}.</p>`;
}

// ---------- the card ----------
function msgFor(sym,r,dd,d){
 if(dd&&dd.err==="nodecomp")return"Your browser cannot unpack the compressed data. Use a recent Chrome, Edge, Safari 16.4 or newer, or Firefox 113 or newer.";
 if(d&&d.status==="nodata"||r&&r.st==="nodata")return`Yahoo Finance returned no company statements for ${esc(sym)}. This can happen for new listings, SME stocks or suspended shares. It is retried automatically (after 3, 14, then 30 days).`;
 if(r&&r.st==="pending"&&dd&&dd.meta)return`Company statements for ${esc(sym)} are queued. The first full load is spread over the nightly updates: ${N3(dd.meta.ok,0)} of ${N3(dd.meta.stocks,0)} stocks are done so far.`;
 return`No saved company statements for ${esc(sym)} yet. They arrive with the next update.`;
}
function card(sym){
 const d=DT[sym], H='<div class="card" id="detcard">';
 if(!d||d.loading)return`${H}<h3>Company details</h3><p class="d">Loading…</p></div>`;
 const dd=d.dd, r=d.daily;
 const full=d.rec&&d.rec.status==="ok"?d.rec:null;
 const head=`<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><h3 style="margin:0">Company details</h3><span class="k">${dd&&dd.asOf?`Prices ${esc(dd.asOf)}`:""}${full&&full.fetched?` · statements saved ${esc(String(full.fetched).slice(0,10))}`:""}</span></div>`;
 if(!full){
  return`${H}${head}<p class="d" style="margin:6px 0">${msgFor(sym,r,dd,d.rec)}</p>${r?sec("Today's numbers",daily(null,r,dd)):""}</div>`;
 }
 const i=full.info||{}, h=full.holders||{}, ins=(h.institutional||[]).slice(0,10);
 const c=full.coverage;
 const web=i.website&&/^https?:\/\//i.test(i.website)?`<a href="${esc(i.website)}" target="_blank" rel="noopener noreferrer">${esc(i.website.replace(/^https?:\/\/(www\.)?/i,""))}</a>`:NA;
 return`${H}${head}
 <p class="d" style="margin:6px 0 4px">${i.sector?esc(i.sector):"Sector n/a"}${i.industry?" · "+esc(i.industry):""}. Yahoo Finance. Statements refresh when the company reports; prices and ratios refresh daily. Live price is from NSE above.</p>
 ${sec("Today's numbers",daily(full,r,dd))}
 ${sec("Quarterly results",quarters(full))}
 ${sec("Annual results",annual(full))}
 <div class="two">
  <div><h4>Profitability and balance sheet</h4>${kv([["Profit margin",pct(i.profitMargins)],["Operating margin",pct(i.operatingMargins)],["EBITDA margin",pct(i.ebitdaMargins)],["Gross margin",pct(i.grossMargins)],["Return on equity",pct(i.returnOnEquity)],["Return on assets",pct(i.returnOnAssets)],["Debt to equity",ratio(i.debtToEquity)],["Current ratio",N3(i.currentRatio,2)??NA],["Quick ratio",N3(i.quickRatio,2)??NA],["Total cash",cr(i.totalCash!=null?i.totalCash/1e7:null)],["Total debt",cr(i.totalDebt!=null?i.totalDebt/1e7:null)],["Revenue growth (latest)",pct(i.revenueGrowth)],["Earnings growth (latest)",pct(i.earningsGrowth)]])}</div>
  <div><h4>More valuation measures</h4>${kv([["P/E (Yahoo, trailing)",N3(i.trailingPE,1)??NA],["P/E (forward estimate)",N3(i.forwardPE,1)??NA],["PEG ratio",N3(i.pegRatio,2)??NA],["Price to sales",N3(i.priceToSalesTrailing12Months,2)??NA],["EV / EBITDA",N3(i.enterpriseToEbitda,2)??NA],["EV / revenue",N3(i.enterpriseToRevenue,2)??NA],["Enterprise value",cr(i.enterpriseValue!=null?i.enterpriseValue/1e7:null)],["Shares outstanding",N3(i.sharesOutstanding,0)??NA],["Free float shares",N3(i.floatShares,0)??NA],["Dividend per share (annual rate)",rupee(i.dividendRate)],["Dividend payout ratio",pct(i.payoutRatio)],["5-year average dividend yield",N3(i.fiveYearAvgDividendYield,2)==null?NA:N3(i.fiveYearAvgDividendYield,2)+"%"],["Free cash flow",cr(i.freeCashflow!=null?i.freeCashflow/1e7:null)],["Operating cash flow",cr(i.operatingCashflow!=null?i.operatingCashflow/1e7:null)]])}<p class="k" style="margin-top:4px">As at the last results fetch. The daily table above recalculates P/E and P/B from today's close.</p></div>
 </div>
 ${sec("Dividends since listing",dividends(full))}
 ${sec("Splits and bonus issues",splits(full))}
 ${sec("Ownership",kv([["Promoters and insiders",pctRaw(i.heldPercentInsiders!=null?i.heldPercentInsiders*100:null)],["Institutions",pct(i.heldPercentInstitutions)]]))}
 ${ins.length?sec("Top institutional holders",tbl(["Holder","Shares","% of company","Value ₹cr","Reported"],ins.map(x=>[esc(x.holder),N3(x.shares,0),N3(x.pctOut,2)+"%",N3(x.valueCr,1)??NA,esc(x.reported||"–")]))):""}
 ${sec("Profile",kv([["Sector",i.sector?esc(i.sector):NA],["Industry",i.industry?esc(i.industry):NA],["Employees",N3(i.fullTimeEmployees,0)??NA],["Headquarters",[i.city,i.state,i.country].filter(Boolean).map(esc).join(", ")||NA],["Website",web],["Listed",full.corporate&&full.corporate.listed?esc(full.corporate.listed):NA]]))}
 ${full.longBusinessSummary?`<details style="margin-top:10px"><summary>About the company</summary><p class="d" style="margin-top:6px">${esc(full.longBusinessSummary)}</p></details>`:""}
 ${sec("Data freshness",kv([["Statements, dividends, holders (quarterly tier)",full.fetched?esc(String(full.fetched).replace("T"," ").slice(0,16))+" UTC"+(ago(full.fetched)?` <span class="k">(${ago(full.fetched)})</span>`:""):NA],["Latest quarter held",full.latestQ?esc(full.latestQ):NA],["Prices and ratios (daily tier)",dd&&dd.asOf?esc(dd.asOf):NA],["Fields found",c?`${c.found} of ${c.of}`:NA]]))}
 <p class="k" style="margin-top:10px">"n/a" means the source did not return the value. Nothing is estimated; ratios marked computed are arithmetic on the saved figures.</p>
</div>`;
}
window.detLoad=async sym=>{
 if(DT[sym]&&!DT[sym].loading)return;
 DT[sym]={loading:1};
 let rec=null, dd=null;
 try{[dd,rec]=await Promise.all([ddLoad(),unpack("/dq/"+fn(sym)+".bin").catch(e=>e&&e.message==="nodecomp"?{status:"nodecomp"}:null)])}catch(e){}
 if(rec&&rec.status==="nodecomp"){dd={err:"nodecomp"};rec=null}
 const r=dd&&dd.get?dd.get(sym):null;
 DT[sym]=rec&&rec.status==="ok"?Object.assign({},rec,{rec,dd,daily:r}):{none:1,rec,dd,daily:r};
 const el=$("detcard");if(el&&SP&&SP.sym===sym)el.outerHTML=card(sym);
 if(window.X&&X.refreshStockHeader)X.refreshStockHeader();
};
const dr1=spDraw;
spDraw=function(){dr1();const k=SP.sym,e=$("spc");
 if(e&&!$("detcard"))e.insertAdjacentHTML("afterend",card(k));
 detLoad(k);
};
window.DLDetails={card,fn,unpack};
})();
