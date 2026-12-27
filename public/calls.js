// One source for every holding call: the My Analysis engine (mxInternals.build).
(()=>{
 let memo=null,at=0;
 const B=()=>{if(Date.now()-at>2000){at=Date.now();try{memo=H.length?mxInternals.build():null}catch(e){console.error(e);memo=null}}return memo};
 const name=a=>a==="REDUCE"?"TRIM":a;
 // Fresh data and sector checks. They can only hold back a buy; a trim or exit is never blocked.
 let AN=null,quad={},asked=false;
 const age=d=>{const t=Date.parse(d||"");return isFinite(t)?Math.floor((Date.now()-t)/864e5):null};
 const load=()=>{if(asked||typeof fetch!=="function")return;asked=true;fetch("analytics-history.json",{cache:"no-cache"}).then(r=>r.ok?r.json():null).then(j=>{if(!j||!window.AnalyticsCore)return;AN=j;quad=Object.fromEntries(AnalyticsCore.rrgPoints(AnalyticsCore.relativeSectors(j.sectors)).map(p=>[p.sector,p.quadrant]));render()}).catch(()=>{})};
 const gate=(sym,c)=>{
  const p=age(typeof D!=="undefined"&&D?D.updated:null),h=AN?age(AN.asOf):null,sec=AN&&AN.stocks[sym]?AN.stocks[sym].sector:null,q=sec?quad[sec]:null;
  if(c.act!=="TOP UP")return q?{...c,why:c.why+" Sector "+sec+": "+q+"."}:c;
  if(p!=null&&p>4)return{...c,act:"HOLD",q:0,why:"Not a buy now: prices are "+p+" days old."};
  if(h==null||h>7)return{...c,why:c.why+" Sector not checked: history is "+(h==null?"not loaded":h+" days old")+"."};
  if(q==="Lagging"||q==="Weakening")return{...c,act:"HOLD",q:0,why:"Not a buy now: "+sec+" sector is "+q+"."};
  return q?{...c,why:c.why+" Sector "+sec+": "+q+"."}:c};
 const call=s=>{const x=B()?.L.find(x=>x.h.s===s);if(!x)return null;load();const g=x.act==="TOP UP"&&window.dlGuard?dlGuard(s,x.s.price):"";return gate(s,g?{act:"HOLD",q:0,why:"Not a buy now: "+g+".",price:x.s.price,stop:x.stop,held:x.h.q}:{act:name(x.act),q:x.q||0,why:x.why,price:x.s.price,stop:x.stop,held:x.h.q})};
 window.dlCall=call;
 // New-stock ideas: leave out names whose sector is Weakening or Lagging, when the history is recent.
 window.dlWeak=s=>{load();const h=AN?age(AN.asOf):null,q=AN&&AN.stocks[s]?quad[AN.stocks[s].sector]:null;return h!=null&&h<=7&&(q==="Weakening"||q==="Lagging")};
 // How the built-in rules did in testing, and whether live paper trades match history.
 let RV=null,LC=null,rv=false;
 const loadTests=()=>{if(rv||typeof fetch!=="function")return;rv=true;const g=u=>fetch(u,{cache:"no-cache"}).then(r=>r.ok?r.json():null).catch(()=>null);Promise.all([g("rule-verdicts.json"),g("live-compare.json")]).then(([a,b])=>{RV=a;LC=b;render()})};
 const tests=()=>{if(!RV||!RV.rules)return"";const R=Object.values(RV.rules),bad=R.filter(r=>/^Failed/.test(r.verdict)).length;
  return `<details class="card"><summary><b class="${bad?"wn":""}">Autopilot rules: ${bad} of ${R.length} failed testing</b></summary>${R.map(r=>`<p><b>${esc(r.name)}</b><br><span class="k">${esc(r.verdict)}</span></p>`).join("")}<p class="d">Do not put real money behind a failed rule.</p>${LC&&LC.rows?`<p><b>Live paper trades against history</b></p>${LC.rows.map(x=>`<p class="k">${esc(x.sym)} (${esc(x.rule)}${x.inConfig?"":", no longer in your settings"}): ${esc(x.result)}</p>`).join("")}`:""}</details>`};
 // Today: at most five actions for your holdings, with the age of the data behind them.
 const today=()=>{const L=H.map(h=>[h.s,call(h.s)]).filter(([,c])=>c&&c.q>0).sort((a,b)=>(a[1].act==="TOP UP")-(b[1].act==="TOP UP")||b[1].q*b[1].price-a[1].q*a[1].price);
  const p=age(D.updated),h=AN?age(AN.asOf):null,old=(p!=null&&p>4)||(h!=null&&h>7);
  return `<div class="card" id="dltoday"><h3>Today</h3><p class="${old?"wn":"d"}">Prices: ${p==null?"date unknown":p+" days old"}. Sector history: ${h==null?"loading":h+" days old"}.${old?" Run the data workflows before acting.":""}</p>${[...new Map(L.map(x=>[x[0],x])).values()].slice(0,5).map(([s,c])=>line(s,c)).join("")||"<p class='d'>No buy or sell action for your holdings.</p>"}</div>`};
 const r0=render;render=function(){r0();try{if(tab==="Portfolio"&&H.length&&$("app")){load();loadTests();$("app").insertAdjacentHTML("afterbegin",today()+tests())}}catch(e){console.error("Today:",e)}};
 // Older engines keep their extra detail but take the action and quantity from here.
 const adv=advise;advise=(h,s,t)=>{const r=adv(h,s,t),c=call(h.s);return c?{...r,act:c.act,q:c.q,at:c.price,why:c.why}:r};
 const lt=ltPlan;ltPlan=()=>{const P=lt();if(P)for(const x of P.L){const c=call(x.h.s);if(c){x.act={"TOP UP":"ADD",REVIEW:"HOLD"}[c.act]||c.act;x.q=c.q;x.why=[c.why];x.how=c.why;x.at=c.price;x.first=c.q}}return P};
 const ver=verdict;verdict=x=>{const r=ver(x),c=call(x.h.s);return c?[c.act+(c.q?" "+c.q:""),c.why,r[2]]:r};
 // "Add to basket" buttons: the order goes to the basket (basket.js), where it is checked and exported for your broker. Nothing is placed from here.
 window.dlBk=el=>{const d=el.dataset;if(window.DLBasket){DLBasket.add({sym:d.s,side:d.side,qty:+d.q,price:+d.px,type:"LIMIT",src:"Portfolio call: "+d.act,why:d.why});el.textContent="In basket ✓";el.disabled=true}};
 const bk=(s,side,q,px,act,why)=>q>0&&px>0&&window.DLBasket?` <button class="chip" data-s="${esc(s)}" data-side="${side}" data-q="${q}" data-px="${(+px).toFixed(2)}" data-act="${esc(act)}" data-why="${esc(String(why||"").slice(0,160))}" onclick="dlBk(this)">＋ Basket</button>`:"";
 // A stop for a share you hold, at the exit level the analysis already computes. It goes to the basket as a stop order; for a stop that lasts, export it as a GTT list.
 window.dlStop=el=>{const d=el.dataset;if(window.DLBasket){DLBasket.add({sym:d.s,side:"SELL",qty:+d.q,type:"SL",trigger:+d.t,price:+d.t*0.99,src:"Stop for a holding"});el.textContent="Stop in basket ✓";el.disabled=true}};
 const stp=(s,c)=>c.stop>0&&c.held>0&&c.price>0&&c.stop<c.price&&window.DLBasket?` <button class="chip" data-s="${esc(s)}" data-q="${c.held}" data-t="${(+c.stop).toFixed(2)}" onclick="dlStop(this)" title="Exit level ₹${(+c.stop).toFixed(2)}">＋ Stop ₹${Math.round(c.stop)}</button>`:"";
 const line=(s,c)=>`<p><b data-s="${esc(s)}" onclick="openStock(this.dataset.s)" style="cursor:pointer;text-decoration:underline dotted">${esc(s)}</b> <span class="tag ${c.act==="TOP UP"?"s":c.act==="HOLD"?"":"b"}">${c.act}${c.q?" "+c.q+" · about ₹"+Math.round(c.q*c.price).toLocaleString("en-IN"):""}</span><br><span class="k">${esc(c.why)}</span>${bk(s,c.act==="TOP UP"?"BUY":"SELL",c.q,c.price,c.act,c.why)}${stp(s,c)}</p>`;
 function falls(rows){
  let lots={};try{lots=dlTax.ledger(JSON.parse(localStorage.getItem("dl_trades"))||[]).openLots}catch(e){}
  const hit=[],none=[];
  for(const [s] of rows){if(/^(GOLDBEES|GOLDCASE|GOLDETF|GOLDIETF|GOLDSHARE|AXISGOLD|HDFCGOLD|KOTAKGOLD|SBIGETS|AONEGOLD|LICMFGOLD|SETFGOLD|BSLGOLDETF|IVZINGOLD|GOLD1|QGOLDHALF|SILVERBEES|SILVERCASE|SILVERIETF|SILVERETF|AONESILVER|SILVER1)$|^SGB/.test(s))continue;const l=lots[s];if(!l||!l.length){none.push(s);continue}
   const f=window.dlFall&&dlFall(s,Math.min(...l.map(x=>x.d)));if(f&&f.off>=25)hit.push(`<p><b>${esc(s)}</b>: ${f.off.toFixed(0)}% below its highest close since you bought. Review it.</p>`)}
  return`<h4>25% fall warnings (${hit.length})</h4>${hit.join("")||'<p class="k">None found so far.</p>'}${none.length?`<p class="k">Not checked, no purchase date (import your tradebook): ${none.map(esc).join(", ")}</p>`:""}`;
 }
 function card(){
  const b=B();if(!b||!b.L.length)return`<h3>Your portfolio calls</h3><p class="d">${b&&!b.pending?"No data for your holdings right now.":"Analysing your holdings…"}</p>`;
  const rows=b.L.map(x=>[x.h.s,call(x.h.s)]),of=a=>rows.filter(r=>r[1].act===a);
  let fresh=[];try{fresh=mxInternals.planner(b).out.filter(o=>o.tag!=="top up")}catch(e){console.error(e)}
  const group=(a,t)=>`<h4>${t} (${of(a).length})</h4>${of(a).map(r=>line(...r)).join("")||'<p class="k">None today.</p>'}`;
  const st=window.dlGuardStatus?dlGuardStatus():"";
  const chip=(t,n,cl)=>`<span class="tag ${n?cl:""}" style="margin:0 6px 6px 0;display:inline-block">${t} ${n}</span>`;
  return`<h3>Your portfolio calls</h3><div>${chip("Top up",of("TOP UP").length,"s")}${chip("Trim",of("TRIM").length,"b")}${chip("Exit",of("EXIT").length,"b")}${chip("Hold",of("HOLD").length+of("REVIEW").length,"")}</div>${st?`<p class="wn">${esc(st)}</p>`:""}${group("TOP UP","Top up")}${group("TRIM","Trim")}${group("EXIT","Exit")}${falls(rows)}${window.dlCallScore?dlCallScore.summary():""}<h4>Add new (${fresh.length})</h4>${fresh.map(o=>`<p><b>${esc(o.sym)}</b>: buy ${o.q}${bk(o.sym,"BUY",o.q,o.q?o.amt/o.q:0,"Add new","New stock from the money planner")}</p>`).join("")||'<p class="k">None. Enter new money in My Analysis → Money planner to size new stocks.</p>'}
  <details><summary>Hold and review (${of("HOLD").length+of("REVIEW").length})</summary>${[...of("REVIEW"),...of("HOLD")].map(r=>line(...r)).join("")}</details>${b.missing.length?`<p class="wn">No call yet for: ${b.missing.map(esc).join(", ")}</p>`:""}`;
 }
 const TABSHOW=["Pulse","Portfolio","My Analysis","Today","Risk desk","My plan","Performance"];
 const OLD=/^(Your next steps|Rebalance guide|Your action plan)/;
 let last="";
 function paint(){
  const app=$("app");if(!app)return;
  app.querySelectorAll(".card>h3").forEach(h=>{if(OLD.test(h.textContent))h.parentNode.hidden=true});
  let e=$("dlcalls");
  if(!H.length||!TABSHOW.includes(tab)){e?.remove();last="";return}
  const t=card();if(!e){e=document.createElement("div");e.id="dlcalls";e.className="card";e.style.cssText="max-width:1068px;margin:6px auto 12px;width:calc(100% - 32px);box-sizing:border-box";app.before(e);last=""}
  if(t!==last){const open=e.querySelector("details")?.open;e.innerHTML=last=t;if(open)e.querySelector("details").open=true}
  const sp=document.querySelector("#sp .spin"),c=sp&&call(SP.sym);
  if(c&&!$("dlone"))sp.insertAdjacentHTML("afterbegin",`<div class="card" id="dlone">${line(SP.sym,c)}</div>`);
 }
 setInterval(paint,1000);
})();
