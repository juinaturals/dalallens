// Paper trading engine modelled on Zerodha Kite: MIS and CNC products, Market/Limit/SL/SL-M orders,
// positions, holdings, funds, charges and 3:20 pm auto square-off. Prices come from the caller. Estimates only.
(function(g){
const KEY="dl_paper2",LEV=5;
const fresh=(c=1000000)=>({v:2,start:c,cash:c,pos:{},hold:{},orders:[],trades:[],realised:0,charges:0,id:0});
const ist=now=>{const d=new Date(now+19800000);return{day:d.toISOString().slice(0,10),hm:d.getUTCHours()*60+d.getUTCMinutes(),wd:d.getUTCDay()}};
function charges(prod,side,q,p){const t=q*p,brokerage=prod==="CNC"?0:Math.min(20,t*.0003),stt=prod==="CNC"?t*.001:side==="SELL"?t*.00025:0,exchange=t*.0000297,sebi=t*1e-6,
 stamp=side==="BUY"?t*(prod==="CNC"?.00015:.00003):0,gst=.18*(brokerage+exchange+sebi);return{brokerage,stt,exchange,sebi,stamp,gst,total:brokerage+stt+exchange+sebi+stamp+gst}}
const margin=(prod,q,p)=>Math.abs(q)*p/(prod==="MIS"?LEV:1);
const used=a=>Object.values(a.pos).reduce((s,x)=>s+margin("MIS",x.q,x.avg),0);
function load(){let a=null;try{a=JSON.parse(localStorage.getItem(KEY))}catch(e){}
 if(!a){a=fresh();try{const o=JSON.parse(localStorage.getItem("dl_paper"));if(o&&o.cash!=null){a.start=o.start||a.start;a.cash=o.cash;a.realised=o.realised||0;
  for(const[s,p]of Object.entries(o.pos||{}))a.hold[s]={q:p.q,avg:p.avg,t:Date.now()}}}catch(e){}}
 const d=ist(Date.now()).day;for(const s in a.pos)if(!a.pos[s].q&&a.pos[s].d!==d)delete a.pos[s];return a}
const save=a=>{try{localStorage.setItem(KEY,JSON.stringify(a))}catch(e){}};
function fill(a,o,price,note){
 const sg=o.side==="BUY"?1:-1,c=charges(o.prod,o.side,o.q,price);let pl=0;
 if(o.prod==="CNC"){const h=a.hold[o.s]||{q:0,avg:0,t:Date.now()};
  if(sg>0){a.cash-=o.q*price;a.hold[o.s]={q:h.q+o.q,avg:(h.q*h.avg+o.q*price)/(h.q+o.q),t:h.t}}
  else{pl=(price-h.avg)*o.q;a.cash+=o.q*price;h.q-=o.q;if(h.q<=0)delete a.hold[o.s];else a.hold[o.s]=h}}
 else{const p=a.pos[o.s]||{s:o.s,prod:"MIS",q:0,avg:0,rl:0};let rem=o.q*sg;
  if(p.q&&Math.sign(p.q)!==sg){const cl=Math.min(Math.abs(p.q),o.q);pl=(price-p.avg)*cl*Math.sign(p.q);p.q+=sg*cl;rem-=sg*cl;if(!p.q){p.avg=0;p.sl=p.tg=0}}
  if(rem){p.avg=p.q?(p.q*p.avg+rem*price)/(p.q+rem):price;p.q+=rem;if(o.sl)p.sl=o.sl;if(o.tg)p.tg=o.tg}
  a.cash+=pl;p.rl+=pl;p.d=ist(Date.now()).day;a.pos[o.s]=p}
 a.cash-=c.total;a.realised+=pl;a.charges+=c.total;
 Object.assign(o,{status:"COMPLETE",avg:price,fillT:Date.now(),charges:c.total,note:note||""});
 a.trades.unshift({t:Date.now(),id:o.id,s:o.s,side:o.side,prod:o.prod,q:o.q,price,pl,charges:c.total,note:note||""});
}
// Tries to execute one open order at the last price. Returns true when it filled.
function exec(a,o,ltp){
 if(o.prod==="CNC"&&o.side==="SELL"&&(a.hold[o.s]?.q||0)<o.q){o.status="REJECTED";o.note="Not enough shares in Holdings";return false}
 if(o.type==="SL"||o.type==="SL-M"){if(!(o.side==="BUY"?ltp>=o.trigger:ltp<=o.trigger))return false;o.type=o.type==="SL-M"?"MARKET":"LIMIT"}
 let f=null;
 if(o.type==="MARKET")f=ltp;else if(o.side==="BUY"?ltp<=o.price:ltp>=o.price)f=o.side==="BUY"?Math.min(ltp,o.price):Math.max(ltp,o.price);
 if(f==null)return false;fill(a,o,f,o.note);return true}
function place(a,i,ltp){
 const q=+i.q,s=String(i.s||"").trim().toUpperCase(),prod=i.prod,side=i.side,type=i.type||"MARKET";
 if(!s)return{err:"Enter a stock symbol."};if(!Number.isInteger(q)||q<1)return{err:"Enter a whole quantity of 1 or more."};
 if(!(ltp>0))return{err:"No price available for "+s+" right now."};
 if((type==="LIMIT"||type==="SL")&&!(i.price>0))return{err:"Enter a limit price."};
 if((type==="SL"||type==="SL-M")&&!(i.trigger>0))return{err:"Enter a trigger price."};
 if(prod==="CNC"&&side==="SELL"&&(a.hold[s]?.q||0)<q)return{err:"You hold "+(a.hold[s]?.q||0)+" of "+s+" in Holdings. To sell without owning, use Intraday (MIS)."};
 const p=a.pos[s],reduces=prod==="MIS"&&p&&p.q&&Math.sign(p.q)!==(side==="BUY"?1:-1)&&q<=Math.abs(p.q);
 if(!(prod==="CNC"&&side==="SELL")&&!reduces){const px=type==="LIMIT"||type==="SL"?i.price:ltp,need=margin(prod,q,px)+(prod==="CNC"?charges(prod,side,q,px).total:0),have=a.cash-used(a);
  if(need>have)return{err:"Not enough margin. Needed ₹"+Math.round(need).toLocaleString("en-IN")+", available ₹"+Math.round(have).toLocaleString("en-IN")+"."}}
 const o={id:++a.id,t:Date.now(),s,side,prod,type,q,price:+i.price||0,trigger:+i.trigger||0,sl:prod==="MIS"?+i.sl||0:0,tg:prod==="MIS"?+i.tg||0:0,status:"OPEN",note:i.note||"",gtc:!!i.gtc};
 a.orders.unshift(o);exec(a,o,ltp);return{o}}
const cancel=(a,id)=>{const o=a.orders.find(x=>x.id===id&&x.status==="OPEN");if(o)o.status="CANCELLED";return!!o};
function exitPos(a,s,ltp,note){const p=a.pos[s];if(!p||!p.q)return;const o={id:++a.id,t:Date.now(),s,side:p.q>0?"SELL":"BUY",prod:"MIS",type:"MARKET",q:Math.abs(p.q),price:0,trigger:0,sl:0,tg:0,status:"OPEN"};a.orders.unshift(o);fill(a,o,ltp,note)}
// Call with fresh prices {SYM:price}. Returns messages for anything that happened.
function tick(a,prices,now=Date.now(),replay=false){
 const msg=[],t=ist(now),over=!replay&&t.wd>0&&t.wd<6&&t.hm>=15*60+20;
 for(const o of a.orders)if(o.status==="OPEN"&&prices[o.s]>0&&exec(a,o,prices[o.s]))msg.push(o.side+" "+o.q+" "+o.s+" executed at ₹"+o.avg.toFixed(2));
 for(const p of Object.values(a.pos)){const l=prices[p.s];if(!p.q||!(l>0))continue;
  const stale=!replay&&p.d&&p.d!==t.day,hit=p.q>0?(p.sl&&l<=p.sl?"Stop-loss":p.tg&&l>=p.tg?"Target":""):(p.sl&&l>=p.sl?"Stop-loss":p.tg&&l<=p.tg?"Target":"");
  if(hit||over||stale){exitPos(a,p.s,l,hit||"Auto square-off");msg.push(p.s+": "+(hit||"auto square-off")+" at ₹"+l.toFixed(2))}}
 if(over)a.orders.forEach(o=>{if(o.status==="OPEN"&&o.prod==="MIS")o.status="CANCELLED"});
 // Day orders expire: unfilled orders from an earlier session, and today's ones after the 3:20 pm cutoff. GTC orders stay open.
 if(!replay)a.orders.forEach(o=>{if(o.status!=="OPEN"||o.gtc)return;const od=ist(o.t);if(od.day!==t.day||(over&&od.hm<15*60+20))o.status="EXPIRED"});
 return msg}
function summary(a,Q){const L=s=>Q[s]?.price,P=s=>Q[s]?.prev;
 const pos=Object.values(a.pos).map(p=>{const l=L(p.s)??p.avg,un=p.q?(l-p.avg)*p.q:0;return{...p,ltp:l,un,pnl:un+p.rl,chg:P(p.s)&&p.q?(l/P(p.s)-1)*100:null}});
 const hold=Object.entries(a.hold).map(([s,h])=>{const l=L(s)??h.avg,pv=P(s)??l;return{s,...h,ltp:l,inv:h.q*h.avg,cur:h.q*l,pnl:h.q*(l-h.avg),day:h.q*(l-pv),pct:(l/h.avg-1)*100}});
 const sum=(r,k)=>r.reduce((s,x)=>s+x[k],0),un=sum(pos,"un"),mu=used(a),equity=a.cash+sum(hold,"cur")+un;
 return{pos,hold,posPnl:sum(pos,"pnl"),holdPnl:sum(hold,"pnl"),day:sum(pos,"pnl")+sum(hold,"day"),inv:sum(hold,"inv"),cur:sum(hold,"cur"),un,used:mu,avail:a.cash-mu,equity,total:equity-a.start}}
g.DLP2={fresh,load,save,place,cancel,exitPos,tick,summary,charges,margin,LEV};
})(globalThis);
