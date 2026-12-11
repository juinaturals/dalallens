// v17: long-term portfolio plan (reason, price, quantity) and next-day plan with global cues.
H.forEach(h=>h.s=h.s.replace(/-E$/,""));
const isFund=s=>/ETF|BEES|NIF|MID150|SML250|NEXT50|LIQUID|DEFENCE$/.test(s);
const MA={v:"plan",g:null,gift:""};
const half=v=>(Math.round(v*20)/20).toFixed(2);
function dayPivot(a){const s=a.tf.D.series;let i=s.c.length-1;const ist=t=>new Date(t*1000+198e5),n=ist(Date.now()/1000);
 if(ist(s.t[i]).toDateString()===n.toDateString()&&n.getUTCHours()*60+n.getUTCMinutes()<935)i--;
 const h=s.h[i],l=s.l[i],P=(h+l+s.c[i])/3;return{t:s.t[i],P,R1:2*P-l,S1:2*P-h,R2:P+h-l,S2:P-h+l}}

function ltPlan(){const lots={};for(const x of H){const o=lots[x.s]||={s:x.s,q:0,c:0};o.q+=x.q;o.c+=x.q*x.a}
 const all=Object.values(lots).map(h=>({h,s:get(h.s)||need(h.s),a:deep(h.s)}));
 if(all.some(x=>x.a===null||x.s===null))return null;
 const L=all.filter(x=>x.s&&!x.s.err&&x.a&&!x.a.err),total=L.reduce((t,x)=>t+(x.val=x.h.q*x.s.price),0),sec={},hard=Math.max(Math.max(CAP,10)*1.2,150/(all.length||1));
 L.forEach(x=>{x.w=x.val/total*100;sec[x.s.sector]=(sec[x.s.sector]||0)+x.w});
 for(const x of L){const{s,a,h}=x,p=a.price,d=a.ctx.dirs,sc=s.partial?null:s.scores.total,red=s.signals?.includes("red_flag"),etf=isFund(h.s),cap=etf?10:tier(s,a)[1]||4,pv=dayPivot(a),w10=a.tf.W.ma[0].v;
  Object.assign(x,{act:"HOLD",q:0,cap,pv,why:[`Monthly: ${a.ctx.labels.M}. Weekly: ${a.ctx.labels.W}. ${sc==null?"No results data.":`Company score ${sc}/100.`} Weight ${f(x.w,1)}%.`],how:`Review if it closes the week below ${rs(a.ctx.stopWide)}.`});
  const trim=(q,why)=>{x.act="TRIM";x.q=Math.min(h.q,q);x.why.push(why);x.at=Math.max(p,pv.R1);x.how=`Sell on a bounce, limit near ${rs(x.at)}. If it closes below ${rs(a.ctx.stopWide)} first, do not wait for the bounce.`};
  if(etf)x.why.push("Fund holding: company rules do not apply. Hold as part of your asset mix.");
  else if(red&&d.M<0&&d.W<0){trim(h.q,"Results warning with monthly and weekly downtrends: the long-term case looks broken.");x.act="EXIT"}
  else if(x.w>hard)trim(Math.ceil((x.w-hard)/100*total/p),`One stock is over ${f(hard)}% of the portfolio, which is too much risk in one place.`);
  else if(sc!=null&&sc<40&&d.M<0&&d.W<0)trim(Math.floor(h.q/3),"Weak company score and downtrends on both long charts. Cut a third.");
  else if(d.M<0)x.why.push("Monthly chart is weak. Keep it, but do not average down.");
  else if(x.w>cap)x.why.push(`Already above its ${cap}% size. No need to sell; just do not add.`);
  else if(d.W>=0&&sc>=55&&!red&&(s.sector==="Other"||sec[s.sector]<30)){const q=Math.floor((cap-x.w)/100*total/p);
   if(q>=3){x.act="ADD";x.q=q;x.at=Math.min(p,pv.S1);const n=Math.floor(q/3);x.why.push("Healthy company score, trends not against you, and room to grow.");x.how=`Buy ${q-2*n} near ${rs(x.at)}, ${n} near ${rs(Math.min(w10,pv.S2))}, ${n} after a daily close above ${rs(a.plan.bull.trigger)}.`;x.first=q-2*n}}}
 return{L:L.sort((a,b)=>b.w-a.w),total,sec,lots,miss:all.filter(x=>!L.includes(x)).map(x=>x.h.s)}}

let stockBtn=k=>`<button class="chip" data-s="${esc(k)}" onclick="openStock(this.dataset.s)">Chart and analysis</button>`;
const actCard=x=>`<div class="card"><b>${esc(x.h.s)}</b> <span class="tag ${/EXIT|TRIM/.test(x.act)?"b":"s"}">${x.act}${x.q?" "+x.q:""}</span> ${rs(x.a.price)}<p>${esc(x.why.join(" "))}</p><p><b>${x.how}</b></p>${stockBtn(x.h.s)}</div>`;

function planView(P){const{L,total,sec,lots}=P,sum=k=>L.filter(x=>k.test(x.act)).reduce((t,x)=>t+x.q*x.a.price,0);
 const ideas=D.stocks.filter(s=>!lots[s.symbol]&&!s.partial&&s.above200&&s.scores.total>=65&&!s.signals.includes("red_flag")&&(sec[s.sector]||0)<20&&good(s)).sort((a,b)=>b.scores.total-a.scores.total).filter((s,i,r)=>r.findIndex(y=>y.sector===s.sector)===i).slice(0,3);
 const group=(t,r)=>`<h3>${t} (${r.length})</h3>${r.map(actCard).join("")||'<p class="d">None right now.</p>'}`;
 return`<div class="card"><b>Value ₹${f(total)}</b><p>Sell or trim: ₹${f(sum(/TRIM|EXIT/))}. Add: ₹${f(sum(/ADD/))} (needs that much cash). Everything else: hold.</p></div>
 ${group("Sell or trim",L.filter(x=>/TRIM|EXIT/.test(x.act)))}${group("Add to what you own",L.filter(x=>x.act==="ADD"))}
 <h3>New names to study</h3>${ideas.map(s=>{const a=deep(s.symbol);if(!a||a.err)return`<p class="d">${esc(s.symbol)}: ${a?"no chart data":"loading…"}</p>`;const at=Math.min(a.price,dayPivot(a).S1),q=Math.floor(total*.04/at);return`<div class="card"><b>${esc(s.symbol)}</b> ${esc(s.sector)}, score ${s.scores.total}<p>Up to ${q} shares (about 4%), in three parts. First ${Math.ceil(q/3)} near ${rs(at)}.</p>${stockBtn(s.symbol)}</div>`}).join("")||'<p class="d">No stock passes the filter right now.</p>'}
 ${group("Hold",L.filter(x=>x.act==="HOLD"))}`}

function dayView(P){if(MA.g===null){MA.g=0;fetch("/api/global").then(r=>r.json()).then(x=>{MA.g=x.items||[];render()}).catch(()=>{MA.g=[];render()})}
 const g=MA.g||[],ni=g.find(x=>x.n==="Nifty 50"),vix=g.find(x=>x.n==="India VIX");
 const gap=MA.gift&&ni?(MA.gift/ni.p-1)*100:null;
 let score=0;g.forEach(x=>{if(/S&P|Nasdaq|Nikkei|Hang/.test(x.n))score+=x.c>.5?1:x.c<-.5?-1:0;if(x.n==="Brent crude")score+=x.c>2?-1:x.c<-2?1:0});
 if(vix?.p>18)score--;if(gap!=null)score+=gap>.5?2:gap<-.5?-2:0;
 const mood=!g.length?"Global data not loaded":score>=2?"Positive: do not chase a gap up; keep buy limits where they are":score<=-2?"Negative: buy only at the lower level, and wait 30 minutes after open":"Mixed: follow your levels, no hurry";
 const focus=P.L.filter(x=>x.act!=="HOLD"||x.a.price<x.a.ctx.stopWide*1.03);
 return`<div class="card"><h3>${mood}</h3><div class="sppv">${g.map(x=>`<div><span class="k">${x.n}</span><b>${f(x.p,x.p<200?2:0)}</b>${pc(x.c)}<span class="k">${x.d}</span></div>`).join("")}</div>
 <label>GIFT Nifty now (type it from NSE IX or your broker)<input type="number" value="${MA.gift}" onchange="MA.gift=+this.value||'';render()"></label>${gap!=null?`<p>About ${f(gap,2)}% from the last Nifty value. It is a futures price, so ignore small differences.</p>`:""}</div>
 <h3>Orders and alerts for the next session</h3>${focus.map(x=>{const v=x.pv,o=x.act==="ADD"?`Limit BUY ${x.first} at ${rs(+half(x.at))}. Cancel if it opens below ${rs(v.S2)}.`:/TRIM|EXIT/.test(x.act)?`Limit SELL ${x.q} at ${rs(+half(x.at))}.`:`No order. It is near your review level ${rs(x.a.ctx.stopWide)}: set an alert.`;return`<div class="card"><b>${esc(x.h.s)}</b><p><b>${o}</b></p><p class="k">S2 ${f(v.S2,1)}, S1 ${f(v.S1,1)}, pivot ${f(v.P,1)}, R1 ${f(v.R1,1)}, R2 ${f(v.R2,1)} (from ${new Date(v.t*1000).toLocaleDateString("en-IN")} candle)</p>${stockBtn(x.h.s)}</div>`}).join("")||'<div class="card">Nothing needs an order. Holding is the plan.</div>'}
 <div class="card"><h3>How to read pivots</h3><p>Open above the pivot and holding: buyers lead, R1 is the first hurdle. Open below it: sellers lead, S1 is the first support. A gap beyond R2 or S2 often swings back or runs hard, so wait 15 to 30 minutes.</p><p>Pre-open orders go in from 9:00 to about 9:08. Use limit orders, not market orders. Check company news and result dates first.</p></div>`}

myTab=function(){if(!H.length)return'<div class="card">Import your holdings in the Portfolio tab first.</div>';
 const P=ltPlan();if(!P)return'<div class="card">Analysing your holdings…</div>';
 const chip=(k,t)=>`<button class="chip ${MA.v===k?"on":""}" onclick="MA.v='${k}';render()">${t}</button>`;
 return`<div class="row">${chip("plan","Long-term plan")}${chip("day","Next-day plan")}</div>${P.miss.length?`<p class="wn">No data for: ${P.miss.map(esc).join(", ")}</p>`:""}${(MA.v==="day"?dayView:planView)(P)}`};
render();
