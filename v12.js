// One verdict everywhere, backtest box, long-term builder, price alerts
call=function(s){if(s.signals.includes("red_flag"))return["🔴 Avoid for now","Results or debt show a warning."];
const a=deep(s.symbol);if(!a||a.err)return["🟡 Not checked yet","Daily, weekly and monthly charts are not loaded."];
const w=a.ctx.dirs.W,bear=a.rev.bear.grade;
if(w<0&&(bear=="A"||bear=="B"))return["🔴 Avoid for now","Weekly trend is down with a topping setup."];
if(w<0)return["🟡 Wait","Weekly trend is down."];
if(s.scores.total>=55&&!bear)return a.ctx.rsiD>70?["🟡 Good, but wait for a dip","It has run up fast."]:["🟢 Can buy in parts","Weekly trend and score are healthy."];
return["🟡 Hold and watch","Nothing strong enough to add."]};


let BT=null;
const baseRv=reversals;
reversals=function(){if(BT===null){BT=0;fetch("backtest.json").then(r=>r.ok?r.json():{}).catch(()=>({})).then(x=>{BT=x;later()})}
const side=RV.side,S=BT?.S,row=(n,o)=>o?`<tr><td>${n}</td><td>${o.n}</td><td>${f(o.win/o.n*100)}%</td><td>${pc(o.sum/o.n)}</td></tr>`:"";
return`<div class="card tw"><h3>How past signals did (3 months later)</h3>${S?`<table><tr><th>Signal</th><th>Cases</th><th>${side=="bull"?"Rose":"Fell"}</th><th>Avg move</th></tr>${["A","B","C"].map(g=>row("Grade "+g,S[side+g])).join("")}${S.all?row("Any stock, any day",side=="bull"?S.all:{...S.all,win:S.all.n-S.all.win}):""}</table><p class="d">${BT.stocks} stocks, tested ${BT.at}. A grade is useful only if it beats the last row. Under 30 cases is too few to trust. Costs ignored; delisted stocks are missing, so results look better than reality.</p>`:'<p class="d">Not run yet. Run the GitHub Action.</p>'}</div>`+baseRv()};

let AMT=+ls("dl_amt")||500000,NS=+ls("dl_ns")||15;
function builder(){const base=D.stocks.filter(s=>!s.partial&&!s.signals.includes("red_flag")&&s.scores.total>=55);
const c=base.map(s=>({s,a:deep(s.symbol)})),wait=c.filter(x=>x.a===null).length;
const per=Math.max(1,Math.floor(NS*0.25)),count={},pick=c.filter(x=>x.a&&!x.a.err&&x.a.ctx.dirs.M>=0).map(x=>({...x,k:x.s.scores.total/Math.max(15,x.a.ctx.volAnn)})).sort((a,b)=>b.k-a.k).filter(x=>(count[x.s.sector]=(count[x.s.sector]||0)+1)<=per).slice(0,NS);
const sum=pick.reduce((t,x)=>t+x.k,0)||1;let used=0;
const rows=pick.map(x=>{const w=Math.min(tier(x.s,x.a)[1],x.k/sum*100),q=Math.floor(AMT*w/100/x.s.price);used+=q*x.s.price;return`<tr><td>${esc(x.s.symbol)}</td><td>${esc(x.s.sector)}</td><td>${f(w,1)}%</td><td>${q}</td><td>₹${f(q*x.s.price)}</td><td>${good(x.s)?"Buy 1/3 now":"Wait"}</td></tr>`}).join("");
return`<div class="card"><h3>Long-term portfolio builder</h3><div class="row"><label>Amount (₹)<input type="number" value="${AMT}" onchange="AMT=Math.max(0,+this.value);ls('dl_amt',AMT);render()"></label><label>Stocks<input type="number" value="${NS}" onchange="NS=Math.min(25,Math.max(5,+this.value||15));ls('dl_ns',NS);render()"></label></div><p class="d">Picks healthy-score stocks whose monthly trend is not down, weights steadier ones higher, and limits stocks per sector. Invest the rest of each position over the next 2–3 months.</p>${wait?`<p class="wn">Still analysing ${wait} stocks. The list will change.</p>`:""}</div><div class="card tw"><table><tr><th>Stock</th><th>Sector</th><th>Weight</th><th>Qty</th><th>Amount</th><th>Entry</th></tr>${rows}</table><p>Allocated ₹${f(used)} · Keep as cash ₹${f(AMT-used)}</p><p class="d">Chosen from ${base.length} stocks that qualify in your list. Add more to universe.csv for a wider choice.</p></div>`}

let AL=ls("dl_alerts")||[];
const saveAl=()=>{ls("dl_alerts",AL);render()};
function addAl(){const s=cleanSym($("as").value),p=+$("ap").value;if(!SYMRE.test(s)||!(p>0))return;AL.push({s,p,up:$("ad").value=="up"});saveAl()}
function stopAl(){for(const s of mine()){const a=deep(s);if(a&&!a.err&&!AL.some(x=>x.s==s&&!x.up))AL.push({s,p:a.ctx.stopWide,up:false})}saveAl()}
function alertsTab(){mine().forEach(deep);const can=typeof Notification!=="undefined"&&"Notification"in window;
return`<div class="card"><h3>Price and stop-loss alerts</h3><p class="d">Alerts work only while this site is open in your browser, on prices about 15 minutes delayed. For real stop-losses, place the order with your broker.</p><div class="row"><input id="as" placeholder="Symbol"><select id="ad"><option value="dn">falls below</option><option value="up">rises above</option></select><input id="ap" type="number" placeholder="Price"><button class="btn" onclick="addAl()">Add</button></div><div class="row" style="margin-top:8px"><button class="chip" onclick="stopAl()">Add stop-loss for my holdings</button>${can&&Notification.permission!="granted"?'<button class="chip" onclick="Notification.requestPermission().then(render)">Allow notifications</button>':""}</div></div>${AL.map((x,i)=>`<div class="card"><b>${esc(x.s)}</b> ${x.up?"above":"below"} ₹${f(x.p,1)} · now ₹${f(get(x.s)?.price,1)} ${x.hit?`<span class="tag b">Triggered ${esc(x.hit)}</span>`:""} <button class="btn g" onclick="AL.splice(${i},1);saveAl()">x</button></div>`).join("")}`}
function checkAl(){let n=0;for(const x of AL){if(x.hit)continue;if(!get(x.s)){need(x.s);}const p=(get(x.s)||C[x.s])?.price;if(p&&(x.up?p>=x.p:p<=x.p)){x.hit=new Date().toLocaleString("en-IN");n++;try{new Notification(`${x.s} is ${x.up?"above":"below"} ₹${x.p}`)}catch(e){}}}if(n){ls("dl_alerts",AL);softRender()}}
setInterval(checkAl,30000);

MAIN.splice(2,0,"Builder","Alerts");TABS.splice(2,0,"Builder","Alerts");
const render8=render;render=function(){const P={Builder:builder,Alerts:alertsTab}[tab];if(P){if(tab=="Alerts"&&document.activeElement?.tagName=="SELECT")return;$("app").innerHTML=P()}else render8()};
nav();render();
