// The backtest's buy guards, applied to live calls. dlGuard(sym, price) returns the reason a buy is blocked, or "".
(()=>{
 let dd=null,below=false,nifty=false;
 async function load(){
  try{const r=await fetch("/dd.bin?"+Math.floor(Date.now()/36e5));
   dd=JSON.parse(await new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).text())}catch(e){console.error(e)}
  try{const x=await (await fetch("/api/nifty")).json(),c=x.c.filter(v=>v>0).slice(-200);
   if(c.length===200){below=c[199]<c.reduce((a,v)=>a+v,0)/200;nifty=true}}catch(e){console.error(e)}
 }
 window.dlGuard=(sym,price)=>{
  if(below)return"Nifty is below its 200-day average, so no new buying";
  if(price>0&&price<20)return"Price is under ₹20";
  const row=dd&&dd.rows[sym],tov=row&&row[dd.cols.indexOf("tov")];
  if(tov!=null&&tov<5)return"Trades only about ₹"+tov+" crore a day (needs ₹5 crore)";
  return"";
 };
 window.dlGuardStatus=()=>!dd||!nifty?"Buy checks are not fully loaded, so check liquidity and the Nifty trend yourself.":below?"New buying is paused: the Nifty is below its 200-day average.":"";
 window.dlSteady=sym=>{const row=dd&&dd.rows[sym],v=row&&row[dd.cols.indexOf("sm")];return v??-1e9};
 // Fall from the highest close since the oldest share still held was bought. A warning, not a sell order.
 const seen={};
 window.dlFall=(sym,since)=>{
  const k=sym+since;
  if(!(k in seen)){seen[k]=null;fetch("/api/series/"+encodeURIComponent(sym)).then(r=>r.ok?r.json():null).then(x=>{
   const c=x?x.c.filter((v,i)=>x.t[i]*1000>=since):[];
   if(c.length)seen[k]={off:(1-c[c.length-1]/Math.max(...c))*100};else delete seen[k]}).catch(()=>{delete seen[k]})}
  return seen[k];
 };
 // "Your next step" and "My plan" take their action from the shared portfolio call, so they cannot disagree.
 window.dlShared=r=>{
  if(r.h){
   const c=window.dlCall&&dlCall(r.sym);
   if(!c)return{...r,act:"HOLD: call not ready",cls:"wn",why:"The portfolio call for this holding is still being worked out."};
   const act={"TOP UP":"ADD"+(c.q?" "+c.q:""),TRIM:"TRIM"+(c.q?": sell "+c.q:""),EXIT:"EXIT"+(c.q?": sell "+c.q:"")}[c.act]||c.act;
   return{...r,act,why:c.why,cls:c.act==="TOP UP"?"up":c.act==="EXIT"?"dn":c.act==="HOLD"?"":"wn"};
  }
  const g=r.act.startsWith("BUY")&&dlGuard(r.sym,r.p);
  return g?{...r,act:"WAIT",cls:"wn",why:"Not a buy now: "+g+"."}:r;
 };
 load();
})();
