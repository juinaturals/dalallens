// v41: import your own results history (CSV) for any stock, merged into its sheet. Back to listing if you have the data.
(()=>{
const MON={jan:1,feb:2,mar:3,apr:4,may:5,jun:6,jul:7,aug:8,sep:9,oct:10,nov:11,dec:12};
const endOf=(y,m)=>new Date(Date.UTC(y,m,0)).toISOString().slice(0,10);
function parsePeriod(v){v=String(v||"").trim();let m;
 if(m=v.match(/^(\d{4})[-\/](\d{1,2})(?:[-\/]\d{1,2})?$/))return endOf(+m[1],+m[2]);
 if(m=v.match(/^(\d{1,2})[-\/](\d{4})$/))return endOf(+m[2],+m[1]);
 if(m=v.match(/^([A-Za-z]{3})[a-z]*\.?[\s-]+(\d{4})$/)){const mo=MON[m[1].toLowerCase()];if(mo)return endOf(+m[2],mo)}
 return null}
const num=v=>{const n=parseFloat(String(v??"").replace(/[₹,\s]/g,""));return isFinite(n)?n:null};
const hist=()=>ls("dl_hist")||{};
window.mergedFin=s=>{if(s.fin===undefined)return undefined;const H=hist()[s.symbol];if(!H)return s.fin;
 const base=s.fin||{q:[],a:[]};
 const mrg=(A,B)=>{const m={};[...(A||[]),...(B||[])].forEach(x=>{if(!m[x.d])m[x.d]={...x};else for(const k in x)if(m[x.d][k]==null&&x[k]!=null)m[x.d][k]=x[k]});return Object.values(m).sort((a,b)=>a.d<b.d?-1:1)};
 return {q:mrg(base.q,H.q),a:mrg(base.a,H.a),imported:true}};
window.histBox=s=>{const H=hist()[s.symbol];const n=H?H.q.length:0,y=H?H.a.length:0;
 return `<div class="card"><h3>Results history</h3><p class="d">Upload your own results CSV to extend this stock's history back to listing. Columns: period (e.g. 2019-03-31 or Mar 2019), type (Q or Y), sales, operating_profit, net_profit, eps. Figures in ₹ crore. Imported rows fill gaps; the data source is used where both exist.</p><div class="row"><label>CSV file<input type="file" accept=".csv,.txt" onchange="histImport(this,'${esc(s.symbol)}')" style="max-width:100%"></label>${H?`<button class="btn g" style="color:var(--dn)" onclick="histClear('${esc(s.symbol)}')">Clear imported</button>`:""}</div><p class="d" id="hmsg">${H?`Imported ${n} quarters and ${y} years.`:"No history imported yet."}</p></div>`};
window.histImport=async(inp,sym)=>{const file=inp.files[0];inp.value="";if(!file)return;const msg=t=>{const e=document.getElementById("hmsg");if(e)e.textContent=t};
 const text=await file.text();const lines=text.split(/\r?\n/).filter(l=>l.trim());if(lines.length<2){msg("The file has no data rows.");return}
 const head=lines[0].split(",").map(h=>h.trim().toLowerCase());
 const ix=re=>head.findIndex(h=>re.test(h));
 const iP=ix(/period|date|quarter|year/),iT=ix(/^type|^kind|^freq/),iS=ix(/sales|revenue/),iO=ix(/operating|^op/),iN=ix(/net|profit|^ni/),iE=ix(/eps/);
 if(iP<0||iT<0||iS<0){msg("Header needs period, type and sales columns.");return}
 const q=[],a=[];let bad=0;
 for(const l of lines.slice(1)){const c=l.split(",");const d=parsePeriod(c[iP]);const t=String(c[iT]||"").trim().toUpperCase();
  if(!d){bad++;continue}
  const row={d,rev:num(c[iS]),op:iO>=0?num(c[iO]):null,ni:iN>=0?num(c[iN]):null,eps:iE>=0?num(c[iE]):null,eq:null,debt:null,ocf:null,fcf:null};
  if(row.rev==null){bad++;continue}
  (t.startsWith("Q")?q:t.startsWith("Y")||t.startsWith("A")?a:[]).push(row)}
 if(!q.length&&!a.length){msg("No valid rows found. Check the period format and type column.");return}
 const all=hist();all[sym]={q:[...(all[sym]?.q||[]),...q],a:[...(all[sym]?.a||[]),...a]};
 const seen=(arr)=>{const m={};arr.forEach(x=>{m[x.d]=x});return Object.values(m).sort((x,y)=>x.d<y.d?-1:1)};
 all[sym]={q:seen(all[sym].q),a:seen(all[sym].a)};ls("dl_hist",all);
 const s=get(sym);if(s){const sh=document.getElementById("modal");if(sh&&sh.dataset.cur===sym)sh.innerHTML=sheet(s)}
 setTimeout(()=>{const e=document.getElementById("hmsg");if(e)e.textContent=`Imported ${q.length} quarters and ${a.length} years${bad?`, skipped ${bad} unreadable rows`:""}.`},0)};
window.histClear=sym=>{const all=hist();delete all[sym];ls("dl_hist",all);const s=get(sym);const sh=document.getElementById("modal");if(s&&sh&&sh.dataset.cur===sym)sh.innerHTML=sheet(s)};
})();
