// v23: month-by-month seasonality from price history, demand seasons, and quarterly result findings.
(()=>{
const HS={},MN="Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");let queue=[],busy=0,timer;
const THEME={FMCG:"Rural demand follows the monsoon; festivals lift sales (Sep–Nov).",Auto:"Navratri to Diwali, weddings and harvest cash lift demand.",Consumer:"Summer helps cooling products; festivals help appliances.",Retail:"Festival and wedding seasons (Oct–Feb) are the busy period.",Cement:"Building slows in the monsoon and is busiest Jan–Mar.",Infra:"Execution slows in the monsoon and peaks near March.",Power:"Electricity demand peaks in summer (Apr–Jun).",IT:"Oct–Dec is often soft because of client holidays.",Banks:"Loan demand tends to rise in festival months and near March.",NBFC:"Festival and harvest months drive loan demand.",Realty:"Bookings often pick up around festivals.",Metals:"Driven mainly by the global commodity cycle.",Energy:"Driven more by crude and gas prices than by season.",Defence:"Deliveries and revenue are usually heaviest Jan–Mar."};
const BY={VOLTAS:"Summer heat drives AC sales (Mar–Jun).",BLUESTARCO:"Summer heat drives AC sales (Mar–Jun).",VBL:"Summer is the peak season for drinks (Apr–Jun).",COROMANDEL:"Monsoon and sowing drive demand.",UPL:"Monsoon and sowing drive demand.",PIIND:"Monsoon and sowing drive demand.",TITAN:"Weddings and Akshaya Tritiya or Diwali drive jewellery.",ASIANPAINT:"Pre-Diwali repainting helps; monsoon slows it."};

function pump(){while(busy<3&&queue.length){const k=queue.shift();busy++;fetch("/api/history/"+encodeURIComponent(k)).then(r=>r.ok?r.json():Promise.reject()).then(x=>HS[k]=x).catch(()=>HS[k]={err:1}).finally(()=>{busy--;pump();clearTimeout(timer);timer=setTimeout(()=>{render();fill()},400)})}}
const hist=k=>{if(!(k in HS)){HS[k]=null;queue.push(k);pump()}return HS[k]};

// monthly returns by calendar month, last 10 years, current month left out
function months(h){const m=Array.from({length:12},()=>[]),p=h?.monthly||[],key=t=>new Date(t*1000+198e5).toISOString().slice(0,7),now=key(Date.now()/1000);
 for(let i=1;i<p.length;i++){const k=key(p[i][0]),gap=p[i][0]-p[i-1][0];if(k<now&&gap<35*86400)m[+k.slice(5)-1].push((p[i][1]/p[i-1][1]-1)*100)}
 return m.map(v=>{const s=[...v].sort((a,b)=>a-b),n=s.length;return{n,med:n?(s[(n-1)>>1]+s[n>>1])/2:0,up:n?v.filter(x=>x>0).length:0}})}
const mood=x=>x.n<5?0:x.up/x.n>=.7&&x.med>1?1:x.up/x.n<=.35&&x.med<-1?-1:0;

function quarters(h){const q=Object.entries(h?.quarterly||{}).map(([d,v])=>({d,rev:v.TotalRevenue,ni:v.NetIncome})).filter(x=>x.rev!=null||x.ni!=null).sort((a,b)=>a.d.localeCompare(b.d));
 const last=q.at(-1);if(!last)return{q,text:"No quarterly results data."};
 const ya=q.find(x=>Math.abs(new Date(last.d)-new Date(x.d)-365*864e5)<20*864e5),g=k=>ya&&ya[k]>0&&last[k]!=null?(last[k]/ya[k]-1)*100:null,s=g("rev"),p=g("ni");
 return{q,text:s==null&&p==null?"Not enough results to compare with last year.":`Latest quarter against a year ago: sales ${s==null?"–":f(s)+"%"}, profit ${p==null?"–":f(p)+"%"}.`}}

function line(k){const h=hist(k);if(!h)return h===null?'<p class="k">Checking season and results…</p>':"";if(h.err)return"";
 const m=months(h),i=(new Date().getMonth()+1)%12,x=m[i],sec=get(k)?.sector,t=BY[k]||THEME[sec];
 return`<p class="k">${MN[i]}: ${x.n<5?"too little history":`rose in ${x.up} of ${x.n} years, typical ${f(x.med,1)}%${mood(x)>0?" (a historically strong month)":mood(x)<0?" (a historically weak month: go slower)":""}`}. ${quarters(h).text}${t?" "+t:""}</p>`}

function body(k){const h=hist(k);if(!h)return'<p class="d">Loading history…</p>';if(h.err)return'<p class="d">History is not available right now.</p>';
 const m=months(h),{q,text}=quarters(h),next=(new Date().getMonth()+1)%12,max=Math.max(1,...m.map(x=>Math.abs(x.med))),t=BY[k]||THEME[get(k)?.sector];
 return`<div class="mg">${m.map((x,i)=>`<div class="${i===next?"nx":""}"><span class="k">${MN[i]}</span><div class="mb"><i style="height:${Math.abs(x.med)/max*50}%;${x.med>=0?"bottom:50%;background:var(--up)":"top:50%;background:var(--dn)"}"></i></div><span class="k">${x.n?x.up+"/"+x.n:"–"}</span></div>`).join("")}</div>
 <p class="d">Bars: typical price move in each month. Numbers: years it rose. Outlined: next month. Past patterns often fail, and some appear by chance.</p>${t?`<p><b>Demand season:</b> ${t} Prices often move before the season arrives.</p>`:""}
 <p><b>Results:</b> ${text}</p>${q.length?`<div class="tw"><table><tr><th>Quarter end</th><th>Sales ₹cr</th><th>Net profit ₹cr</th></tr>${[...q].reverse().map(x=>`<tr><td>${x.d}</td><td>${x.rev==null?"–":f(x.rev/1e7)}</td><td>${x.ni==null?"–":f(x.ni/1e7)}</td></tr>`).join("")}</table></div><p class="d">These are all the quarters the data source returned. Check older ones in company filings.</p>`:""}`}
function fill(){const e=$("spsn");if(e)e.innerHTML=body(SP.sym)}

const btn0=stockBtn;stockBtn=k=>line(k)+btn0(k);
const draw0=spDraw;spDraw=function(){draw0();const e=$("spc");if(e)e.insertAdjacentHTML("afterend",`<div class="card"><h3>Season and results</h3><div id="spsn">${body(SP.sym)}</div></div>`)};
document.head.insertAdjacentHTML("beforeend","<style>.mg{display:grid;grid-template-columns:repeat(6,1fr);gap:6px;text-align:center}.mg>div{border:1px solid transparent;border-radius:6px}.mg .nx{border-color:var(--ac)}.mb{position:relative;height:46px}.mb i{position:absolute;left:30%;width:40%}</style>");
})();
render();
