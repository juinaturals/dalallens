// v25: Zerodha Tax P&L import: realised results, habits and per-stock history. Name, PAN and client ID are never read into storage.
(()=>{
window.dlParseTax=sheets=>{const R=n=>(sheets[Object.keys(sheets).find(k=>k.startsWith(n))]||[]).map(r=>r.filter(c=>c!==""&&c!=null));
 let sec="",H=null;const X=[];
 for(const r of R("Tradewise")){if(r.length===1){sec=String(r[0]);H=null}else if(r[0]==="Symbol")H=r;else if(H&&r.length){const v=k=>r[H.indexOf(k)];X.push({s:String(v("Symbol")),i:String(v("ISIN")||""),e:String(v("Entry Date")).slice(0,10),x:String(v("Exit Date")).slice(0,10),q:+v("Quantity"),b:+v("Buy Value"),p:+v("Profit"),d:+v("Period of Holding"),sec})}}
 const val=(n,l)=>+(R(n).find(r=>r[0]===l)?.[1]||0);
 return{X,period:String(R("Tradewise").find(r=>/^Tradewise/.test(r[0]))?.[0]||"").replace("Tradewise Exits ",""),div:val("Dividends","Total Dividend Amount"),st:val("Equity and","Equity Short Term profit"),lt:val("Equity and","Equity Long Term profit"),intra:val("Equity and","Equity Intraday/Speculative profit"),other:val("Equity and","Non Equity Short Term profit"),mst:val("Mutual","Equity Short Term profit"),mlt:val("Mutual","Equity Long Term profit"),stt:val("Equity and","Securities Transaction Tax - Z")}};
window.dlTax=async file=>{try{await xl();const w=XLSX.read(await file.arrayBuffer()),sheets={};w.SheetNames.forEach(n=>sheets[n]=XLSX.utils.sheet_to_json(w.Sheets[n],{header:1,defval:""}));const t=dlParseTax(sheets);if(!t.X.length)throw 0;ls("dl_tax",t);render()}catch(e){alert("Could not read this file. Use the Zerodha Tax P&L .xlsx.")}};

const money=v=>`<b class="${v>=0?"up":"dn"}">${v<0?"−":""}₹${f(Math.abs(v))}</b>`;
function card(){const t=ls("dl_tax"),up='<label class="k">Import Zerodha Tax P&L (.xlsx)<input type="file" accept=".xlsx" onchange="dlTax(this.files[0])"></label>';
 if(!t)return`<div class="card"><h3>Realised results and habits</h3>${up}</div>`;
 const E=t.X.filter(x=>x.sec==="Equity - Short Term"||x.sec==="Equity - Long Term"),W=E.filter(x=>x.p>0),L=E.filter(x=>x.p<=0),avg=a=>a.length?a.reduce((n,x)=>n+x.p,0)/a.length:0,sum=a=>a.reduce((n,x)=>n+x.p,0);
 const by={};E.forEach(x=>by[x.s]=(by[x.s]||0)+x.p);const S=Object.entries(by).sort((a,b)=>a[1]-b[1]);
 const B=[["Up to 30 days",0,30],["31 to 90 days",30,90],["Over 90 days",90,1e9]].map(([n,a,b])=>{const g=E.filter(x=>(x.d>a||!a)&&x.d<=b);return[n,g.length,sum(g)]});
 const tips=[],aw=avg(W),al=-avg(L);
 if(al>aw)tips.push("Your average loss is bigger than your average win. Decide the exit price before you buy.");
 if(B[2][2]<0&&B[2][2]<B[0][2])tips.push("Most damage came from positions held over 90 days. Review any loser at 90 days against your written reason.");
 const net=t.st+t.lt+t.intra+t.other+t.mst+t.mlt;
 return`<div class="card"><h3>Realised results ${esc(t.period)}</h3><p>Booked profit or loss: ${money(net)} before charges. Dividends: ${money(t.div)}.</p>
 <div>Shares, short term ${money(t.st)}, long term ${money(t.lt)}, intraday ${money(t.intra)}</div><div>Mutual funds, short term ${money(t.mst)}, long term ${money(t.mlt)}</div><div class="k">Securities transaction tax paid ₹${f(t.stt)}</div>
 <p><b>${E.length?f(W.length/E.length*100):0}%</b> of ${E.length} share lots sold made money. Average win ₹${f(aw)}, average loss ₹${f(al)}.</p>
 ${B.map(([n,c,v])=>`<div>${n}: ${c} lots, ${money(v)}</div>`).join("")}
 <p><b>Cost you most</b><br>${S.filter(x=>x[1]<0).slice(0,5).map(([s,v])=>`${esc(s)} ${money(v)}`).join("<br>")}</p><p><b>Earned most</b><br>${S.filter(x=>x[1]>0).slice(-5).reverse().map(([s,v])=>`${esc(s)} ${money(v)}`).join("<br>")}</p>
 ${tips.map(x=>`<p class="wn">${x}</p>`).join("")}<p class="d">Sold positions only; shares you still hold are not here. Ask your tax adviser how to use any booked losses.</p>${up}</div>`}

const btn0=stockBtn;stockBtn=k=>{const g=(ls("dl_tax")?.X||[]).filter(x=>x.s===k),v=g.reduce((n,x)=>n+x.p,0);return(g.length?`<p class="k">Your booked result on ${esc(k)} this period: ${money(v)}${v<0?". Check the reason is stronger this time.":""}</p>`:"")+btn0(k)};
const tab0=myTab;myTab=function(){const h=tab0();return MA.v==="desk"&&h.startsWith('<div class="row">')?h.replace("</div>","</div>"+card()):h};
})();
render();
