// v45: live NSE quote on every stock page, next to the portal's stored figures, with a field-by-field check.
// Also loads the full NSE equity list from the NSE Data panel. NSE does not supply PE, EPS, market cap or results;
// those stay on the stored (Yahoo-based) figures and are labelled as such.
(()=>{
const LV={}, ALL={state:null}, N2=(x,d=2)=>x==null||!isFinite(x)?"–":Number(x).toLocaleString("en-IN",{maximumFractionDigits:d});
const pcT=x=>x==null?"–":`<span class="${x>=0?"up":"dn"}">${x>=0?"+":""}${N2(x,2)}%</span>`;
const istTime=s=>s?String(s).replace("T"," ").slice(0,16)+" (exchange time)":"–";

function row(name,nse,stored,note){return`<tr><td style="text-align:left">${name}</td><td>${nse}</td><td>${stored}</td><td style="text-align:left;white-space:normal" class="k">${note}</td></tr>`}

function card(sym){
 const r=LV[sym];
 if(!r||r.loading)return`<div class="card" id="nsecard"><h3>Live from NSE</h3><p class="d">Loading live quote…</p></div>`;
 if(r.err)return`<div class="card" id="nsecard"><h3>Live from NSE</h3><p class="d">${esc(r.err)}</p><button class="chip" onclick="nseLive('${esc(sym)}',true)">Try again</button></div>`;
 const q=r.q, st=get(sym)||{};
 const rng=q.hi52&&q.lo52&&q.hi52>q.lo52?(q.p-q.lo52)/(q.hi52-q.lo52)*100:null;
 const fromHi=q.hi52?(q.p/q.hi52-1)*100:null;
 const eps=st.pe&&st.price>0?st.price/st.pe:null;          // EPS implied by the stored price and PE (Yahoo basis)
 const peLive=eps>0?q.p/eps:null;
 const gap=st.price?(q.p/st.price-1)*100:null;
 const stale=gap!=null&&Math.abs(gap)>3;
 return`<div class="card" id="nsecard">
  <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><h3 style="margin:0">Live from NSE</h3><span class="k">Last traded ₹${N2(q.p,2)} · ${istTime(q.at)}</span></div>
  <div class="grid" style="margin:10px 0"><div><div class="k">Change</div><div class="v">${pcT(q.chp)}</div><div class="k">₹${N2(q.ch,2)}</div></div><div><div class="k">Day range</div><div class="v" style="font-size:15px">₹${N2(q.l,2)} – ${N2(q.h,2)}</div><div class="k">Open ₹${N2(q.o,2)} · prev ₹${N2(q.pc,2)}</div></div><div><div class="k">Volume</div><div class="v" style="font-size:16px">${N2(q.v,0)}</div><div class="k">Turnover ₹${N2(q.valCr,2)} cr</div></div><div><div class="k">30-day change</div><div class="v">${pcT(q.ch30)}</div></div></div>
  ${q.hi52&&q.lo52?`<div class="k" style="margin:4px 0">52-week range ₹${N2(q.lo52,2)} – ₹${N2(q.hi52,2)}: price is at ${N2(rng,0)}% of the range, ${N2(fromHi,1)}% from the high.</div><div style="height:8px;background:var(--bd);border-radius:4px;position:relative;margin:6px 0 12px"><span style="position:absolute;left:0;top:0;height:8px;width:${Math.max(0,Math.min(100,rng||0))}%;background:var(--ac);border-radius:4px"></span></div>`:""}
  <h4>Field check: NSE live against stored figures</h4>
  <div class="tw"><table><tr><th style="text-align:left">Field</th><th>NSE live</th><th>Stored</th><th style="text-align:left">Source and note</th></tr>
  ${row("Price ₹",N2(q.p,2),N2(st.price,2),stale?`<span class="dn">Stored figure is ${N2(gap,1)}% away. Stored prices can be older; trust the live figure.</span>`:"Stored price is close to the live price.")}
  ${row("PE",N2(peLive,1),N2(st.pe,1),st.pe?"Stored PE is trailing (Yahoo EPS). The live column re-prices it at today's price, so the two match when the price has not moved.":"Not stored for this stock. NSE does not supply PE.")}
  ${row("EPS ₹",`–`,N2(eps,2),"NSE does not supply EPS. Stored figure is implied from stored price and PE.")}
  ${row("Market cap",`–`,st.mcap?"₹"+N2(st.mcap/1e7,0)+" cr":`<span class="wn">not stored</span>`,"NSE does not supply market cap. Only the stored value is shown; blank means no data yet.")}
  ${row("Sector",`–`,esc(st.sector||"–"),"From the portal's stored classification.")}
  ${row("52-week high / low",`₹${N2(q.hi52,2)} / ${N2(q.lo52,2)}`,"–","NSE, end of day.")}
  ${row("Quarterly results",`–`,"see Stock page","NSE does not carry results. They come from the stored Yahoo figures below.")}
  </table></div>
  <p class="k" style="margin-top:8px">Live figures are NSE's last trade and can be a day old when the market is closed. Stored figures come from the nightly update.</p>
 </div>`;
}

window.nseLive=async(sym,force)=>{
 if(!force&&LV[sym]&&!LV[sym].loading&&Date.now()-LV[sym].at<60000)return;
 LV[sym]={loading:1};
 try{const x=await(await fetch("/api/nse/equity/"+encodeURIComponent(sym))).json();
  if(x.error)LV[sym]={err:x.error};else LV[sym]={q:x.q,at:x.at,t:Date.now()};
 }catch(e){LV[sym]={err:"Could not reach the portal server. Check your connection and try again."}}
 const el=$("nsecard");if(el&&SP&&SP.sym===sym)el.outerHTML=card(sym);
};

const dr0=spDraw;
spDraw=function(){dr0();const k=SP.sym,e=$("spc");
 if(e&&!$("nsecard"))e.insertAdjacentHTML("beforebegin",card(k));
 nseLive(k);
};

// ---------- NSE Data panel: whole equity list ----------
const allCard=()=>{const A=ALL.state;
 if(!A)return`<div class="card"><h3>Whole NSE equity list</h3><p class="d">One request that returns every equity stock NSE publishes, with the latest price, volume and 52-week range.</p><button class="btn" onclick="nseAll()">Load all equity stocks</button></div>`;
 if(A.loading)return`<div class="card"><h3>Whole NSE equity list</h3><p class="d">Loading…</p></div>`;
 if(A.err)return`<div class="card"><h3>Whole NSE equity list</h3><p class="callout bad">${esc(A.err)}</p><button class="chip" onclick="nseAll()">Try again</button></div>`;
 const top=[...A.stocks].filter(x=>x.chp!=null).sort((a,b)=>b.chp-a.chp).slice(0,5), act=[...A.stocks].sort((a,b)=>b.valCr-a.valCr).slice(0,5);
 const tbl=xs=>`<div class="tw"><table><tr><th>Stock</th><th>Price</th><th>Change</th><th>Turnover ₹ cr</th></tr>${xs.map(x=>`<tr><td><b>${esc(x.s)}</b> <span class="k">${esc(x.ser||"")}</span></td><td>${N2(x.p,2)}</td><td>${pcT(x.chp)}</td><td>${N2(x.valCr,2)}</td></tr>`).join("")}</table></div>`;
 return`<div class="card"><h3>Whole NSE equity list</h3><p class="d">Received <b>${A.count}</b> equity stocks, last trade time ${istTime(A.at)}. ${A.count<A.total?"NSE returned fewer than expected.":""}</p><button class="chip" onclick="nseAll()">Reload</button></div>
 <div class="two"><div class="card"><h3>Top gainers today</h3>${tbl(top)}</div><div class="card"><h3>Most traded by value</h3>${tbl(act)}</div></div>`};
window.nseAll=async()=>{ALL.state={loading:1};render();
 try{const x=await(await fetch("/api/nse/equities")).json();
  ALL.state=x.error?{err:x.error}:{at:x.at,count:x.returned??x.stocks.length,total:x.returned??x.stocks.length,stocks:x.stocks};
 }catch(e){ALL.state={err:"Could not reach the portal server."}}
 render();};
const r1=render;
render=function(){r1();if(tab==="NSE Data"&&$("app"))$("app").insertAdjacentHTML("beforeend",allCard())};
})();
render();
