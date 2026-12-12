// v53: on each stock page, a cash-flow valuation and a report/earnings-call reader; in Research, a live track record.
(()=>{
const num=(v,d=0)=>v==null||!isFinite(v)?"n/a":f(v,d);
const REC={},A={};let TR=null,FSP={};
// ---- valuation ----
function value(b,g){
 const r=A.r/100,t=A.t/100;let cf=b.fcf,pv=0;
 for(let y=1;y<=10;y++){const gy=y<=5?g:g+(t-g)*(y-5)/5;cf*=1+gy;pv+=cf/Math.pow(1+r,y)}
 pv+=cf*(1+t)/(r-t)/Math.pow(1+r,10);
 return(pv+b.cash-b.debt)*1e7/b.sh;
}
function inputs(d){
 const c=d.annual?.cashflow?.freeCashFlow||{},bal=d.annual?.balance||{},last=m=>{const k=Object.keys(m||{}).sort().at(-1);return k?m[k]:0};
 const v=Object.keys(c).sort().reverse().slice(0,3).map(k=>c[k]),sh=d.info?.sharesOutstanding;
 if(/financ|bank/i.test(d.info?.sector||""))return{why:"Cash-flow valuation does not suit banks and finance companies. Use P/B and return on equity."};
 if(!v.length||!sh)return{why:"Cash flow or share count is not saved for this stock."};
 if(d.currency&&d.currency!=="INR")return{why:"Statements are not in rupees."};
 const fcf=v.reduce((a,x)=>a+x,0)/v.length;
 return fcf>0?{fcf,sh,cash:last(bal.cash),debt:last(bal.totalDebt)}:{why:"Average free cash flow is negative, so this method gives no value."};
}
function dcf(k){
 const d=REC[k],b=inputs(d);if(b.why)return`<p class="d">${b.why}</p>`;
 A.g??=12;A.r??=12;A.t??=5;
 const box=(key,t)=>`<label>${t}<input type="number" style="width:80px" value="${A[key]}" onchange="v53Set('${key}',this.value)"></label>`;
 if(!(A.r>A.t))return`<div class="row">${box("g","Growth %")}${box("r","Required return %")}${box("t","Long-run %")}</div><p class="d">Required return must be above long-run growth.</p>`;
 const price=window.DD?.rows?.[k]?.[DD.cols.indexOf("px")]??d.info?.currentPrice,v=value(b,A.g/100);
 let lo=-0.3,hi=0.6;for(let i=0;i<50;i++){const m=(lo+hi)/2;value(b,m)>price?hi=m:lo=m}
 const implied=price&&value(b,-0.3)<price&&value(b,0.6)>price?lo*100:null;
 return`<div class="row">${box("g","Growth % (years 1–5)")}${box("r","Required return %")}${box("t","Long-run %")}</div>
 <p><b>Estimated value ₹${num(v)}</b> a share · price ₹${num(price)} · ${price?num((v/price-1)*100)+"% difference":""}</p>
 <p class="d">The price implies about <b>${implied==null?"n/a":num(implied,1)+"%"}</b> yearly cash-flow growth for five years.</p>
 <table><tr><th>Growth</th><th>Value a share</th></tr>${[A.g-5,+A.g,+A.g+5].map(g=>`<tr><td>${num(g)}%</td><td>₹${num(value(b,g/100))}</td></tr>`).join("")}</table>
 <p class="k">Based on average free cash flow of ₹${num(b.fcf)} cr (up to 3 years). Small changes in inputs move the value a lot.</p>`;
}
window.v53Set=(k,v)=>{A[k]=+v;const e=$("dcfbox");if(e&&SP)e.innerHTML=dcf(SP.sym)};
function quality(d){
 const I=d.annual?.income?.netIncome||{},O=d.annual?.cashflow?.operatingCashFlow||{},ys=Object.keys(I).filter(y=>O[y]!=null);
 const p=ys.reduce((a,y)=>a+I[y],0),c=ys.reduce((a,y)=>a+O[y],0),h=d.info?.heldPercentInsiders,conv=p>0?c/p:null;
 return`<p class="d">Cash earned per ₹1 of profit: <b>${num(conv,2)}</b> ${conv!=null&&conv<0.7?"⚠ check receivables and inventory":""}<br>Insider holding: <b>${h==null?"n/a":num(h*100,1)+"%"}</b><br>Years with a dividend: <b>${Object.keys(d.corporate?.dividendsByYear||{}).length}</b></p>`;
}
// ---- report and earnings-call reader (keyword rules, runs in the browser) ----
const RULES=[["Red flags",/qualified opinion|adverse opinion|resign|pledg|fraud|default|investigation|show cause|restat|material weakness/i],["Cautions",/headwind|pressure|slowdown|delay|decline|challeng|uncertain|contingent liabilit|related part|one[- ]time|write[- ]?off|impair/i],["Positives",/record|order book|guidance|expan|capacity|market share|margin improv|debt[- ]free|strong demand|robust/i]];
function read(text){
 const S=text.replace(/\s+/g," ").split(/(?<=[.!?])\s+(?=[A-Z])/).filter(s=>s.length>30&&s.length<600);
 if(!S.length)return`<p class="d">No readable sentences found. A scanned PDF has no text to read.</p>`;
 return RULES.map(([t,re])=>{const m=S.filter(s=>re.test(s));return`<h5>${t}: ${m.length}</h5>${m.slice(0,6).map(s=>`<p class="d">• ${esc(s)}</p>`).join("")}`}).join("")+`<p class="k">Word matching only. It finds passages to read and can misjudge their meaning (for example "no default").</p>`;
}
window.v53Text=()=>{$("rdout").innerHTML=read($("rdtext").value)};
window.v53File=async inp=>{const file=inp.files[0],out=$("rdout");if(!file)return;out.textContent="Reading…";
 try{let t;
  if(/\.pdf$/i.test(file.name)){const base="https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/";if(!window.pdfjsLib)await lib(base+"pdf.min.js");pdfjsLib.GlobalWorkerOptions.workerSrc=base+"pdf.worker.min.js";
   const doc=await pdfjsLib.getDocument({data:await file.arrayBuffer()}).promise,parts=[];
   for(let i=1;i<=Math.min(doc.numPages,300);i++)parts.push((await(await doc.getPage(i)).getTextContent()).items.map(x=>x.str).join(" "));t=parts.join(" ")}
  else t=await file.text();
  out.innerHTML=read(t)}catch(e){out.textContent="Could not read this file. Paste the text instead."}};
const dr0=spDraw;
spDraw=function(){
 dr0();const k=SP.sym,e=$("spc");if(!e||$("dcfcard"))return;
 e.insertAdjacentHTML("afterend",`<div class="card" id="dcfcard"><h3>Valuation (discounted cash flow) and quality</h3><div id="qbox"></div><div id="dcfbox"><p class="d">Loading…</p></div></div><div class="card" id="rdcard"><h3>Read an earnings call or annual report</h3><p class="d">Upload a PDF or text file from the company or the exchange, or paste the text. It stays in your browser.</p><input type="file" accept=".pdf,.txt" onchange="v53File(this)"><textarea id="rdtext" rows="4" style="width:100%"></textarea><button class="chip" onclick="v53Text()">Analyse text</button><div id="rdout"></div></div>`);
 (FSP[k]||(FSP[k]=DLDetails.unpack("/dq/"+DLDetails.fn(k)+".bin"))).then(d=>{if(!SP||SP.sym!==k||!$("dcfbox"))return;if(!d||!d.annual){$("dcfbox").innerHTML='<p class="d">Company statements are not saved yet.</p>';return}REC[k]=d;delete A.g;const rg=window.dlFS&&dlFS(k)?.rg;A.g=Math.round(Math.min(18,Math.max(0,rg??10)));$("qbox").innerHTML=quality(d);$("dcfbox").innerHTML=dcf(k)}).catch(()=>{delete FSP[k]});
};
// ---- track record ----
const med=a=>{const s=[...a].sort((x,y)=>x-y),n=s.length;return n?(s[(n-1)>>1]+s[n>>1])/2:null};
function record(){
 if(TR===null){TR=false;Promise.all([fetch("/track.json").then(r=>r.ok?r.json():[]),DLDetails.unpack("/dd.bin")]).then(([t,d])=>{TR={t,d};if(tab==="Research")render()}).catch(()=>{TR=null})}
 if(!TR||!TR.t.length)return`<div class="card"><h3>Score track record</h3><p class="d">No records yet. The nightly update saves one set of verdicts a month; results start to mean something after 6 to 12 months.</p></div>`;
 const i=TR.d.cols.indexOf("px");
 return`<div class="card tw"><h3>Score track record</h3><table><tr><th>Recorded</th><th>Buy and Accumulate</th><th>All stocks</th><th>Weak and Avoid</th></tr>${TR.t.map(s=>{const g={buy:[],all:[],bad:[]};for(const[k,[v,p]]of Object.entries(s.s)){const now=TR.d.rows[k]?.[i];if(!now)continue;const r=(now/p-1)*100;g.all.push(r);if(v==="BUY"||v==="ACC")g.buy.push(r);if(v==="WEAK"||v==="AVOID")g.bad.push(r)}return`<tr><td>${esc(s.date)}</td>${[g.buy,g.all,g.bad].map(a=>`<td>${a.length?num(med(a),1)+"%":"n/a"}</td>`).join("")}</tr>`}).join("")}</table><p class="k">Median price return since each record. Splits and bonus issues can distort single stocks; dividends are left out.</p></div>`;
}
const R0=TABV.Research;if(R0)TABV.Research=()=>record()+R0();
})();
