// v22: before/after circles, and an early-turn watchlist.
(()=>{
const hue=i=>`hsl(${(i*137.5)%360} 60% 52%)`;
function ring(names,w,title){let off=25;return`<div><svg viewBox="0 0 42 42" style="width:100%;max-width:200px">${names.map((s,i)=>{const p=w[s]||0,c=`<circle cx="21" cy="21" r="15.915" fill="none" stroke="${hue(i)}" stroke-width="7" stroke-dasharray="${p} ${100-p}" stroke-dashoffset="${off}"/>`;off-=p;return c}).join("")}<text x="21" y="22" text-anchor="middle" font-size="3.6" fill="var(--tx)">${Object.values(w).filter(v=>v>0).length} stocks</text></svg><b>${title}</b></div>`}
function compare(P){const{W}=stages(P),a=W[0],b=W[3],names=Object.keys(b).sort((x,y)=>(b[y]||a[y]||0)-(b[x]||a[x]||0));
 const tag=s=>!a[s]?["New","s"]:!b[s]?["Exit","b"]:P.L.find(x=>x.h.s===s)?.act==="ADD"?["Top up","s"]:P.L.find(x=>x.h.s===s)?.act==="TRIM"?["Cut","b"]:null;
 return`<div class="card"><h3>Now and after all recommendations</h3><div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;text-align:center">${ring(names,a,"Now")}${ring(names,b,"After")}</div>${names.map((s,i)=>{const t=tag(s);return`<div><span style="color:${hue(i)}">●</span> ${esc(s)} ${f(a[s]||0,1)}% → <b>${f(b[s]||0,1)}%</b> ${t?`<span class="tag ${t[1]}">${t[0]}</span>`:""}</div>`}).join("")}<p class="d">Assumes every order fills. Circles show stocks only, not cash from sales, so a share can change even if you do not trade it.</p></div>`}

function signs(a){const s=a.tf.D.series,n=s.c.length,t=a.plan.bull,rng=(i,j)=>(Math.max(...s.h.slice(i,j))-Math.min(...s.l.slice(i,j)))/s.c[n-1];
 let up=0,dn=0;for(let i=n-20;i<n;i++)s.c[i]>=s.c[i-1]?up+=s.v[i]:dn+=s.v[i];
 return[["Buyers’ volume is heavier (20 days)",up>dn*1.2],["Last low is higher than the one before",Math.min(...s.l.slice(n-10))>Math.min(...s.l.slice(n-30,n-10))],
 ["Price range is tightening",rng(n-10,n)<rng(n-30,n)*.5],["Within 4% below the breakout level",a.price<t.trigger&&a.price>t.trigger*.96],["Weekly trend not strongly down",a.ctx.dirs.W>-2]]}

function early(){if(SCAN===null){SCAN=0;fetch("reversals.json").then(r=>r.json()).then(x=>{SCAN=x;render()}).catch(()=>{SCAN={}})}
 const c=(SCAN?.rows||[]).filter(r=>r.side==="bull"&&r.to>=5).sort((a,b)=>b.sc-a.sc).slice(0,25);let wait=0;
 const R=c.map(r=>{const a=deep(r.s);if(!a){wait++;return null}if(a.err||!a.tf.D.series)return null;const x=signs(a),n=x.filter(y=>y[1]).length;return n>=3&&a.price<a.plan.bull.trigger?{s:r.s,a,x,n}:null}).filter(Boolean).sort((a,b)=>b.n-a.n).slice(0,8);
 return`<div class="card"><h3>Early turn watchlist</h3><p>Stocks showing signs <i>before</i> a breakout. Many never break out, so buy only if the price closes above the level.</p>${wait?`<p class="d">Checking ${wait} more…</p>`:""}</div>`+
 (R.map(({s,a,x,n})=>{logCall(s,"Early",a.price,a.plan.bull.trigger);return`<div class="card"><b>${esc(s)}</b> ${rs(a.price)}, ${n} of 5 signs<p><b>Alert at ${rs(a.plan.bull.trigger)}. Stop ${rs(a.plan.bull.stop)}.</b></p>${x.map(([t,v])=>`<div class="${v?"":"d"}">${v?"✓":"✗"} ${t}</div>`).join("")}${stockBtn(s)}</div>`}).join("")||'<p class="d">No stock shows 3 or more signs yet.</p>')}

const p0=planView;planView=P=>compare(P)+p0(P);
const i0=ideaView;ideaView=P=>i0(P)+early();
})();
render();
