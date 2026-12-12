// v16: full-page stock view with one clear call per time frame, candle chart and pivot points.
const SP={sym:"",tf:"D",on:{pivot:1,plan:1,avg:1,zone:0},y:0};
const rs=v=>"₹"+f(v,1);

function calls(a,own){const p=a.plan.bull,d=a.ctx.dirs,sell=/[AB]/.test(a.rev.bear.grade||""),W=a.tf.W,M=a.tf.M,w10=W.ma[0].v;
 const S=sell?[own?"Reduce":"Avoid",`A downward turn is showing. ${own?"Exit":"Stay out"} below ${rs(p.stop)}.`]
 :p.triggered&&d.D>=0&&p.rr>=1.5?["Buy",`Breakout is on. Stop ${rs(p.stop)}, first target ${rs(p.t1)}.`]
 :[own?"Hold, don’t add":"Wait",`${d.D<0?"Daily trend is down. ":""}Buy only after a daily close above ${rs(p.trigger)}.${own?` Exit below ${rs(p.stop)}.`:""}`];
 const Md=d.W>0?[own?"Hold":"Buy on dips",`Weekly trend is up. Dips towards ${rs(w10)} are the better entry.`]
 :d.W<0?[own?(sell?"Reduce":"Hold, don’t add"):"Avoid for now",`Weekly trend is down. Wait for a weekly close above ${rs(w10)}.`]
 :["Wait",`No clear weekly trend. Watch ${rs(w10)}.`];
 const L=M.insufficient?["Too new","Not enough monthly history for a long-term view."]
 :d.M>0?(d.W>=0?[own?"Hold / add":"Accumulate","Long-term trend is up. Build in parts, not all at once."]:["Hold","Long-term trend is up but weekly is weak. Add after weekly recovers."])
 :d.M<0?[own?"Don’t average down":"Avoid for now",`Monthly chart is weak. ${own?`Review your reason to hold if it closes below ${rs(a.ctx.stopWide)}.`:"Wait for the monthly trend to repair."}`]
 :["Watch","Monthly chart is undecided."];
 return[["Short term","days to 4 weeks",S],["Medium term","1 to 6 months",Md],["Long term","1 year or more",L]]}

// Classic floor pivots from the last completed week (daily chart), month (weekly) or year (monthly)
function pivots(a,tf){const s=a.tf[tf==="M"?"M":"D"].series;if(!s)return null;
 const ist=t=>new Date(t*1000+198e5),key=d=>tf==="D"?Math.floor((d/864e5+3)/7):tf==="W"?d.getUTCFullYear()*12+d.getUTCMonth():d.getUTCFullYear();
 const now=ist(Date.now()/1000);let cur=key(now);if(tf==="D"&&(now.getUTCDay()===6||now.getUTCDay()===0||(now.getUTCDay()===5&&now.getUTCHours()>=16)))cur++;
 const k=s.t.map(t=>key(ist(t))),prev=Math.max(...k.filter(x=>x<cur)),ix=k.map((x,i)=>x===prev?i:-1).filter(i=>i>=0);if(!ix.length)return null;
 const H=Math.max(...ix.map(i=>s.h[i])),L=Math.min(...ix.map(i=>s.l[i])),C=s.c[ix.at(-1)],P=(H+L+C)/3;
 return{from:{D:"last week",W:"last month",M:"last year"}[tf],L:[["R2",P+H-L],["R1",2*P-L],["Pivot",P],["S1",2*P-H],["S2",P-H+L]]}}

function chartSVG(a,tf,width){const s=a.tf[tf].series;if(!s)return'<p class="d">Not enough history for this chart.</p>';
 const n=Math.min(s.c.length,width<500?60:110),o=s.c.length-n,W=width,H=420,R=78,PH=330,cut=x=>x.slice(o);
 const h=cut(s.h),l=cut(s.l),c=cut(s.c),op=cut(s.o),v=cut(s.v),t=cut(s.t),last=c[n-1],lines=[];
 const pv=pivots(a,tf),p=a.plan.bull,lv=a.tf[tf].lev;
 if(SP.on.pivot&&pv)pv.L.forEach(([k,y])=>lines.push([y,k,"var(--wn)","5 4"]));
 if(SP.on.plan)lines.push([p.trigger,"Buy","var(--up)",""],[p.stop,"Stop","var(--dn)",""],[p.t1,"Target","var(--ac)",""]);
 if(SP.on.zone)lv.sup.concat(lv.res).forEach(x=>lines.push([x.p,x.p<last?"Support":"Resist","var(--mu)","2 3"]));
 let lo=Math.min(...l),hi=Math.max(...h);const span=hi-lo||1,seen=lines.filter(x=>x[0]>lo-span*.35&&x[0]<hi+span*.35);
 lo=Math.min(lo,...seen.map(x=>x[0]));hi=Math.max(hi,...seen.map(x=>x[0]));
 const X=i=>4+(i+.5)*(W-R-8)/n,Y=q=>10+(hi-q)/(hi-lo||1)*(PH-20),bw=Math.max(1.5,(W-R-8)/n*.65),vm=Math.max(...v)||1;
 let g=c.map((q,i)=>{const col=q>=op[i]?"var(--up)":"var(--dn)";return`<path d="M${X(i)} ${Y(h[i])}V${Y(l[i])}" stroke="${col}"/><rect x="${X(i)-bw/2}" y="${Y(Math.max(q,op[i]))}" width="${bw}" height="${Math.max(1,Math.abs(Y(q)-Y(op[i])))}" fill="${col}"/><rect x="${X(i)-bw/2}" y="${H-18-v[i]/vm*60}" width="${bw}" height="${v[i]/vm*60}" fill="${col}" opacity=".4"/>`}).join("");
 if(SP.on.avg)s.ma.forEach((m,j)=>{const pts=cut(m).map((q,i)=>q!=null&&q>=lo&&q<=hi?X(i)+","+Y(q):null).filter(Boolean).join(" ");g+=`<polyline points="${pts}" fill="none" stroke="${["#3b82f6","#a855f7","#8b8f98"][j]}" stroke-width="1.5"/>`});
 const sw=Engine._t.swings(h,l,5),mark=(a,up)=>a.slice(-4).map(x=>`<text x="${X(x.i)}" y="${Y(x.p)+(up?-5:13)}" text-anchor="middle" font-size="10" fill="var(--tx)">${up?"▼":"▲"} ${f(x.p)}</text>`).join("");
 g+=mark(sw.hi,1)+mark(sw.lo,0);
 let py=-20;seen.sort((a,b)=>b[0]-a[0]).forEach(([q,k,col,dash])=>{py=Math.max(Y(q)+3,py+11);g+=`<path d="M0 ${Y(q)}H${W-R}" stroke="${col}" stroke-dasharray="${dash}" fill="none"/><text x="${W-R+3}" y="${py}" font-size="10" fill="${col}">${k} ${f(q)}</text>`});
 const dt=i=>new Date(t[i]*1000).toLocaleDateString("en-IN",{day:"2-digit",month:"short",year:"2-digit"});
 g+=[0,n>>1,n-1].map((i,j)=>`<text x="${X(i)}" y="${H-4}" font-size="10" fill="var(--mu)" text-anchor="${["start","middle","end"][j]}">${dt(i)}</text>`).join("");
 SP.tip=x=>{const i=Math.max(0,Math.min(n-1,Math.floor((x-4)/((W-R-8)/n))));return`${dt(i)}: open ${f(op[i],1)}, high ${f(h[i],1)}, low ${f(l[i],1)}, close ${f(c[i],1)}`};
 return`<svg width="${W}" height="${H}" role="img" aria-label="Candle chart" onpointermove="$('sptip').textContent=SP.tip(event.offsetX)" onpointerdown="$('sptip').textContent=SP.tip(event.offsetX)">${g}</svg>`}

function spChart(){const a=DP[SP.sym],el=$("spc");if(!el||!a||a.err)return;
 const chip=(on,fn,t)=>`<button class="chip ${on?"on":""}" onclick="${fn}">${t}</button>`,pv=pivots(a,SP.tf);
 el.innerHTML=`<div class="row">${["D","W","M"].map(m=>chip(SP.tf===m,`SP.tf='${m}';spChart()`,Engine.TFN[m])).join("")}</div><div class="row" style="margin-top:6px">${[["pivot","Pivots"],["plan","Buy / stop / target"],["avg","Averages"],["zone","Support / resistance"]].map(([k,t])=>chip(SP.on[k],`SP.on.${k}^=1;spChart()`,t)).join("")}</div><p class="k" id="sptip">Tap a candle for its prices. ▲▼ mark swing lows and highs.</p><div id="spsvg"></div>`+
 (pv?`<p class="k">Pivot points from ${pv.from}</p><div class="sppv">${pv.L.map(([k,v])=>`<div><span class="k">${k}</span><b>${f(v,1)}</b></div>`).join("")}</div><p class="d">Price is ${a.price>=pv.L[2][1]?"above the pivot: buyers have the edge. R1 and R2 are the next hurdles.":"below the pivot: sellers have the edge. S1 and S2 are the next supports."}</p>`:"");
 $("spsvg").innerHTML=chartSVG(a,SP.tf,Math.max(300,$("spsvg").clientWidth))}

function spDraw(){const el=$("sp");if(!el)return;const k=SP.sym,a=deep(k),top=`<button class="btn" onclick="history.back()">‹ Back</button>`;
 if(!a||a.err){el.innerHTML=`<div class="spin">${top}<p class="d">${a?"No analysis for "+esc(k)+". It may have too little price history, or the data source is busy. Go back and try again in a minute.":"Loading "+esc(k)+"…"}</p></div>`;if(!a)setTimeout(spDraw,500);return}
 const own=H.some(h=>h.s===k),s=get(k),tone=t=>/Buy|Accum|add$|^Hold$/.test(t)&&!/don/.test(t)?"up":/Avoid|Reduce|average/.test(t)?"dn":"";
 el.innerHTML=`<div class="spin">${top}<h2>${esc(k)} ${rs(a.price)} ${pc(a.chg1d)}</h2><p class="k">${esc(a.name)}${own?" · You own this":""}. Prices up to ${new Date(a.asOf*1000).toLocaleDateString("en-IN")}, delayed about 15 minutes or more.</p>
 <div class="spcalls">${calls(a,own).map(([n,w,[c,why]])=>`<div class="card"><span class="k">${n}, ${w}</span><h3 class="${tone(c)}">${c}</h3><p>${why}</p></div>`).join("")}</div>
 <div class="card" id="spc"></div>
 ${s?`<div class="card"><span class="k">${facts(s)}</span><br><button class="chip" onclick="openS0('${esc(k)}')">Results and fundamentals</button></div>`:""}
 ${s&&window.deepAnalysis?deepAnalysis(s):""}
 <details class="card"><summary>Full written analysis</summary>${report(k)}</details>
 <p class="d">These calls are fixed rules applied to price and volume. They are not predictions or investment advice, and many setups fail.</p></div>`;
 spChart()}

function openStock(k){if(!$("sp")){const d=document.createElement("div");d.id="sp";document.body.appendChild(d);history.pushState({sp:1},"","#"+encodeURIComponent(k))}
 SP.sym=k;SP.tf="D";document.body.style.overflow="hidden";spDraw();$("sp").scrollTop=0}
addEventListener("popstate",()=>{$("sp")?.remove();$("modal").innerHTML="";document.body.style.overflow=""});
const openS0=openS;openS=openStock;
document.head.insertAdjacentHTML("beforeend","<style>#sp{position:fixed;inset:0;z-index:40;background:var(--bg);overflow:auto}.spin{max-width:1000px;margin:auto;padding:calc(12px + env(safe-area-inset-top)) 14px 40px}.spcalls{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px}#spsvg svg{display:block;touch-action:pan-y}.sppv{display:grid;grid-template-columns:repeat(5,1fr);text-align:center}.sppv b{display:block}#modal .ov{z-index:50}</style>");
