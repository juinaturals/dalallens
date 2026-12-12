// v35: check the portfolio against the broker's own Holdings file, and copy the broker's units and average cost where they differ.
(()=>{
const BR={rows:null,name:""},num=v=>+String(v??"").replace(/[₹,\s]/g,"")||0,cash=v=>(v<0?"−":"")+"₹"+f(Math.abs(v));
const split=l=>(l.match(/("([^"]|"")*"|[^,\t]*)(?=[,\t]|$)/g)||[]).map(c=>c.replace(/^"|"$/g,"").replace(/""/g,'"').trim());
function read(rows){const hi=rows.findIndex(r=>r.some(c=>/^(instrument|symbol|trading ?symbol)$/i.test(c))&&r.some(c=>/qty|quantity/i.test(c)));if(hi<0)return null;
 const h=rows[hi].map(c=>c.toLowerCase().replace(/[ .]/g,"_")),c=(...n)=>h.findIndex(x=>n.some(y=>x.startsWith(y))),is=c("instrument","symbol","tradingsymbol"),iq=c("qty","quantity_available","quantity"),ia=c("avg_cost","average_price","avg"),il=c("ltp","previous_closing","prev"),ii=c("isin");
 return rows.slice(hi+1).map(r=>({s:String(r[is]||"").toUpperCase().replace(/-E$/,"").trim(),i:ii>=0?r[ii]:"",q:num(r[iq])+(h.includes("quantity_long_term")?num(r[h.indexOf("quantity_long_term")]):0),a:num(r[ia]),l:il>=0?num(r[il]):0})).filter(x=>x.s&&x.q>0&&x.a>0)}
window.dlBroker=async file=>{try{let rows;if(/\.xlsx?$/i.test(file.name)){await xl();const w=XLSX.read(await file.arrayBuffer());rows=w.SheetNames.flatMap(n=>XLSX.utils.sheet_to_json(w.Sheets[n],{header:1,defval:""}).map(r=>r.map(String)))}else rows=(await file.text()).split(/\r?\n/).map(split);
 const R=read(rows);if(!R?.length)throw 0;BR.rows=R;BR.name=file.name;{const m={};R.forEach(x=>x.l>0&&(m[canon(x)]={p:x.l,d:Date.now()}));ls("dl_ltp",m)}render()}catch(e){alert("Could not read this file. Use the Holdings download from Zerodha Console or Kite (CSV or Excel).")}};
const price=s=>dlPx(s)||(deep(s)&&!deep(s).err?deep(s).price:get(s)?.price)||0;
const canon=x=>(ls("dl_isin")||{})[x.i]||x.s;
window.dlBrokerApply=()=>{if(!BR.rows||!confirm("Replace your units and average cost with the broker's figures? Stocks the broker does not list will be removed."))return;
 const old=new Map(H.map(h=>[h.s,h])),next=BR.rows.map(b=>{const s=canon(b),o=old.get(s)||old.get(b.s);return{s,q:b.q,a:b.a,d:o?.d||""}});H.splice(0,H.length,...next);ls("dl_holds",H);BR.rows=null;render()};
const card=()=>{const up=`<label class="k">Holdings file from Zerodha (CSV or Excel)<input type="file" accept=".csv,.xlsx,.xls" onchange="dlBroker(this.files[0])"></label><details style="margin-top:8px"><summary class="k">Or paste the Holdings list from Console</summary><textarea id="bp" rows="6" style="width:100%" placeholder="Qty. 30 • Buy avg. 1,014.32 ..."></textarea><button class="btn" onclick="dlBrokerPaste()">Read pasted holdings</button></details>`;
 if(!BR.rows)return`<div class="card"><h3>Check against your broker</h3><p class="d">In Zerodha, open Holdings and download the file. The portal compares units, average cost and value for each stock and shows what is different.</p>${up}</div>`;
 const A=new Map(H.map(h=>[h.s,h])),seen=new Set();let ai=0,bi=0,av=0,bv=0,pd=0;
 const rows=BR.rows.map(b=>{const s=canon(b),m=A.get(s)||A.get(b.s);seen.add(m?.s);const p=price(m?.s||s),q=m?.q||0,a=m?.a||0;ai+=q*a;bi+=b.q*b.a;av+=q*p;bv+=b.q*(b.l||p);pd+=q*(p-(b.l||p));return{s,q,a,b,p,dq:q-b.q,da:a-b.a}});
 const extra=H.filter(h=>!seen.has(h.s));extra.forEach(h=>{ai+=h.q*h.a;av+=h.q*price(h.s)});
 const bad=rows.filter(r=>Math.abs(r.dq)>1e-6||Math.abs(r.da)>.5||!r.q);
 return`<div class="card"><h3>Check against ${esc(BR.name)}</h3><div class="g3"><div><span class="k">Invested</span><b>${cash(ai)}</b><span class="k">Broker ${cash(bi)}</span></div><div><span class="k">Current value</span><b>${cash(av)}</b><span class="k">Broker ${cash(bv)}</span></div><div><span class="k">Difference</span><b>${cash(ai-bi)}</b><span class="k">${cash(av-bv)}</span></div></div>
 <p class="d">Price timing: our prices differ from the broker's last price by about ${cash(pd)} in total. Units or average cost differences are listed below.</p>
 ${bad.length||extra.length?`<div class="tw"><table><tr><th>Stock</th><th>Units: portal / broker</th><th>Avg: portal / broker</th></tr>${bad.map(r=>`<tr><td>${esc(r.s)}</td><td class="${r.dq?"dn":""}">${f(r.q,2)} / ${f(r.b.q,2)}</td><td class="${Math.abs(r.da)>.5?"dn":""}">${f(r.a,2)} / ${f(r.b.a,2)}</td></tr>`).join("")}${extra.map(h=>`<tr><td>${esc(h.s)}</td><td class="dn">${f(h.q,2)} / not at broker</td><td>${f(h.a,2)}</td></tr>`).join("")}</table></div><button class="btn" onclick="dlBrokerApply()">Use the broker's units and average cost</button>`:'<p class="up"><b>Everything matches.</b></p>'}
 <p class="d">Common causes: shares bought before your first tradebook, bonus or split not detected, a renamed stock, or the broker's different average-cost method.</p><button class="chip" onclick="BR.rows=null;render()">Close</button></div>`};
const r0=render;render=function(){r0();if(tab==="Portfolio")$("app")?.insertAdjacentHTML("afterbegin",card())};
window.BR=BR;
})();
render();
