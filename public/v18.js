// v18: world markets on the dashboard, daily/weekly/monthly review, recovery ideas.
const GM={at:0};
function loadGlobal(){if(Date.now()-GM.at<3e5)return;GM.at=Date.now();fetch("/api/global").then(r=>r.json()).then(x=>{MA.g=x.items||[];render()}).catch(()=>{GM.at=0})}
const isLive=x=>x.at&&Date.now()/1000-x.at<1800;
const weakWorld=()=>(MA.g||[]).filter(x=>/S&P|Nasdaq|Nikkei|Hang|FTSE|DAX/.test(x.n)&&x.c<-.5).length>=3;

function worldCard(){loadGlobal();const g=MA.g||[];if(!g.length)return'<div class="card"><h3>World markets</h3><p class="d">Loading…</p></div>';
 const row=x=>`<div class="wm"><b>${x.n}</b><span>${f(x.p,x.p<200?2:0)}</span>${pc(x.c)}<span class="k">${x.d}</span></div>`;
 const open=g.filter(isLive),shut=g.filter(x=>!isLive(x));
 return`<div class="card"><h3>World markets</h3><p class="k">Trading now (${open.length})</p>${open.map(row).join("")||'<p class="d">Nothing is trading.</p>'}<p class="k">Closed (${shut.length})</p>${shut.map(row).join("")}</div>`}
const pulse0=pulse;pulse=()=>worldCard()+pulse0();

const ret=(a,n)=>{const c=a?.tf?.D.series?.c;return c&&c.length>n?(c.at(-1)/c.at(-1-n)-1)*100:null};
const nifty=()=>{const a=deep("NIFTYBEES");return a&&!a.err?a:null};
const slow=()=>nifty()?.ctx.dirs.W<0||weakWorld();

function verdict(x){const{a,s,h}=x,p=a.price,gain=(x.val/h.c-1)*100,rsi=a.tf.D.rsi,m=ret(a,21),nm=ret(nifty(),21),lag=m!=null&&nm!=null&&m<nm-3,bull=a.rev.bull.grade,t=a.plan.bull,good=!s.partial&&s.scores.total>=55&&!s.signals.includes("red_flag");
 if(/TRIM|EXIT/.test(x.act))return[x.act+" "+x.q,x.how,lag];
 if(isFund(h.s))return["Hold","Fund holding: judge it by your asset mix, not by company rules.",lag];
 const R=a.tf.W.lev.res[0]?.p;
 if(gain>=20&&(rsi>=70||(R&&p>=R*.97))){const q=Math.floor(h.q/4);if(q)return["Book part: "+q,`Up ${f(gain)}% and stretched or near resistance. Selling a quarter near ${rs(p)} locks some profit. Check tax first.`,lag]}
 if((lag||gain<0)&&bull&&good&&x.w<x.cap){const q=Math.floor(Math.min((x.cap-x.w)/100*x.total,x.total*.03)/t.trigger/(slow()?2:1));
  if(q)return["Possible bottom",`Buy ${q} only after a daily close above ${rs(t.trigger)}. Cancel the idea below ${rs(t.stop)}.`,lag]}
 if(lag||gain<-10)return["Wait",good?`No confirmed turn yet. Do not average down; look again above ${rs(t.trigger)}.`:`Weak or unknown company score. Do not add. Review below ${rs(a.ctx.stopWide)}.`,lag];
 if(x.act==="ADD")return["Add "+x.q,x.how,lag];
 return["Hold",`Review below ${rs(a.ctx.stopWide)}.`,lag]}

function reviewView(P){const n=nifty(),cell=(t,v)=>`<div><span class="k">${t}</span><b class="${v>=0?"up":"dn"}">${v==null?"–":f(v,1)+"%"}</b></div>`;
 const port=k=>{const r=P.L.map(x=>[ret(x.a,k),x.val]).filter(y=>y[0]!=null),w=r.reduce((t,y)=>t+y[1],0);return w?r.reduce((t,y)=>t+y[0]*y[1],0)/w:null};
 const three=fn=>`<div class="g3">${cell("Day",fn(1))}${cell("Week",fn(5))}${cell("Month",fn(21))}</div>`;
 const rows=P.L.map(x=>{x.total=P.total;return[x,verdict(x)]}).sort((a,b)=>(ret(a[0].a,21)??0)-(ret(b[0].a,21)??0));
 return`<div class="card"><b>Your holdings</b>${three(port)}<b>Nifty ETF</b>${three(k=>ret(n,k))}<p class="d">Uses today’s quantities. Weakest month first.${slow()?" Market or world cues are weak, so new buy sizes are halved.":""}</p></div>`+
 rows.map(([x,[v,why,lag]])=>`<div class="card"><b>${esc(x.h.s)}</b> <span class="tag ${/EXIT|TRIM|Wait/.test(v)?"b":"s"}">${v}</span>${lag?' <span class="tag b">Lagging Nifty</span>':""}${three(k=>ret(x.a,k))}<p>${why}</p>${stockBtn(x.h.s)}</div>`).join("")}

function ideaView(P){if(SCAN===null){SCAN=0;fetch("reversals.json").then(r=>r.json()).then(x=>{SCAN=x;render()}).catch(()=>{SCAN={}})}
 const info=new Map(D.stocks.map(s=>[s.symbol,s]));
 const c=(SCAN?.rows||[]).filter(r=>r.side==="bull"&&!P.lots[r.s]&&r.to>=5&&info.get(r.s)?.scores.total>=55&&!info.get(r.s).signals.includes("red_flag")).sort((a,b)=>b.sc-a.sc).slice(0,12);
 const cards=c.map(r=>{const a=deep(r.s);if(!a||a.err)return"";const t=a.plan.bull;if(!a.rev.bull.grade||t.rr<1.5)return"";
  const q=Math.floor(Math.min(P.total*.01/(t.trigger-t.stop),P.total*.05/t.trigger)/(slow()?2:1));if(q<1)return"";
  return`<div class="card"><b>${esc(r.s)}</b> score ${info.get(r.s).scores.total}, setup ${a.rev.bull.grade}<p><b>Buy ${q} (about ₹${f(q*t.trigger)}) ${t.triggered?"near":"after a daily close above"} ${rs(t.trigger)}. Stop ${rs(t.stop)}.</b></p><p>Short term: sell half at ${rs(t.t1)} and move the stop to your buy price.<br>Medium term: hold the rest for ${rs(t.t2)}.</p>${stockBtn(r.s)}</div>`}).filter(Boolean).slice(0,5);
 return`<div class="card"><p>Recovery ideas you don’t own. Each risks about 1% of your portfolio or less if the stop fills; a gap down can lose more.</p><p class="d">In your own backtest these setups have not beaten average picks, so keep this money small.</p></div>${cards.join("")||'<p class="d">Nothing passes right now, or charts are still loading. Staying in cash is fine.</p>'}`}

myTab=function(){if(!H.length)return'<div class="card">Import your holdings in the Portfolio tab first.</div>';
 loadGlobal();const P=ltPlan();if(!P)return'<div class="card">Analysing your holdings…</div>';
 const V={plan:["Long-term plan",planView],review:["Day / week / month",reviewView],ideas:["Recovery ideas",ideaView],day:["Next-day plan",dayView]};
 return`<div class="row">${Object.entries(V).map(([k,[t]])=>`<button class="chip ${MA.v===k?"on":""}" onclick="MA.v='${k}';render()">${t}</button>`).join("")}</div>${P.miss.length?`<p class="wn">No data for: ${P.miss.map(esc).join(", ")}</p>`:""}${V[MA.v][1](P)}`};
document.head.insertAdjacentHTML("beforeend","<style>.wm{display:grid;grid-template-columns:2fr 1.2fr 1fr .8fr;gap:6px;padding:3px 0}.g3{display:grid;grid-template-columns:repeat(3,1fr);margin:4px 0}.g3 b{display:block}</style>");
setInterval(()=>{if(!document.hidden&&(tab==="Pulse"||tab==="My Analysis"))loadGlobal()},6e4);
render();
