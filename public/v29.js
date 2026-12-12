// v29: your own portfolio rules, monthly money allocator, and tax on suggested sales.
(()=>{
const card0=actCard;actCard=x=>{const h=card0(x);return/TRIM|EXIT/.test(x.act)&&x.q?h.replace(/<\/div>$/,`<p class="wn">${dlSellTaxPreview(x.h.s,x.q,x.at||x.a.price)}</p></div>`):h};
const cfg=()=>({amount:10000,stock:10,sector:30,count:20,target:{},...(ls("dl_rules")||{})});
window.dlRule=(k,v,s)=>{const c=cfg();if(s){v===""?delete c.target[s]:c.target[s]=Math.max(0,+v||0)}else c[k]=Math.max(0,+v||0);ls("dl_rules",c);render()};

function build(P){const c=cfg(),L=P.L,total=P.total+c.amount,sec={};L.forEach(x=>{if(!isFund(x.h.s))sec[x.s.sector]=(sec[x.s.sector]||0)+x.val});
 const set=L.filter(x=>c.target[x.h.s]!=null),used=set.reduce((n,x)=>n+c.target[x.h.s],0),auto=Math.min(c.stock,Math.max(0,100-used)/Math.max(1,L.length-set.length));
 const R=L.map(x=>{const t=c.target[x.h.s]??auto,fund=isFund(x.h.s),why=fund?"":x.s.signals?.includes("red_flag")?"results warning":x.a.ctx.dirs.M<0?"monthly chart is weak":"";return{x,t,fund,why,gap:t/100*total-x.val}}).sort((a,b)=>b.gap-a.gap);
 let left=c.amount;const buys=[];
 for(const r of R){if(r.gap<=0||r.why)continue;const p=r.x.a.price;let room=Math.min(r.gap,left);
  if(!r.fund){room=Math.min(room,c.stock/100*total-r.x.val,c.sector/100*total-(sec[r.x.s.sector]||0))}
  const q=Math.floor(room/p);if(q<1)continue;left-=q*p;if(!r.fund)sec[r.x.s.sector]+=q*p;buys.push({...r,q,cost:q*p})}
 const inp=(k,t)=>`<label class="k">${t}<input type="number" min="0" value="${c[k]}" onchange="dlRule('${k}',this.value)" style="width:110px"></label>`;
 const over=L.filter(x=>!isFund(x.h.s)&&x.w>c.stock).map(x=>`${esc(x.h.s)} ${f(x.w,1)}%`),osec=Object.entries(P.sec).filter(([n,w])=>n!=="Other"&&w>c.sector).map(([n,w])=>`${esc(n)} ${f(w)}%`);
 return`<div class="card"><h3>My rules</h3><div class="row">${inp("amount","Money to invest now ₹")}${inp("stock","Most in one stock %")}${inp("sector","Most in one sector %")}${inp("count","Most holdings")}</div>
 <p>${L.length} holdings of ${c.count} allowed.${L.length>=c.count?" Add to what you own before buying a new name.":""}</p>${over.length?`<p class="wn">Over your stock limit: ${over.join(", ")}</p>`:""}${osec.length?`<p class="wn">Over your sector limit: ${osec.join(", ")}</p>`:""}${used>100?`<p class="wn">Your targets add to ${f(used)}%. Keep them within 100%.</p>`:""}</div>
 <div class="card"><h3>Where to put ₹${f(c.amount)}</h3>${buys.map(b=>`<div><b>Buy ${b.q} ${esc(b.x.h.s)}</b> at about ${rs(b.x.a.price)} = ₹${f(b.cost)} (${f(b.x.w,1)}% → ${f((b.x.val+b.cost)/total*100,1)}%)</div>`).join("")||"<p>Nothing fits your rules now. Keep the cash.</p>"}<p>Left as cash: <b>₹${f(left)}</b></p><p class="d">Fills the biggest gaps to target first. Weak or warned stocks are skipped.</p></div>
 <div class="card"><h3>My target for each holding</h3><p class="d">Leave blank for an automatic equal share (${f(auto,1)}%).</p><div class="tw"><table><tr><th>Holding</th><th>Units</th><th>Now</th><th>Target %</th></tr>${[...L].map(x=>{const r=R.find(r=>r.x===x);return`<tr><td>${esc(x.h.s)}${r.why?`<br><span class="k">${r.why}</span>`:""}</td><td>${f(x.h.q)}</td><td>${f(x.w,1)}%</td><td><input type="number" min="0" data-s="${esc(x.h.s)}" value="${c.target[x.h.s]??""}" onchange="dlRule('',this.value,this.dataset.s)" style="width:70px"></td></tr>`}).join("")}</table></div></div>`}

const tab0=myTab;myTab=function(){const on=MA.v==="build";if(on)MA.v="plan";let h=tab0();if(on)MA.v="build";
 if(!h.startsWith('<div class="row">'))return h;const end=h.indexOf("</div>"),b=`<button class="chip ${on?"on":""}" onclick="MA.v='build';render()">My rules and monthly buy</button>`;
 return on?h.slice(0,end).replaceAll("chip on","chip")+b+"</div>"+build(ltPlan()):h.slice(0,end)+b+h.slice(end)};
})();
render();
