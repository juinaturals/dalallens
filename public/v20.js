// v20: stock-wise circles for today and after each of the three order steps.
const ST={step:0,fresh:true};
const buyLevels=(a,first)=>[first,Math.min(a.tf.W.ma[0].v,dayPivot(a).S2),a.plan.bull.trigger];

function stages(P){const O=[]; // {s, step, q (negative = sell), at}
 for(const x of P.L){if(/TRIM|EXIT/.test(x.act))O.push({s:x.h.s,step:1,q:-x.q,at:x.at});
  if(x.act==="ADD"){const n=Math.floor(x.q/3),q=[x.q-2*n,n,n];buyLevels(x.a,x.at).forEach((at,i)=>O.push({s:x.h.s,step:i+1,q:q[i],at}))}}
 if(ST.fresh)D.stocks.filter(s=>!P.lots[s.symbol]&&!s.partial&&s.above200&&s.scores.total>=65&&!s.signals.includes("red_flag")&&(P.sec[s.sector]||0)<20&&good(s)).sort((a,b)=>b.scores.total-a.scores.total).filter((s,i,r)=>r.findIndex(y=>y.sector===s.sector)===i).slice(0,3).forEach(s=>{
  const a=deep(s.symbol);if(!a||a.err)return;const at=buyLevels(a,Math.min(a.price,dayPivot(a).S1)),n=Math.floor(P.total*.04/at[0]),q1=Math.ceil(n/3),q2=Math.ceil((n-q1)/2);
  [q1,q2,n-q1-q2].forEach((q,i)=>q&&O.push({s:s.symbol,step:i+1,q,at:at[i],isNew:1}))});
 const price={};P.L.forEach(x=>price[x.h.s]=x.a.price);O.forEach(o=>price[o.s]??=DP[o.s].price);
 const W=[0,1,2,3].map(k=>{const q={};P.L.forEach(x=>q[x.h.s]=x.h.q);O.filter(o=>o.step<=k).forEach(o=>q[o.s]=(q[o.s]||0)+o.q);
  const total=Object.entries(q).reduce((t,[s,n])=>t+n*price[s],0)||1;return Object.fromEntries(Object.entries(q).map(([s,n])=>[s,n*price[s]/total*100]))});
 return{O,W}}

function stageCard(P){const{O,W}=stages(P),names=Object.keys(W[3]).sort((a,b)=>Math.max(...W.map(w=>w[b]||0))-Math.max(...W.map(w=>w[a]||0))),k=ST.step;
 const color=i=>`hsl(${(i*137.5)%360} 60% 52%)`,label=["Now","After step 1","After step 2","After step 3"];let off=25;
 const ring=names.map((s,i)=>{const p=W[k][s]||0,c=`<circle cx="21" cy="21" r="15.915" fill="none" stroke="${color(i)}" stroke-width="7" stroke-dasharray="${p} ${100-p}" stroke-dashoffset="${off}"/>`;off-=p;return c}).join("");
 const now=O.filter(o=>o.step===k),cash=now.reduce((t,o)=>t+o.q*o.at,0);
 return`<div class="card"><h3>Stock-wise share: ${label[k].toLowerCase()}</h3><div class="row">${label.map((t,i)=>`<button class="chip ${k===i?"on":""}" onclick="ST.step=${i};render()">${t}</button>`).join("")}</div>
 <label class="k"><input type="checkbox" style="width:auto" ${ST.fresh?"checked":""} onchange="ST.fresh=this.checked;render()"> Include new stocks</label>
 <svg viewBox="0 0 42 42" style="display:block;width:220px;margin:8px auto">${ring}</svg>
 ${k?`<p><b>Orders in step ${k}</b></p>${now.map(o=>`<div>${o.q<0?"Sell":"Buy"} ${Math.abs(o.q)} ${esc(o.s)}${o.isNew?" (new)":""} at about ${rs(o.at)}</div>`).join("")||'<p class="d">No orders in this step.</p>'}<p>${cash>=0?"Cash needed":"Cash freed"}: <b>₹${f(Math.abs(cash))}</b></p>`:""}
 <div class="tw"><table><tr><th>Stock</th><th>Now</th><th>1</th><th>2</th><th>3</th></tr>${names.map((s,i)=>`<tr><td><span style="color:${color(i)}">●</span> ${esc(s)}</td>${W.map(w=>`<td>${f(w[s]||0,1)}%</td>`).join("")}</tr>`).join("")}</table></div>
 <p class="d">Each step assumes the earlier ones filled. Shares use today’s prices; cash uses the order prices, before charges and tax. A buy level may never be reached.</p></div>`}

const planView0=planView;planView=P=>stageCard(P)+planView0(P);
render();
