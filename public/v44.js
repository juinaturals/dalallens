// v44: NSE data check. Lists the official NSE MCP tools through the worker and lets you try any one, so adapters use the real tool names.
(()=>{
const N={probe:null,res:null,busy:0};
if(!EXTRA.includes("NSE Data"))EXTRA.push("NSE Data");if(!TABS.includes("NSE Data"))TABS.push("NSE Data");
window.nseProbe=async()=>{N.busy=1;N.probe=null;render();try{N.probe=await(await fetch("/api/nse/probe")).json()}catch(e){N.probe={error:"Could not reach the portal server."}}N.busy=0;render()};
window.nseCall=async()=>{const s=$("nse_s").value,t=$("nse_t").value.trim(),a=$("nse_a").value.trim()||"{}";N.busy=1;N.res=null;render();
 try{N.res=await(await fetch(`/api/nse/call?server=${s}&tool=${encodeURIComponent(t)}&args=${encodeURIComponent(a)}`)).json()}catch(e){N.res={error:"Request failed"}}N.busy=0;render()};
const page=()=>{const P=N.probe,list=k=>Array.isArray(P?.[k])?`<div class="tw"><table><tr><th>Tool</th><th>Inputs</th></tr>${P[k].map(t=>`<tr><td><b>${esc(t.name)}</b><br><span class="k">${esc(t.about)}</span></td><td>${esc(t.args.join(", "))}</td></tr>`).join("")}</table></div>`:`<p class="wn">${esc(P?.[k]?.error||"No answer")}</p>`;
 return`<div class="card"><h3>NSE data check</h3><p class="d">NSE publishes free MCP servers for end-of-day prices (5 years, with corporate actions) and quotes delayed 1 to 3 minutes. They do not carry quarterly results. This page asks the portal server to list the tools and lets you try them.</p><button class="btn" onclick="nseProbe()">Check NSE connection</button>${N.busy?'<p class="d">Working…</p>':""}</div>
 ${P?(P.error?`<div class="card"><p class="wn">${esc(P.error)}</p></div>`:`<div class="card"><h3>End-of-day history server</h3>${list("bhavcopy")}</div><div class="card"><h3>Live quotes server</h3>${list("live")}</div>`):""}
 <div class="card"><h3>Try a tool</h3><div class="row"><label class="k">Server<select id="nse_s"><option value="live">Live quotes</option><option value="bhavcopy">End-of-day history</option></select></label><label class="k">Tool<input id="nse_t" placeholder="cm_get_stock_quote" style="width:180px"></label></div><label class="k">Inputs as JSON<input id="nse_a" value='{"symbol":"RELIANCE"}' style="width:100%"></label><button class="btn" onclick="nseCall()">Run</button>
 ${N.res?`<pre style="white-space:pre-wrap;max-height:320px;overflow:auto">${esc(JSON.stringify(N.res,null,1).slice(0,6000))}</pre>`:""}</div>`};
const r0=render;render=function(){if(tab==="NSE Data"){nav();$("app").innerHTML=page();return}r0()};
})();
render();
