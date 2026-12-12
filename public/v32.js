// v32: results history (every period the data source has, plus a Screener.in Excel import for 10+ years), YoY, EPS, PE against sector PE.
(()=>{
const HF={},cr=1e7,fin=()=>ls("dl_fin")||{};
const load=k=>{if(!(k in HF)){HF[k]=null;fetch("/api/history/"+encodeURIComponent(k)).then(r=>r.ok?r.json():Promise.reject()).then(x=>HF[k]=x).catch(()=>HF[k]={err:1}).finally(()=>{clearTimeout(load.t);load.t=setTimeout(fillFin,300)})}return HF[k]};
const rowsOf=o=>Object.entries(o||{}).map(([d,v])=>{const rev=v.TotalRevenue??v.OperatingRevenue,op=v.OperatingIncome??v.EBIT;return{d,s:rev!=null?rev/cr:null,n:(v.NetIncome??v.NetIncomeCommonStockholders)!=null?(v.NetIncome??v.NetIncomeCommonStockholders)/cr:null,e:v.DilutedEPS??v.BasicEPS??null,o:rev>0&&op!=null?op/rev*100:null}}).filter(r=>r.s!=null||r.n!=null);
const conv=r=>({d:r.d,s:r.rev,n:r.ni,e:r.eps,o:r.rev>0&&r.op!=null?r.op/r.rev*100:null});
const yoy=(R,q)=>{R=[...R].sort((a,b)=>a.d.localeCompare(b.d));return R.map((r,i)=>{const p=q?R.find(x=>Math.abs(Date.parse(r.d)-Date.parse(x.d)-365*864e5)<25*864e5):R[i-1],g=(a,b)=>p&&p[b]>0&&r[b]!=null?(r[b]/p[b]-1)*100:null;return{...r,ys:g(0,"s"),yn:g(0,"n")}}).reverse()};
const merge=(a,b)=>{const m=new Map();[...a,...b].forEach(r=>{const k=r.d.slice(0,7),o=m.get(k)||{};const n={...o};for(const x in r)if(r[x]!=null||!(x in n))n[x]=r[x];m.set(k,n)});return[...m.values()]};
function data(k){const h=load(k),S=fin()[k]||{},ya=rowsOf(h?.annual),yq=rowsOf(h?.quarterly),st=(typeof need==="function"?need(k):null)||get(k),mf=window.mergedFin&&st?mergedFin(st):st?.fin,A0=(mf?.a||[]).map(conv),Q0=(mf?.q||[]).map(conv);
 return{A:merge(merge(ya,A0),S.A||[]),Q:merge(merge(yq,Q0),S.Q||[]),h,imp:!!S.A||!!mf?.imported,src:{y:yq.length+ya.length,f:Q0.length+A0.length,s:(S.A?.length||0)+(S.Q?.length||0)},fail:!!h?.err}}
window.dlSectorPE=s=>{const x=get(s),a=D.stocks.filter(y=>y.sector===x?.sector&&y.pe>0&&y.pe<200&&y.symbol!==s).map(y=>y.pe).sort((p,q)=>p-q);return a.length>=3?a[a.length>>1]:null};
const cell=(v,d=1,s="")=>v==null?"–":f(v,d)+s,g=v=>v==null?"–":`<span class="${v>=0?"up":"dn"}">${f(v,0)}%</span>`;
const table=(R,t)=>R.length?`<div class="tw"><table><tr><th>${t}</th><th>Sales ₹cr</th><th>YoY</th><th>Profit ₹cr</th><th>YoY</th><th>EPS ₹</th><th>OPM</th></tr>${R.map(r=>`<tr><td>${r.d.slice(0,10)}</td><td>${cell(r.s,0)}</td><td>${g(r.ys)}</td><td>${cell(r.n,0)}</td><td>${g(r.yn)}</td><td>${cell(r.e,2)}</td><td>${cell(r.o,0,"%")}</td></tr>`).join("")}</table></div>`:'<p class="d">No data.</p>';

function fv(k){const s=get(k),a=DP[k],d=data(k),A=yoy(d.A,0),Q=yoy(d.Q,1),p=a&&!a.err?a.price:s?.price,ttm=Q.length>=4&&Q.slice(0,4).every(r=>r.e!=null)?Q.slice(0,4).reduce((n,r)=>n+r.e,0):null,eps=ttm??A[0]?.e??null,pe=s?.pe??(eps>0&&p?p/eps:null),sp=dlSectorPE(k);
 return`<div class="g3"><div><span class="k">PE</span><b>${cell(pe)}</b></div><div><span class="k">Sector PE</span><b>${cell(sp)}</b></div><div><span class="k">EPS ${ttm!=null?"(last 4 qtrs)":""}</span><b>${cell(eps,2)}</b></div></div>${pe&&sp?`<p>${pe>sp*1.2?"Priced above its sector":pe<sp*.8?"Priced below its sector":"Priced near its sector"} (${f(pe/sp*100-100,0)}%). A lower PE is not always cheaper: check growth.</p>`:""}
 <p class="k">Sales growth ${cell(s?.salesGrowth,0,"%")}, profit growth ${cell(s?.profitGrowth,0,"%")}, return on equity ${cell(s?.roe,0,"%")}.</p>`}
function body(k){const d=data(k);if(!d.h)return'<p class="d">Loading results…</p>';const A=yoy(d.A,0),Q=yoy(d.Q,1);
 if(!A.length&&!Q.length)return`${fv(k)}<p class="wn">No results data came back for ${esc(k)}${d.fail?" (the data source did not respond)":" (new listings and some small companies have none on Yahoo)"}.</p><button class="chip" onclick="delete HF['${esc(k)}'];fillFin()">Try again</button> <p class="d">Import its results below to use them in every recommendation.</p><label class="k">Import Screener.in Excel<input type="file" accept=".xlsx" onchange="dlFin('${esc(k)}',this.files[0])"></label>`;
 return`${fv(k)}<h3>Quarterly (${Q.length})</h3>${table(Q,"Quarter end")}<h3>Yearly (${A.length})</h3>${table(A,"Year end")}
 <p class="d">Sources: ${d.src.y} periods from the statements feed, ${d.src.f} from the stock feed, ${d.src.s} imported. ${d.imp?"Includes your imported history.":"The free data source usually returns only about 5 years and 5 quarters."} For results since listing, import the company’s Excel export from Screener.in (Export to Excel on the company page).</p>
 <label class="k">Import Screener.in Excel for ${esc(k)}<input type="file" accept=".xlsx" onchange="dlFin('${esc(k)}',this.files[0])"></label>`}
function fillFin(){const e=$("spfin");if(e)e.innerHTML=body(SP.sym)}

// Screener.in "Data Sheet": annual and quarterly blocks, read by row labels
const eps=(cr_,n)=>n>1e6?cr_*1e7/n:cr_/n; // shares are an actual count, or in crore
window.dlFin=async(sym,file)=>{try{await xl();const w=XLSX.read(await file.arrayBuffer(),{cellDates:true}),sh=w.Sheets["Data Sheet"]||w.Sheets[w.SheetNames[0]],M=XLSX.utils.sheet_to_json(sh,{header:1,defval:""});
 const dt=v=>v instanceof Date?v.toISOString().slice(0,10):typeof v==="number"?new Date(Math.round((v-25569)*864e5)).toISOString().slice(0,10):isNaN(Date.parse(v))?null:new Date(Date.parse(v)).toISOString().slice(0,10);
 let sec="",out={A:[],Q:[]},cur=null,sh2=null;
 for(const r of M){const l=String(r[0]).trim().toLowerCase();if(/^(profit & loss|quarters|balance sheet|cash flow|price|derived)/.test(l)){sec=l;cur=null;continue}
  if(l==="report date"){const D=r.slice(1).map(dt);cur={D,rows:{}};if(sec.startsWith("profit"))cur.t="A";else if(sec.startsWith("quarters"))cur.t="Q";else if(sec.startsWith("balance"))cur.t="B";else cur=null;if(cur)(cur.t==="B"?out:out)[cur.t]=cur;continue}
  if(cur&&l)cur.rows[l]=r.slice(1)}
 const P=t=>{const c=out[t];if(!c?.rows)return[];const get1=n=>c.rows[n]||[],S=get1("sales"),N=get1("net profit"),OP=get1("operating profit");
  return c.D.map((d,i)=>d&&S[i]!==""&&S[i]!=null?{d,s:+S[i],n:N[i]===""?null:+N[i],e:null,o:OP[i]!==""&&OP[i]!=null&&+S[i]>0?+OP[i]/+S[i]*100:null}:null).filter(Boolean)};
 const B=out.B,shares=B?.rows["no. of equity shares"];const A=P("A");if(shares)A.forEach(r=>{const i=B.D.findIndex(d=>d&&d.slice(0,7)===r.d.slice(0,7)),n=i>=0?+shares[i]:null;if(n>0&&r.n!=null)r.e=eps(r.n,n)});
 const Q=P("Q"),last=shares?+shares.filter(x=>x!=="").at(-1):null;if(last>0)Q.forEach(r=>{if(r.n!=null)r.e=eps(r.n,last)});
 if(!A.length&&!Q.length)throw 0;const all=fin();all[sym]={A,Q};ls("dl_fin",all);fillFin()}catch(e){alert("Could not read this file. Use the Excel from Screener.in (Export to Excel) for this company.")}};

window.dlFinInfo=k=>{const d=data(k);return{q:d.Q.length,a:d.A.length,s:d.src,imp:d.imp}};
window.dlMomentum=k=>{const d=data(k),Q=yoy(d.Q,1).slice(0,4),A=yoy(d.A,0).slice(0,3);if(!Q.length)return null;const g=Q.map(r=>r.yn).filter(x=>x!=null),up=g.filter(x=>x>0).length;
 return{n:g.length,up,last:g[0]??null,bad:g.length>=2&&g[0]<0&&g[1]<0,good:g.length>=3&&up>=3&&g[0]>0,text:g.length?`Profit rose year-on-year ${g.length>1?`in ${up} of the last ${g.length} quarters`:(up?"in the latest quarter":"not in the latest quarter")}${g[0]!=null?` (latest ${f(g[0],0)}%)`:""}.`:"Not enough quarters to judge profit momentum."}};
const draw0=spDraw;spDraw=function(){draw0();{const k=SP.sym;let n=0;const t=setInterval(()=>{if(++n>8||!$("spfin")||SP.sym!==k)return clearInterval(t);fillFin()},900)}const e=$("spc");if(e)e.insertAdjacentHTML("afterend",`<div class="card"><h3>Results history and valuation</h3><div id="spfin">${body(SP.sym)}</div></div>`)};
})();
render();
