// v31: when each stock tends to do well (festive, wedding, summer, monsoon, budget, year-end), and how cyclical it is, from its own price history.
(()=>{
const MN="Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" "),HC={};
const WIN=[["Festive season","Sep–Nov",[[9,0],[10,0],[11,0]]],["Wedding season","Nov–Feb",[[11,0],[12,0],[1,1],[2,1]]],["Summer","Mar–Jun",[[3,0],[4,0],[5,0],[6,0]]],["Monsoon","Jun–Sep",[[6,0],[7,0],[8,0],[9,0]]],["Budget","Jan–Feb",[[1,0],[2,0]]],["Year end","Dec",[[12,0]]]];
const hist=k=>{if(!(k in HC)){HC[k]=null;fetch("/api/history/"+encodeURIComponent(k)).then(r=>r.ok?r.json():Promise.reject()).then(x=>HC[k]=x).catch(()=>HC[k]={err:1}).finally(()=>{clearTimeout(hist.t);hist.t=setTimeout(()=>{render();fill()},400)})}return HC[k]};
const key=t=>new Date(t*1000+198e5).toISOString().slice(0,7);
function series(h){const m=new Map(),p=h?.monthly||[];for(let i=1;i<p.length;i++)if(p[i][0]-p[i-1][0]<35*864e5/1000*1.1)m.set(key(p[i][0]),(p[i][1]/p[i-1][1]-1)*100);return m}
const comp=(m,y,months)=>{let v=1;for(const[mo,o]of months){const r=m.get(`${y+o}-${String(mo).padStart(2,"0")}`);if(r==null)return null;v*=1+r/100}return(v-1)*100};
const med=a=>{const s=[...a].sort((x,y)=>x-y),n=s.length;return n?(s[(n-1)>>1]+s[n>>1])/2:0};
function stats(m,b,months,lastYear){const R=[];for(let y=lastYear-11;y<=lastYear;y++){const r=comp(m,y,months);if(r==null)continue;const n=b?comp(b,y,months):null;R.push({r,x:n==null?null:r-n})}
 const X=R.filter(x=>x.x!=null);return{n:R.length,up:R.filter(x=>x.r>0).length,med:med(R.map(x=>x.r)),beat:X.filter(x=>x.x>0).length,nb:X.length}}
const rate=s=>s.n<6?0:s.up/s.n>=.7&&s.med>2?1:s.up/s.n<=.3&&s.med<-1?-1:0;
function windows(k){const h=hist(k);if(!h||h.err)return null;const m=series(h),B=hist("NIFTYBEES"),b=B&&!B.err?series(B):null,ly=new Date().getFullYear()-1;
 return WIN.map(([name,r,mo])=>({name,r,...stats(m,b,mo,ly)}))}
function next3(k){const h=hist(k);if(!h||h.err)return null;const m=series(h),b=(()=>{const B=hist("NIFTYBEES");return B&&!B.err?series(B):null})(),now=new Date(),mo=[1,2,3].map(i=>{const t=new Date(now.getFullYear(),now.getMonth()+i,1);return[t.getMonth()+1,t.getFullYear()-now.getFullYear()]});
 const s=stats(m,b,mo,now.getFullYear()-1-(mo[2][1]?0:0));return{...s,label:mo.map(x=>MN[x[0]-1]).join(" "),rate:rate(s)}}
function cycle(k){const h=hist(k);if(!h||h.err)return null;const m=series(h),B=hist("NIFTYBEES"),b=B&&!B.err?series(B):null,ks=[...m.keys()];if(ks.length<36)return null;
 let beta=null,down=null;if(b){const c=ks.filter(x=>b.has(x)),sx=c.map(x=>m.get(x)),bx=c.map(x=>b.get(x)),mx=sx.reduce((a,v)=>a+v,0)/c.length,mb=bx.reduce((a,v)=>a+v,0)/c.length;
  const cov=c.reduce((a,_,i)=>a+(sx[i]-mx)*(bx[i]-mb),0),va=c.reduce((a,_,i)=>a+(bx[i]-mb)**2,0);beta=va?cov/va:null;const d=c.filter((_,i)=>bx[i]<0);if(d.length>=6)down=d.reduce((a,x)=>a+m.get(x),0)/d.reduce((a,x)=>a+b.get(x),0)*100}
 let v=100,pk=100,dd=0;ks.forEach(x=>{v*=1+m.get(x)/100;pk=Math.max(pk,v);dd=Math.max(dd,(1-v/pk)*100)});
 const A=Object.entries(h.annual||{}).sort().map(e=>e[1].NetIncome).filter(x=>x!=null),fell=A.slice(1).filter((x,i)=>x<A[i]).length;
 const label=beta==null?"":beta>=1.2||dd>=55?"Swings a lot: behaves like a cyclical":beta<=.8&&dd<40?"Steadier than the market: defensive-type":"Moves roughly with the market";
 return{beta,down,dd,fell,ny:Math.max(0,A.length-1),label}}

const tone=s=>rate(s)>0?"up":rate(s)<0?"dn":"";
function body(k){const W=windows(k),C=cycle(k);if(!W)return'<p class="d">Loading price history…</p>';
 const best=[...W].filter(w=>w.n>=6).sort((a,b)=>b.up/b.n-a.up/a.n||b.med-a.med)[0];
 return`${C?`<p><b>${C.label||"Cycle profile"}.</b> ${C.beta!=null?`Beta ${f(C.beta,2)} (1 is the market). `:""}${C.down!=null?`In months Nifty fell, it moved about ${f(C.down)}% as much. `:""}Worst fall from a peak: ${f(C.dd)}%.${C.ny?` Yearly profit fell in ${C.fell} of ${C.ny} years.`:""}</p>`:""}
 <div class="tw"><table><tr><th>When</th><th>Rose in</th><th>Typical</th><th>Beat Nifty</th></tr>${W.map(w=>`<tr><td>${w.name}<br><span class="k">${w.r}</span></td><td class="${tone(w)}">${w.n?w.up+" of "+w.n+" yrs":"–"}</td><td>${w.n?f(w.med,1)+"%":"–"}</td><td>${w.nb?w.beat+" of "+w.nb:"–"}</td></tr>`).join("")}</table></div>
 ${best&&rate(best)>0?`<p>Strongest window: <b>${best.name}</b> (${best.r}). Many investors build positions a month or two before it, not inside it.</p>`:'<p class="d">No window stands out for this stock.</p>'}
 <p class="d">From up to 12 years of month-end prices. Windows overlap, so they are not independent. Results season and policy moves are not separated out. Past patterns often fail.</p>`}
function fill(){const e=$("spcy");if(e)e.innerHTML=body(SP.sym)}

// One line for recommendation cards: next three months for that stock
const btn0=stockBtn;stockBtn=k=>{const n=next3(k);return(n&&n.n>=6?`<p class="k ${n.rate<0?"dn":""}">Next 3 months (${n.label}): rose in ${n.up} of ${n.n} years, typical ${f(n.med,1)}%${n.rate>0?". Historically strong.":n.rate<0?". Historically weak, so stagger any buying.":"."}</p>`:"")+btn0(k)};
const draw0=spDraw;spDraw=function(){draw0();const e=$("spc");if(e)e.insertAdjacentHTML("afterend",`<div class="card"><h3>Cycles and festivals</h3><div id="spcy">${body(SP.sym)}</div></div>`)};

function calendar(P){const now=new Date().getMonth(),rows=P.L.map(x=>({x,W:windows(x.h.s),n:next3(x.h.s)})),rk={1:"Historically strong",0:"Mixed",[-1]:"Historically weak"};
 const cell=(w)=>`<td class="${tone(w)}" style="text-align:center">${w.n?w.up+"/"+w.n:"–"}</td>`;
 return`<div class="card"><h3>Season calendar for your holdings</h3><p class="d">How many years each stock rose in each window. Loading fills in as history arrives.</p><div class="tw"><table><tr><th>Stock</th><th>Units</th>${WIN.map(w=>`<th>${w[0].split(" ")[0]}<br><span class="k">${w[1]}</span></th>`).join("")}</tr>${rows.map(({x,W})=>`<tr><td>${esc(x.h.s)}</td><td>${f(x.h.q)}</td>${W?W.map(cell).join(""):'<td colspan="6" class="d">loading…</td>'}</tr>`).join("")}</table></div></div>
 ${[1,-1,0].map(r=>{const g=rows.filter(o=>o.n&&o.n.n>=6&&o.n.rate===r);return g.length?`<div class="card"><h3>Next 3 months: ${rk[r]} (${g.length})</h3>${g.map(o=>`<div><b>${esc(o.x.h.s)}</b> rose in ${o.n.up} of ${o.n.n} years, typical ${f(o.n.med,1)}%${r<0?" · avoid chasing it now":r>0?" · good time to plan top-ups":""}</div>`).join("")}</div>`:""}).join("")}
 <div class="card"><h3>Cycle type of your holdings</h3>${rows.map(({x})=>{const c=cycle(x.h.s);return c?`<div><b>${esc(x.h.s)}</b> ${c.label||""}${c.beta!=null?`, beta ${f(c.beta,2)}`:""}, worst fall ${f(c.dd)}%</div>`:""}).join("")||'<p class="d">Loading…</p>'}<p class="d">Mix steady and cyclical holdings so one economic phase does not hit everything.</p></div>`}
const tab0=myTab;myTab=function(){const on=MA.v==="season";if(on)MA.v="plan";let h=tab0();if(on)MA.v="season";
 if(!h.startsWith('<div class="row">'))return h;const end=h.indexOf("</div>"),b=`<button class="chip ${on?"on":""}" onclick="MA.v='season';render()">Season calendar</button>`;
 return on?h.slice(0,end).replaceAll("chip on","chip")+b+"</div>"+calendar(ltPlan()):h.slice(0,end)+b+h.slice(end)};
window.dlSeason={windows,next3,cycle};
})();
render();
