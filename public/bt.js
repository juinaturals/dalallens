// Batch B: results of the Buy, Hold, Trim and Exit rules over history, shown in My Analysis.
// Data: public/portfolio-backtest.json, written by scripts/portfolio-backtest.mjs in the nightly update.
(()=>{
 const BT={data:undefined,loading:0};
 const pc=x=>x==null||!isFinite(x)?"–":(x>=0?"+":"")+Number(x).toFixed(1)+"%";
 const f2=x=>x==null||!isFinite(x)?"–":Number(x).toFixed(2);
 const f1=x=>x==null||!isFinite(x)?"–":Number(x).toFixed(1);
 async function load(){
  if(BT.data!==undefined||BT.loading)return;BT.loading=1;
  try{const r=await fetch("/portfolio-backtest.json?"+Math.floor(Date.now()/36e5));BT.data=r.ok?await r.json():null}catch(e){BT.data=null}
  BT.loading=0;if(tab==="My Analysis"&&typeof render==="function")render();
 }
 function verdict(d){
  const s=d.strategy||{},n=d.nifty||{},l=(d.outOfSampleSplit||{}).last40||{};
  if(s.cagrPct==null||n.cagrPct==null)return"Not enough data to compare.";
  if(s.cagrPct>n.cagrPct&&(l.cagrPct??0)>0)return"Over this period the rules beat Nifty, and the later 40% still made money. Check the cost sensitivity and the limits below before relying on it.";
  if(s.cagrPct>n.cagrPct)return"Over this period the rules beat Nifty, but the later 40% is weaker. Treat that as a warning, not a result.";
  return"Over this period the rules did not beat Nifty. Do not use them as the only basis for buying or selling.";
 }
 function card(){
  if(BT.data===undefined){load();return`<div class="card" id="btcard"><h3>Portfolio backtest</h3><p class="d">Loading…</p></div>`}
  const d=BT.data;
  if(!d)return`<div class="card" id="btcard"><h3>Portfolio backtest</h3><p class="d">Not run yet. The nightly update writes it once the price history is in place. It tests the trend and chart rules, not the business-score rules.</p></div>`;
  const s=d.strategy||{},n=d.nifty||{},e=d.equalWeightHold||{},sp=d.outOfSampleSplit||{},a=d.assumptions||{},c=a.costs||{},rc=d.ruleCounts||{};
  const row=(k,x,y,z,fm=pc)=>`<tr><td style="text-align:left">${k}</td><td>${fm(x)}</td><td>${fm(y)}</td><td>${fm(z)}</td></tr>`;
  return`<div class="card" id="btcard">
   <h3>Portfolio backtest: Buy, Hold, Trim and Exit rules</h3>
   <p class="d">${esc(String(d.stockCount||""))} stocks, ${esc(d.period?.from||"")} to ${esc(d.period?.to||"")} (${f1(d.period?.years)} years). Costs assumed: ${c.buyBps??"–"} basis points to buy, ${c.sellBps??"–"} to sell. Decisions are weekly and use only past prices. Each trade is carried out at the next decision day's close.</p>
   ${a.guards?`<p class="d">Holds up to ${a.maxPositions} stocks. Guards: buys need ₹${f1(a.guards.minTradedValue/1e7)} crore traded a day (60-day median) and a price of ₹${a.guards.minPrice} or more${a.guards.marketFilter?"; no new buys while the Nifty is below its 200-day average":""}${a.guards.stopPct?`; sell all after a ${a.guards.stopPct}% fall from the highest close since buying`:""}${a.guards.rankBy==="smooth"?"; steadiest risers are bought first":""}.</p>`:""}
   <div class="callout ${(s.cagrPct??0)>(n.cagrPct??0)?"":"warn"}" style="margin:8px 0">${esc(verdict(d))}</div>
   <div class="tw"><table><tr><th style="text-align:left">Measure</th><th>Rules</th><th>Nifty</th><th>Equal-weight hold</th></tr>
    ${row("Yearly return (CAGR)",s.cagrPct,n.cagrPct,e.cagrPct)}
    ${row("Total return",s.totalReturnPct,n.totalReturnPct,e.totalReturnPct)}
    ${row("Worst fall from a peak",s.maxDrawdownPct,n.maxDrawdownPct,e.maxDrawdownPct)}
    ${row("Volatility (yearly)",s.volPct,n.volPct,e.volPct,v=>v==null?"–":f1(v)+"%")}
    ${row("Sharpe (return per unit of risk)",s.sharpe,n.sharpe,e.sharpe,f2)}
   </table></div>
   <h4>Trades and rule activity</h4>
   <p class="d">${s.count??"–"} trades · win rate ${f1(s.winRatePct)}% · average return per trade ${pc(s.avgReturnPct)} · average holding ${s.avgDays??"–"} days · invested ${f1(s.exposurePct)}% of the time · most positions open at once ${s.maxConcurrent??"–"}.</p>
   <p class="d">Decisions: buy signals ${rc.BUY??0}, sell-all signals ${rc.SELL_ALL??0}, trim signals ${rc.TRIM??0}, hold ${rc.HOLD??0}, no action ${rc.NONE??0}.</p>
   <h4>Does it hold up in both periods?</h4>
   <div class="tw"><table><tr><th style="text-align:left">Period</th><th>Yearly return</th><th>Sharpe</th><th>Worst fall</th></tr>
    <tr><td style="text-align:left">First 60% of the test</td><td>${pc(sp.first60?.cagrPct)}</td><td>${f2(sp.first60?.sharpe)}</td><td>${pc(sp.first60?.maxDrawdownPct)}</td></tr>
    <tr><td style="text-align:left">Last 40% of the test</td><td>${pc(sp.last40?.cagrPct)}</td><td>${f2(sp.last40?.sharpe)}</td><td>${pc(sp.last40?.maxDrawdownPct)}</td></tr></table></div>
   <h4>What if costs were higher?</h4>
   <div class="tw"><table><tr><th style="text-align:left">Costs</th><th>Yearly return</th><th>Sharpe</th></tr>${(d.costSensitivity||[]).map(x=>`<tr><td style="text-align:left">${x.costMultiplier===0?"None":x.costMultiplier===1?"As assumed":"Double"}</td><td>${pc(x.cagrPct)}</td><td>${f2(x.sharpe)}</td></tr>`).join("")}</table></div>
   <h4>Last 10 trades</h4>
   <div class="tw"><table><tr><th style="text-align:left">Stock</th><th>Bought</th><th>Sold</th><th>Rule</th><th>Return</th><th>Days</th></tr>${(d.recentTrades||[]).slice(-10).reverse().map(t=>`<tr><td style="text-align:left">${esc(t.sym)}</td><td>${esc(t.buyDate)}</td><td>${esc(t.sellDate)}</td><td>${esc(t.kind)}</td><td>${pc(t.ret)}</td><td>${t.days}</td></tr>`).join("")}</table></div>
   ${(d.dataCheck?.warnings||[]).map(x=>`<p class="wn">${esc(x)}</p>`).join("")}
   ${d.delistedIncluded?`<p class="d">${d.delistedIncluded} delisted companies are included. Selling them at the last price instead of half gives ${d.delistedAtLastPrice?.cagrPct}% a year.</p>`:""}
   <p><a href="/tracker.html">Call tracker: how these rules do from now on</a></p>
   <h4>Limits of this test</h4><ul class="d" style="padding-left:18px">${(d.caveats||[]).map(x=>`<li>${esc(x)}</li>`).join("")}</ul>
   <p class="k">Generated ${esc(String(d.generated||"").slice(0,16).replace("T"," "))} UTC. Educational only, not investment advice.</p>
  </div>`;
 }
 // Shown in the Risk section of My Analysis (mx2.js calls mx2Extra on every redraw).
 window.mx2Extra=(secs)=>{if(secs&&secs.Risk)secs.Risk.insertAdjacentHTML("beforeend",card())};
})();
