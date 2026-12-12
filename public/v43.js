// v43: results coverage for every holding, and bulk import of Screener.in Excel exports (files are matched to stocks by company name).
(()=>{
let NAMES=null;const BULK={out:null,busy:0};
const norm=s=>String(s).toLowerCase().replace(/\b(limited|ltd|the|and|india|corporation|corp|company|co|pvt|private)\b/g," ").replace(/[^a-z0-9]+/g," ").trim();
async function names(){if(!NAMES){const a=await(await fetch("all.json")).json();NAMES=a.map(r=>({s:r[0],n:norm(r[1])}))}return NAMES}
function match(name,file){const n=norm(name),base=String(file).replace(/\.xlsx?$/i,""),f=norm(base);
 const m=NAMES.find(x=>x.n&&x.n===n)||NAMES.find(x=>x.n&&x.n===f)||NAMES.find(x=>x.s.toLowerCase()===base.toLowerCase());if(m)return m.s;
 const tk=new Set(n.split(" ")),best=NAMES.map(x=>{const t=x.n.split(" ");return[t.filter(w=>tk.has(w)).length/Math.max(t.length,tk.size),x.s]}).sort((a,b)=>b[0]-a[0])[0];return best&&best[0]>=.75?best[1]:null}
window.dlFinBulk=async files=>{BULK.busy=1;BULK.out=null;render();const out=[];
 try{await xl();await names()}catch(e){BULK.busy=0;return alert("Could not load the company list.")}
 const origAlert=window.alert;window.alert=()=>{};
 for(const file of files){try{const w=XLSX.read(await file.arrayBuffer()),sh=w.Sheets["Data Sheet"]||w.Sheets[w.SheetNames[0]],M=XLSX.utils.sheet_to_json(sh,{header:1,defval:""}),row=M.find(r=>/company name/i.test(String(r[0]))),s=match(row?row[1]:"",file.name);
   if(!s){out.push([file.name,null,"No matching company. Rename the file to the NSE symbol, for example TCS.xlsx."]);continue}
   const had=JSON.stringify((ls("dl_fin")||{})[s]);await dlFin(s,file);const now=(ls("dl_fin")||{})[s];out.push([file.name,s,!now?"Could not read results from this file":JSON.stringify(now)===had?"Already imported, no change":`${now.A.length} years, ${now.Q.length} quarters`])}catch(e){out.push([file.name,null,"Not an Excel file from Screener.in"])}}
 window.alert=origAlert;BULK.out=out;BULK.busy=0;render()};
const card=()=>{if(!H.length)return"";const rows=H.map(h=>{const i=dlFinInfo(h.s);return{...i,sym:h.s}});const miss=rows.filter(r=>!r.q&&!r.a),thin=rows.filter(r=>(r.q||r.a)&&r.q<8&&!r.imp);
 return`<div class="card"><h3>Results coverage</h3><p>${rows.length-miss.length} of ${rows.length} holdings have results. ${thin.length?`${thin.length} have only the short free history.`:""}</p>
 <div class="tw"><table><tr><th>Stock</th><th>Qtrs</th><th>Years</th><th>Source</th><th></th></tr>${rows.map(r=>`<tr><td>${esc(r.sym)}</td><td class="${r.q?"":"dn"}">${r.q}</td><td class="${r.a?"":"dn"}">${r.a}</td><td>${r.imp?"imported":r.q||r.a?"free feed":"none"}</td><td>${r.imp?"":`<a href="https://www.screener.in/company/${encodeURIComponent(r.sym)}/consolidated/" target="_blank" rel="noopener">Screener ↗</a>`}</td></tr>`).join("")}</table></div>
 <p class="d">For the full history, open each company on Screener.in while signed in, choose Export to Excel, then drop all the files here together. Files are matched to stocks by company name. Nothing is fetched from Screener automatically: its terms do not allow it.</p>
 <label class="btn" style="display:inline-block;cursor:pointer">Import Screener Excel files<input type="file" multiple accept=".xlsx" style="display:none" onchange="const f=[...this.files];this.value='';dlFinBulk(f)"></label>${BULK.busy?'<p class="d">Reading files…</p>':""}
 ${BULK.out?`<div class="tw"><table>${BULK.out.map(([f,s,m])=>`<tr><td>${esc(f)}</td><td>${s?`<b class="up">${esc(s)}</b>`:"–"}</td><td class="${s&&!/Could not|No match/.test(m)?"":"dn"}">${esc(m)}</td></tr>`).join("")}</table></div>`:""}</div>`};
const r0=render;render=function(){r0();if(tab==="Portfolio"&&typeof dlFinInfo==="function")$("app")?.insertAdjacentHTML("beforeend",card())};
})();
render();
