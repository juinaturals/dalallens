// v26: build the portfolio from a tradebook: one row per stock, FIFO average cost, booked profit.
(()=>{
const num=v=>+String(v).replace(/,/g,"");
function parse(text){const lines=text.split(/\r?\n/),hi=lines.findIndex(l=>/trade[_ ]type/i.test(l)&&/symbol/i.test(l));if(hi<0)return null;
 const sep=lines[hi].includes("\t")?"\t":",",R=lines.slice(hi).map(l=>l.split(sep).map(c=>c.replace(/"/g,"").trim())),h=R[0].map(c=>c.toLowerCase().replace(/ /g,"_")),c=n=>h.indexOf(n);
 return R.slice(1).map(r=>({s:(r[c("symbol")]||"").toUpperCase().replace(/-E$/,""),d:Date.parse((r[c("trade_date")]||"").slice(0,10)),buy:/^b/i.test(r[c("trade_type")]),q:num(r[c("quantity")]),p:num(r[c("price")]),
  id:c("trade_id")<0?null:[r[c("trade_id")],r[c("order_id")],r[c("trade_date")],r[c("symbol")]].join("|")})).filter(t=>t.s&&t.d&&t.q>0&&t.p>0)}

// FIFO per stock. Same-day buy and sell is intraday. Tax report gives cost of shares bought before the tradebook starts.
window.dlBuild=(T,tax)=>{const first=Math.min(...T.map(t=>t.d)),out={hold:[],booked:{},first};
 const old=(tax?.X||[]).filter(x=>x.e&&Date.parse(x.e)<first);
 for(const s of new Set(T.map(t=>t.s))){const lots=old.filter(x=>x.s===s).sort((a,b)=>a.e.localeCompare(b.e)).map(x=>({q:x.q,p:x.b/x.q,d:Date.parse(x.e)}));
  const b=out.booked[s]={intra:0,st:0,lt:0,unknown:0},days={};T.filter(t=>t.s===s).forEach(t=>(days[t.d]||=[]).push({...t}));
  for(const d of Object.keys(days).map(Number).sort((a,c)=>a-c)){const B=days[d].filter(t=>t.buy),S=days[d].filter(t=>!t.buy);
   for(const x of S)for(const y of B){const n=Math.min(x.q,y.q);if(n>0){b.intra+=n*(x.p-y.p);x.q-=n;y.q-=n}}
   B.forEach(y=>y.q>0&&lots.push({q:y.q,p:y.p,d}));
   for(const x of S){while(x.q>1e-6&&lots.length){const l=lots[0],n=Math.min(x.q,l.q);b[d-l.d>31536e6?"lt":"st"]+=n*(x.p-l.p);l.q-=n;x.q-=n;if(l.q<1e-6)lots.shift()}b.unknown+=Math.max(0,x.q)}}
  const q=lots.reduce((n,l)=>n+l.q,0);if(q>1e-6)out.hold.push({s,q:+q.toFixed(4),a:+(lots.reduce((n,l)=>n+l.q*l.p,0)/q).toFixed(2),d:new Date(lots[0].d).toISOString().slice(0,10)})}
 out.hold.sort((a,b)=>b.q*b.a-a.q*a.a);return out};

function save(list){const seen=new Set(),T=list.filter(t=>!t.id||(!seen.has(t.id)&&seen.add(t.id))).sort((a,b)=>a.d-b.d);ls("dl_trades",T);return T}
async function read(file){if(!/\.xlsx?$/i.test(file.name))return file.text();await xl();const w=XLSX.read(await file.arrayBuffer(),{cellDates:true});return w.SheetNames.map(n=>XLSX.utils.sheet_to_csv(w.Sheets[n],{dateNF:"yyyy-mm-dd",rawNumbers:true})).join("\n")}
function load(T){const B=dlBuild(T,ls("dl_tax"));PV=B.hold.map(x=>({...x,raw:""}));go("Portfolio");const c=$("pvrep");if(c)c.checked=true;toast(`${T.length} trades combined into ${PV.length} holdings. Check them, then add with Replace ticked.`)}

const file0=onFile;onFile=async function(i){const files=[...i.files];if(!files.length||files[0].type.startsWith("image/"))return file0(i);
 try{const parts=await Promise.all(files.map(async x=>parse(await read(x))));if(parts.every(p=>p)){i.value="";return load(save(parts.flat()))}}catch(e){}
 return file0(i)};
window.dlTrades=async files=>{const parts=await Promise.all(files.map(async x=>parse(await read(x))));if(parts.some(p=>!p))return alert("That is not a tradebook file (symbol and trade_type columns needed).");save(parts.flat());render()};

function card(){const T=ls("dl_trades");if(!T?.length)return"";const B=dlBuild(T,ls("dl_tax")),rows=Object.entries(B.booked).filter(([,b])=>b.intra||b.st||b.lt||b.unknown),sum=k=>rows.reduce((n,[,b])=>n+b[k],0),m=v=>`<span class="${v>=0?"up":"dn"}">${f(v)}</span>`,unk=rows.filter(([,b])=>b.unknown);
 return`<div class="card"><h3>Booked profit from your trades</h3><p>Short term ₹${m(sum("st"))}, long term ₹${m(sum("lt"))}, intraday ₹${m(sum("intra"))}. Before charges.</p>${unk.length?`<p class="wn">Cost unknown for some shares sold (import the Tax P&L in Investor desk, or older tradebooks): ${unk.map(([s,b])=>esc(s)+" "+f(b.unknown)).join(", ")}</p>`:""}
 <details><summary>Stock by stock</summary><div class="tw"><table><tr><th>Stock</th><th>Short</th><th>Long</th><th>Intraday</th></tr>${rows.map(([s,b])=>`<tr><td>${esc(s)}</td><td>${m(b.st)}</td><td>${m(b.lt)}</td><td>${m(b.intra)}</td></tr>`).join("")}</table></div></details>
 <p class="d">First bought, first sold. Bonus, splits and shares transferred in are not detected. File your return from your broker’s official tax report.</p><button class="btn" onclick="dlRebuild()">Rebuild holdings from trades</button></div>`}
window.dlRebuild=()=>load(ls("dl_trades"));
const render0=render;render=function(){render0();if(tab==="Portfolio"){$("pf")?.setAttribute("multiple","");$("pf")?.setAttribute("accept",".csv,.tsv,.txt,.xlsx,image/*");$("app").insertAdjacentHTML("beforeend",card())}};
})();
render();
