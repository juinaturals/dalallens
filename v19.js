// v19: pre-trade checklist, portfolio risk check, and a track record of the app's own calls.
let CALD=null;
setTimeout(()=>fetch("calendar.json").then(r=>r.json()).then(x=>{CALD=new Map(x.map(e=>[e.s,e.d]))}).catch(()=>{}),2500);

function checklist(k){const a=DP[k];if(!a||a.err)return"";const s=get(k),t=a.plan.bull,d=a.ctx.dirs,rd=CALD?.get(k),days=rd?Math.ceil((new Date(rd)-Date.now())/864e5):null;
 const own=H.filter(h=>h.s===k).reduce((n,h)=>n+h.q,0)*a.price,total=H.reduce((n,h)=>n+h.q*(DP[h.s]?.price||get(h.s)?.price||h.a),0);
 const C=[["Company score 55 or more, no results warning",s&&!s.partial?s.scores.total>=55&&!s.signals.includes("red_flag"):null],
 ["Monthly trend not down",a.tf.M.insufficient?null:d.M>=0],["Weekly trend not down",d.W>=0],["Price has reached the buy level "+rs(t.trigger),t.triggered],
 ["Possible gain at least 1.5 times the risk",t.rr>=1.5],["Nifty and world markets not weak",nifty()&&MA.g?.length?!slow():null],
 ["Room left in your portfolio for this stock",total?own/total*100<Math.max(CAP,10):null],["Traded enough (₹5 crore a day or more)",a.turnover>=5],
 ["No results due in the next 7 days",days==null||days<0?null:days>7]];
 const fail=C.filter(c=>c[1]===false).length,unk=C.filter(c=>c[1]==null).length;
 return`<div class="card"><h3>Before you buy: ${fail?fail+" not met":unk?"check "+unk+" unknown":"all checks met"}</h3>${C.map(([n,v])=>`<div><b class="${v?"up":v===false?"dn":""}">${v?"✓":v===false?"✗":"?"}</b> ${n}</div>`).join("")}<p class="d">${fail?"Waiting is the safer choice.":"Passing checks lowers avoidable mistakes. It does not make a gain certain."} ? means the app has no data, so check it yourself.</p></div>`}
const spDraw0=spDraw;spDraw=function(){spDraw0();loadGlobal();const el=$("spc");if(el)el.insertAdjacentHTML("beforebegin",checklist(SP.sym))};

function riskCard(P){const loss=P.L.reduce((n,x)=>n+x.h.q*Math.max(0,x.a.price-x.a.ctx.stopWide),0),sec=Object.entries(P.sec).sort((a,b)=>b[1]-a[1])[0];
 return`<div class="card"><h3>Risk check</h3><p>If every holding fell to its review level, you would lose about <b>₹${f(loss)}</b> (${f(loss/P.total*100,1)}%) from today. A crash or gap can be worse.</p><p>Largest sector: ${esc(sec[0])}, ${f(sec[1])}%${sec[1]>30?". That is concentrated; avoid adding there.":"."}</p></div>`}

// Track record: each new call is saved once, then compared with Nifty
function logCall(s,type,price,entry){const L=ls("dl_log")||[],n=nifty();if(!n)return;
 const last=L.filter(x=>x.s===s).at(-1);if(last&&last.type===type&&Date.now()-last.at<2592e6)return;
 L.push({s,type,price,entry,n:n.price,at:Date.now()});ls("dl_log",L.slice(-300))}
const verdict0=verdict;verdict=x=>{const v=verdict0(x),m=v[0].match(/^(Add|Book|Possible|TRIM|EXIT)/);if(m)logCall(x.h.s,m[1],x.a.price,m[1]==="Possible"?x.a.plan.bull.trigger:null);return v};
const ideaView0=ideaView;ideaView=P=>{const h=ideaView0(P);for(const m of h.matchAll(/data-s="([^"]+)"/g)){const a=DP[m[1].replace(/&amp;/g,"&")];if(a&&!a.err)logCall(m[1].replace(/&amp;/g,"&"),"Idea",a.price,a.plan.bull.trigger)}return h};

function recordView(){const n=nifty(),R=(ls("dl_log")||[]).slice().reverse().map(x=>{const a=deep(x.s);if(!a||a.err||!n)return null;let from=x.price,nf=x.n;
 if(x.entry){const S=a.tf.D.series,i=S.t.findIndex((t,i)=>t*1000>x.at&&S.c[i]>=x.entry);if(i<0)return{...x,wait:1};from=S.c[i];const N=n.tf.D.series,j=N.t.findIndex(t=>t>=S.t[i]);if(j>=0)nf=N.c[j]}
 const r=(a.price/from-1)*100,edge=r-(n.price/nf-1)*100,sell=/Book|TRIM|EXIT/.test(x.type);return{...x,r,edge,ok:sell?edge<0:edge>0,old:Date.now()-x.at>2592e6}}).filter(Boolean);
 const done=R.filter(x=>x.old&&!x.wait),ok=done.filter(x=>x.ok).length;
 return`<div class="card"><h3>${done.length<20?`Too early to judge (${done.length} of 20 calls are a month old)`:`${f(ok/done.length*100)}% of month-old calls beat the test`}</h3><p class="d">A buy call passes if the stock did better than Nifty; a sell call passes if it did worse. Calls are saved in this browser only, when you open the review or ideas views. Costs and tax are ignored.</p></div>`+
 R.slice(0,40).map(x=>`<div class="card"><b>${esc(x.s)}</b> ${x.type}, ${new Date(x.at).toLocaleDateString("en-IN")}<br>${x.wait?"Buy level not reached":`Stock ${f(x.r,1)}%, against Nifty ${f(x.edge,1)} points ${x.old?(x.ok?"✓":"✗"):"(still early)"}`}</div>`).join("")}

const reviewView0=reviewView;reviewView=P=>riskCard(P)+reviewView0(P);
const myTab0=myTab;myTab=function(){const rec=MA.v==="record";if(rec)MA.v="plan";let h=myTab0();if(rec)MA.v="record";
 const btn=`<button class="chip ${rec?"on":""}" onclick="MA.v='record';render()">Track record</button>`;
 if(!h.startsWith('<div class="row">'))return h;
 h=h.replace("</div>",btn+"</div>");
 return rec?h.slice(0,h.indexOf("</div>")+6).replace('class="chip on" onclick="MA.v=\'plan','class="chip " onclick="MA.v=\'plan')+recordView():h};
render();
