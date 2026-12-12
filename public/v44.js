// v44: NSE data check. Lists the official NSE MCP tools through the worker and lets you run any one.
// Tool names are filled from the server's own list, so there is nothing to type and nothing to get wrong.
(()=>{
const N={probe:null,res:null,busy:0,srv:"live",tool:"cm_get_stock_quote",args:'{"symbol":"RELIANCE"}'};
window.NSE=N;
const FALLBACK={live:["cm_get_stock_quote","cm_get_equity_stocks","nse_get_market_movers","cm_get_index_quote","cm_get_closing_bell","cm_get_open_bell"],bhavcopy:["get_stock_history","get_price_performance","get_52_week_high_low","get_corporate_actions","get_ltp_by_date","search_symbols"]};
const LBL={live:"Live quotes",bhavcopy:"End-of-day history"};
if(!EXTRA.includes("NSE Data"))EXTRA.push("NSE Data");if(!TABS.includes("NSE Data"))TABS.push("NSE Data");
const toolsOf=s=>Array.isArray(N.probe?.[s])&&N.probe[s].length?N.probe[s].map(t=>t.name):FALLBACK[s];
const infoOf=(s,t)=>Array.isArray(N.probe?.[s])?N.probe[s].find(x=>x.name===t):null;
// Pre-fill inputs from the tool's own input list, so the example works without typing
const exampleArgs=(s,t)=>{const i=infoOf(s,t),a=i?i.args:[],o={};if(a.includes("symbol")||!i)o.symbol="RELIANCE";if(a.includes("indexName"))o.indexName="NIFTY 50";if(a.includes("months"))o.months=3;if(a.includes("days"))o.days=20;if(a.includes("limit"))o.limit=10;return o};
const pick=(s,t)=>{N.srv=s;N.tool=toolsOf(s).includes(t)?t:toolsOf(s)[0];N.args=JSON.stringify(exampleArgs(s,N.tool));};
window.nseSet=(k,v)=>{if(k==="srv")pick(v,null);else if(k==="tool"){N.tool=v;N.args=JSON.stringify(exampleArgs(N.srv,v))}render()};
window.nseProbe=async()=>{N.busy=1;N.probe=null;render();try{N.probe=await(await fetch("/api/nse/probe")).json()}catch(e){N.probe={error:"Could not reach the portal server. Check your connection and try again."}}N.busy=0;if(N.probe&&!N.probe.error)pick(N.srv,N.tool);render()};
window.nseCall=async()=>{
 const t=(N.tool||"").trim(), a=(N.args||"").trim()||"{}";
 if(!t){N.res={error:"Choose a tool first. Tap Check NSE connection, then pick one from the list."};return render()}
 try{const o=JSON.parse(a);if(!o||typeof o!=="object"||Array.isArray(o))throw 0}catch(e){N.res={error:'Inputs must be a JSON object, for example {"symbol":"RELIANCE"}.'};return render()}
 N.busy=1;N.res=null;render();
 try{N.res=await(await fetch(`/api/nse/call?server=${encodeURIComponent(N.srv)}&tool=${encodeURIComponent(t)}&args=${encodeURIComponent(a)}`)).json()}catch(e){N.res={error:"Could not reach the portal server. Check your connection and try again."}}
 N.busy=0;render()};
const summary=()=>{const P=N.probe;if(!P)return"";if(P.error)return`<div class="callout bad">${esc(P.error)}</div>`;
 const parts=["bhavcopy","live"].map(k=>Array.isArray(P[k])?`<b>${LBL[k]}</b>: connected, ${P[k].length} tools`:`<b>${LBL[k]}</b>: not reachable (${esc(P[k]?.error||"no answer")})`);
 const ok=["bhavcopy","live"].some(k=>Array.isArray(P[k])&&P[k].length);
 return`<div class="callout ${ok?"":"bad"}">${parts.join("<br>")}</div>`};
const list=k=>{const P=N.probe;if(Array.isArray(P?.[k])&&P[k].length)return`<div class="tw"><table><tr><th>Tool</th><th>Inputs</th></tr>${P[k].map(t=>`<tr><td><b>${esc(t.name)}</b><br><span class="k">${esc(t.about)}</span></td><td>${esc(t.args.join(", "))}</td></tr>`).join("")}</table></div>`;return`<p class="d">${esc(P?.[k]?.error||"No tools listed.")}</p>`};
const resBox=()=>{const r=N.res;if(!r)return"";if(r.error)return`<div class="callout bad"><b>Could not run this.</b> ${esc(r.error)}</div>`;if(r.ok===false)return`<div class="callout bad"><b>NSE returned an error.</b> ${esc(r.error||"Try different inputs.")}</div>`;return`<div class="callout"><b>Answer received.</b></div><pre style="white-space:pre-wrap;max-height:320px;overflow:auto;font-size:12px">${esc(JSON.stringify(r.data,null,1).slice(0,6000))}</pre>`};
const page=()=>{const tools=toolsOf(N.srv),busy=N.busy;
 return`<div class="card"><h3>NSE data check</h3><p class="d">NSE publishes free MCP servers for end-of-day prices (5 years, with corporate actions) and quotes delayed 1 to 3 minutes. They do not carry quarterly results.</p><button class="btn" onclick="nseProbe()" ${busy?"disabled":""}>${busy&&!N.res?"Checking…":"Check NSE connection"}</button>${summary()}</div>
 ${N.probe&&!N.probe.error?`<div class="card"><h3>End-of-day history server</h3>${list("bhavcopy")}</div><div class="card"><h3>Live quotes server</h3>${list("live")}</div>`:""}
 <div class="card"><h3>Try a tool</h3><p class="d">Pick a server and a tool. The inputs fill in automatically; edit them if you want.</p><div class="row"><label class="k">Server<select onchange="nseSet('srv',this.value)">${["live","bhavcopy"].map(s=>`<option value="${s}" ${s===N.srv?"selected":""}>${LBL[s]}</option>`).join("")}</select></label><label class="k">Tool<select onchange="nseSet('tool',this.value)">${tools.map(t=>`<option ${t===N.tool?"selected":""}>${esc(t)}</option>`).join("")}</select></label></div><label class="k" style="display:block;margin-top:8px">Inputs as JSON<input value="${esc(N.args)}" oninput="NSE.args=this.value" style="width:100%"></label><div class="row" style="margin-top:8px"><button class="btn" onclick="nseCall()" ${busy?"disabled":""}>${busy&&N.probe?"Running…":"Run"}</button></div>${resBox()}</div>`};
const r0=render;render=function(){if(tab==="NSE Data"){nav();$("app").innerHTML=page();return}r0()};
})();
render();
