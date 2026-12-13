// One source for every holding call: the My Analysis engine (mxInternals.build).
(()=>{
 let memo=null,at=0;
 const B=()=>{if(Date.now()-at>2000){at=Date.now();try{memo=H.length?mxInternals.build():null}catch(e){console.error(e);memo=null}}return memo};
 const name=a=>a==="REDUCE"?"TRIM":a;
 const call=s=>{const x=B()?.L.find(x=>x.h.s===s);return x?{act:name(x.act),q:x.q||0,why:x.why,price:x.s.price}:null};
 window.dlCall=call;
 // Older engines keep their extra detail but take the action and quantity from here.
 const adv=advise;advise=(h,s,t)=>{const r=adv(h,s,t),c=call(h.s);return c?{...r,act:c.act,q:c.q,at:c.price,why:c.why}:r};
 const lt=ltPlan;ltPlan=()=>{const P=lt();if(P)for(const x of P.L){const c=call(x.h.s);if(c){x.act={"TOP UP":"ADD",REVIEW:"HOLD"}[c.act]||c.act;x.q=c.q;x.why=[c.why];x.how=c.why;x.at=c.price;x.first=c.q}}return P};
 const ver=verdict;verdict=x=>{const r=ver(x),c=call(x.h.s);return c?[c.act+(c.q?" "+c.q:""),c.why,r[2]]:r};
 const line=(s,c)=>`<p><b>${esc(s)}</b> <span class="tag ${c.act==="TOP UP"?"s":c.act==="HOLD"?"":"b"}">${c.act}${c.q?" "+c.q+" · about ₹"+Math.round(c.q*c.price).toLocaleString("en-IN"):""}</span><br><span class="k">${esc(c.why)}</span></p>`;
 function card(){
  const b=B();if(!b||!b.L.length)return`<h3>Your portfolio calls</h3><p class="d">${b&&!b.pending?"No data for your holdings right now.":"Analysing your holdings…"}</p>`;
  const rows=b.L.map(x=>[x.h.s,call(x.h.s)]),of=a=>rows.filter(r=>r[1].act===a);
  let fresh=[];try{fresh=mxInternals.planner(b).out.filter(o=>o.tag!=="top up")}catch(e){console.error(e)}
  const group=(a,t)=>`<h4>${t} (${of(a).length})</h4>${of(a).map(r=>line(...r)).join("")||'<p class="k">None today.</p>'}`;
  return`<h3>Your portfolio calls</h3>${group("TOP UP","Top up")}${group("TRIM","Trim")}${group("EXIT","Exit")}<h4>Add new (${fresh.length})</h4>${fresh.map(o=>`<p><b>${esc(o.sym)}</b>: buy ${o.q}</p>`).join("")||'<p class="k">None. Enter new money in My Analysis → Money planner to size new stocks.</p>'}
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
  const t=card();if(!e){e=document.createElement("div");e.id="dlcalls";e.className="card";app.before(e);last=""}
  if(t!==last){const open=e.querySelector("details")?.open;e.innerHTML=last=t;if(open)e.querySelector("details").open=true}
  const sp=document.querySelector("#sp .spin"),c=sp&&call(SP.sym);
  if(c&&!$("dlone"))sp.insertAdjacentHTML("afterbegin",`<div class="card" id="dlone">${line(SP.sym,c)}</div>`);
 }
 setInterval(paint,1000);
})();
