// v26: build the portfolio from a tradebook: one row per stock, FIFO average cost, booked profit.
(()=>{
const num=v=>+String(v).replace(/[₹,\s]/g,"");
function parse(text){const R=csvRows(text),norm=x=>x.toLowerCase().replace(/[ .-]+/g,"_"),hi=R.findIndex(r=>r.some(c=>/trade[_ ]type|side|^type$/i.test(c))&&r.some(c=>/symbol|tradingsymbol/i.test(c)));if(hi<0)return null;
 const h=R[hi].map(norm),c=(...names)=>h.findIndex(x=>names.includes(x)),is=c("symbol","trading_symbol","tradingsymbol"),idate=c("trade_date","date"),itype=c("trade_type","side","type"),iq=c("quantity","qty"),ip=c("price","trade_price");
 const day=v=>{const x=String(v||"").trim().slice(0,10),ymd=x.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/),dmy=x.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);if(ymd)return Date.UTC(+ymd[1],+ymd[2]-1,+ymd[3]);if(dmy)return Date.UTC(+dmy[3],+dmy[2]-1,+dmy[1]);return NaN};
 if([is,idate,itype,iq,ip].includes(-1))return null;
 return R.slice(hi+1).map(r=>({s:(r[is]||"").toUpperCase().replace(/-(EQ|BE|BL|SM|E)$/,""),d:day(r[idate]),side:r[itype]||"",buy:/^(b|buy)/i.test(r[itype]||""),q:num(r[iq]),p:num(r[ip]),
  i:c("isin")<0?"":(r[c("isin")]||"").trim(),id:c("trade_id")<0?null:[r[c("trade_id")],r[c("order_id")],r[idate],r[is]].join("|")})).filter(t=>t.s&&Number.isFinite(t.d)&&t.q>0&&t.p>0&&/^(b|buy|s|sell)/i.test(t.side))}
window.dlParseTradeSheet=parse;

// FIFO per stock. Same-day buy and sell is intraday. Tax report gives cost of shares bought before the tradebook starts.
window.dlBuild=(T,tax)=>{T=window.dlAdjust?dlAdjust(T):T;const first=Math.min(...T.map(t=>t.d)),out={hold:[],booked:{},first};
 const old=(tax?.X||[]).filter(x=>x.e&&Date.parse(x.e)<first&&!(Date.parse(x.x)<first));
 for(const s of new Set(T.map(t=>t.s))){const lots=old.filter(x=>canon(x)===s).sort((a,b)=>a.e.localeCompare(b.e)).map(x=>({q:x.q,p:x.b/x.q,d:Date.parse(x.e)}));
  const b=out.booked[s]={intra:0,st:0,lt:0,unknown:0},days={};T.filter(t=>t.s===s).forEach(t=>(days[t.d]||=[]).push({...t}));
  const bon=(window.dlBonus?dlBonus(s):[]).sort((a,c)=>a.d-c.d),pop=d=>{while(bon.length&&bon[0].d<=d){const a=bon.shift(),q=lots.reduce((n,l)=>n+l.q,0);if(q>0)lots.push({q:+(q*(a.r-1)).toFixed(6),p:0,d:a.d})}};
  for(const d of Object.keys(days).map(Number).sort((a,c)=>a-c)){pop(d);const B=days[d].filter(t=>t.buy),S=days[d].filter(t=>!t.buy);
   for(const x of S)for(const y of B){const n=Math.min(x.q,y.q);if(n>0){b.intra+=n*(x.p-y.p);x.q-=n;y.q-=n}}
   B.forEach(y=>y.q>0&&lots.push({q:y.q,p:y.p,d}));
   for(const x of S){while(x.q>1e-6&&lots.length){const l=lots[0],n=Math.min(x.q,l.q);b[d-l.d>31536e6?"lt":"st"]+=n*(x.p-l.p);l.q-=n;x.q-=n;if(l.q<1e-6)lots.shift()}b.unknown+=Math.max(0,x.q)}}
  pop(Infinity);const q=lots.reduce((n,l)=>n+l.q,0);if(q>1e-6)out.hold.push({s,q:+q.toFixed(4),a:+(lots.reduce((n,l)=>n+l.q*l.p,0)/q).toFixed(2),d:new Date(lots[0].d).toISOString().slice(0,10)})}
 out.hold.sort((a,b)=>b.q*b.a-a.q*a.a);return out};

const canon=x=>(ls("dl_isin")||{})[x.i]||x.s;
function unify(T){const last={},map={...(ls("dl_isin")||{})};T.forEach(t=>{if(t.i&&(!last[t.i]||t.d>=last[t.i].d))last[t.i]=t});Object.entries(last).forEach(([i,t])=>map[i]=t.s);ls("dl_isin",map);return T.map(t=>t.i&&map[t.i]&&map[t.i]!==t.s?{...t,s:map[t.i]}:t)}
function save(list){const seen=new Set(),T=[...list,...(ls("dl_trades")||[]).filter(t=>t.id)].filter(t=>!t.id||(!seen.has(t.id)&&seen.add(t.id))).sort((a,b)=>a.d-b.d);const U=unify(T);ls("dl_trades",U);return U}
async function read(file){if(!/\.xlsx?$/i.test(file.name))return file.text();await xl();const w=XLSX.read(await file.arrayBuffer(),{cellDates:true});return w.SheetNames.map(n=>XLSX.utils.sheet_to_csv(w.Sheets[n],{dateNF:"yyyy-mm-dd",rawNumbers:true})).join("\n")}
function load(T){const B=dlBuild(T,ls("dl_tax"));PV=B.hold.map(x=>({...x,raw:""}));go("Portfolio");const c=$("pvrep");if(c)c.checked=true;toast(`${T.length} trades combined into ${PV.length} holdings. Check them, then add with Replace ticked.`)}

// Any mix of tradebooks and Tax P&L reports, merged with what is already saved
function addTax(list){const key=t=>(t.period.match(/\d{4}-\d{2}-\d{2}/)||[t.period])[0],all={},old=ls("dl_tax");
 for(const t of [...(old?.parts||(old?[old]:[])),...list])all[key(t)]=t;
 const parts=Object.keys(all).sort().map(k=>all[k]),m={parts,X:parts.flatMap(t=>t.X),period:parts.map(t=>t.period).join("; ")};
 for(const k of ["div","st","lt","intra","other","mst","mlt","stt"])m[k]=parts.reduce((n,t)=>n+(t[k]||0),0);ls("dl_tax",m)}
window.dlImport=async files=>{const trades=[],tax=[],bad=[];
 for(const file of files){try{if(/\.xlsx?$/i.test(file.name)){await xl();const w=XLSX.read(await file.arrayBuffer());
    if(w.SheetNames.some(n=>n.startsWith("Tradewise"))){const sh={};w.SheetNames.forEach(n=>sh[n]=XLSX.utils.sheet_to_json(w.Sheets[n],{header:1,defval:""}));tax.push(dlParseTax(sh));continue}}
   const p=parse(await read(file));p?trades.push(...p):bad.push(file.name)}catch(e){bad.push(file.name)}}
 if(bad.length)alert("Could not read: "+bad.join(", "));
 if(tax.length)addTax(tax);
 const T=trades.length?save(trades):ls("dl_trades");
 if(T?.length&&(trades.length||tax.length))load(T);else render()};
const file0=onFile;onFile=async function(i){const files=[...i.files];if(!files.length||files[0].type.startsWith("image/"))return file0(i);
 if(files.length===1&&!/\.xlsx?$/i.test(files[0].name)&&!parse(await files[0].text()))return file0(i);
 if(files.length===1&&/\.xlsx?$/i.test(files[0].name)){await xl();const w=XLSX.read(await files[0].arrayBuffer());if(!w.SheetNames.some(n=>n.startsWith("Tradewise"))&&!parse(await read(files[0])))return file0(i)}
 i.value="";return dlImport(files)};
window.dlTrades=dlImport;window.dlTax=file=>dlImport([file]);
window.dlClear=()=>{if(!confirm("Remove all saved trades and tax reports from this browser? Your holdings list stays."))return;ls("dl_trades",[]);ls("dl_tax",null);render()};
const adder=()=>{const T=ls("dl_trades")||[],d=t=>new Date(t).toLocaleDateString("en-IN"),tx=ls("dl_tax");
 return`<div class="card"><label class="btn" style="display:inline-block;cursor:pointer">+ Add reports<input type="file" multiple accept=".csv,.tsv,.txt,.xlsx" style="display:none" onchange="const f=[...this.files];this.value='';dlImport(f)"></label><p class="d">Pick all tradebooks and Tax P&L files together, or add more later. New files are merged; repeats are skipped.</p>${T.length?`<p class="k">Saved: ${T.length} trades, ${d(T[0].d)} to ${d(T.at(-1).d)}.${tx?" Tax P&L: "+esc(tx.period)+".":""}</p><button class="chip" onclick="dlClear()">Clear saved reports</button>`:""}</div>`};
function card(){const T=ls("dl_trades");if(!T?.length)return"";const B=dlBuild(T,ls("dl_tax")),rows=Object.entries(B.booked).filter(([,b])=>b.intra||b.st||b.lt||b.unknown),sum=k=>rows.reduce((n,[,b])=>n+b[k],0),m=v=>`<span class="${v>=0?"up":"dn"}">${f(v)}</span>`,unk=rows.filter(([,b])=>b.unknown);
 return`<div class="card"><h3>Booked profit from your trades</h3><p>Short term ₹${m(sum("st"))}, long term ₹${m(sum("lt"))}, intraday ₹${m(sum("intra"))}. Before charges.</p>${unk.length?`<p class="wn">Cost unknown for some shares sold (import the Tax P&L in Investor desk, or older tradebooks): ${unk.map(([s,b])=>esc(s)+" "+f(b.unknown)).join(", ")}</p>`:""}
 <details><summary>Stock by stock</summary><div class="tw"><table><tr><th>Stock</th><th>Short</th><th>Long</th><th>Intraday</th></tr>${rows.map(([s,b])=>`<tr><td>${esc(s)}</td><td>${m(b.st)}</td><td>${m(b.lt)}</td><td>${m(b.intra)}</td></tr>`).join("")}</table></div></details>
 <p class="d">First bought, first sold. Bonus, splits and shares transferred in are not detected. File your return from your broker’s official tax report.</p><button class="btn" onclick="dlRebuild()">Rebuild holdings from trades</button></div>`}
window.dlRebuild=()=>load(ls("dl_trades"));
const render0=render;render=function(){render0();if(tab==="Portfolio"){$("pf")?.setAttribute("multiple","");$("pf")?.setAttribute("accept",".csv,.tsv,.txt,.xlsx,image/*");$("app").insertAdjacentHTML("afterbegin",adder());$("app").insertAdjacentHTML("beforeend",card())}};
})();
render();
