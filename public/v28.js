// v28: accessible tax ledger, dated FIFO estimates, and quantities in portfolio analysis.
(()=>{
const currentFY=()=>{const d=new Date(),y=d.getUTCFullYear()-(d.getUTCMonth()<3?1:0);return`${y}-${y+1}`};
const fyOf=d=>{const x=new Date(d),y=x.getUTCFullYear()-(x.getUTCMonth()<3?1:0);return`${y}-${y+1}`};
const fyLabel=k=>`FY ${k.slice(0,4)}–${k.slice(5)}`;
const settings=()=>({st:20,lt:12.5,exemption:125000,cess:4,...(ls("dl_tax_cfg")||{})});
const validTrades=T=>(T||[]).filter(t=>t&&t.s&&Number.isFinite(t.d)&&t.d>0&&t.q>0&&t.p>0).slice().sort((a,b)=>a.d-b.d);
const dayKey=d=>new Date(d).toISOString().slice(0,10);
const heldOverYear=(buy,sell)=>{
 const b=new Date(buy),s=new Date(sell),y=b.getUTCFullYear()+1,m=b.getUTCMonth(),day=b.getUTCDate();
 const last=new Date(Date.UTC(y,m+1,0)).getUTCDate(),cutoff=Date.UTC(y,m,Math.min(day,last));
 return sell>cutoff;
};
function ledger(T,actions=ls("dl_actions")||[]){
 const matches=[],openLots={},unknown=[];
 const by={};
 for(const t of validTrades(T)){(by[t.s]||=[]).push({...t})}
 for(const a of actions.filter(a=>["split","bonus"].includes(a.type)&&Number.isFinite(a.d)&&a.factor>0))(by[a.s]||=[]);
 for(const [s,rows] of Object.entries(by)){
  const lots=[];
  const days={};
  for(const t of rows)(days[dayKey(t.d)]||=[]).push(t);
  const CA=actions.filter(a=>a.s===s&&["split","bonus"].includes(a.type)&&Number.isFinite(a.d)&&a.factor>0);
  CA.forEach(a=>(days[dayKey(a.d)]||=[]));
  for(const day of Object.keys(days).sort()){
   const d=Date.parse(`${day}T00:00:00Z`);
   for(const a of CA.filter(x=>dayKey(x.d)===day)){
    if(a.type==="split")lots.forEach(l=>{l.q*=a.factor;l.p/=a.factor});
    else lots.push({s,q:lots.reduce((n,l)=>n+l.q,0)*a.factor,p:0,d});
   }
   const B=days[day].filter(t=>t.buy),S=days[day].filter(t=>!t.buy);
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
 const lotQty=lots.reduce((n,l)=>n+l.q,0);
 if(!lots.length||held+1e-6<qty||Math.abs(lotQty-held)>1e-4)return{unknown:true};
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
render=function(){if(tab==="Tax"){$("app").innerHTML=taxPage();return}render0()};
nav();
})();
