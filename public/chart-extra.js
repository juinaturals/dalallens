// Extra indicators and drawing geometry for chart.html. Pure functions, no network.
(function(){
const avg=(a,n)=>a.map((_,i)=>{const w=a.slice(i-n+1,i+1);return i<n-1||w.includes(null)?null:w.reduce((s,x)=>s+x,0)/n});
const hi=(b,i,n)=>Math.max(...b.slice(i-n+1,i+1).map(x=>x.high));
const lo=(b,i,n)=>Math.min(...b.slice(i-n+1,i+1).map(x=>x.low));
const tr=(b,i)=>{const x=b[i],p=i?b[i-1].close:x.close;return Math.max(x.high-x.low,Math.abs(x.high-p),Math.abs(x.low-p))};
// Wilder smoothing: simple average of the first n values, then (prev*(n-1)+x)/n.
function wilder(a,n){let s=0,c=0,v=null;return a.map(x=>{if(x==null)return null;if(c<n){s+=x;return ++c===n?(v=s/n):null}return v=(v*(n-1)+x)/n})}
const atr=(b,n=14)=>wilder(b.map((_,i)=>tr(b,i)),n);
function adx(b,n=14){
 const move=s=>b.map((x,i)=>{if(!i)return null;const u=x.high-b[i-1].high,d=b[i-1].low-x.low;return s>0?(u>d&&u>0?u:0):(d>u&&d>0?d:0)});
 const t=wilder(b.map((_,i)=>i?tr(b,i):null),n),di=s=>wilder(move(s),n).map((v,i)=>v==null?null:t[i]?100*v/t[i]:0);
 const p=di(1),m=di(-1),dx=p.map((v,i)=>v==null?null:v+m[i]?100*Math.abs(v-m[i])/(v+m[i]):0);
 return{plus:p,minus:m,adx:wilder(dx,n)};
}
function stoch(b,n=14){
 const raw=b.map((x,i)=>{if(i<n-1)return null;const h=hi(b,i,n),l=lo(b,i,n);return h===l?50:100*(x.close-l)/(h-l)});
 const k=avg(raw,3);return{k,d:avg(k,3)};
}
// Returns ready {time,value} lists. Spans are plotted 26 bars ahead, the lagging line 26 behind.
function ichimoku(b,daily){
 const mid=n=>b.map((_,i)=>i<n-1?null:(hi(b,i,n)+lo(b,i,n))/2),ten=mid(9),kij=mid(26),sb=mid(52);
 const time=b.map(x=>x.time),step=b.length>1?b.at(-1).time-b.at(-2).time:86400;
 for(let i=0,t=time.at(-1);i<26;i++){t+=daily?86400:step;while(daily&&[0,6].includes(new Date(t*1000).getUTCDay()))t+=86400;time.push(t)}
 const line=(a,shift=0)=>a.map((v,i)=>({time:time[i+shift],value:v})).filter(x=>x.value!=null&&x.time!=null);
 return{ten:line(ten),kij:line(kij),a:line(ten.map((v,i)=>v==null||kij[i]==null?null:(v+kij[i])/2),26),b:line(sb,26),lag:line(b.map(x=>x.close),-26)};
}
// Rectangle "b", ray "y", parallel channel "c".
// Full volume-by-price histogram drawn over the chart for the bars on screen, with point of control and 70% value area.
function profile(ch,box,main,B){
 box.querySelectorAll(".vp").forEach(x=>x.remove());
 if(getComputedStyle(box).position==="static")box.style.position="relative";
 const cv=document.createElement("canvas");cv.className="vp";cv.style.cssText="position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:2";box.append(cv);
 let sig="";
 const paint=()=>{
  const w=cv.clientWidth,h=cv.clientHeight,r=ch.timeScale().getVisibleLogicalRange();if(!r||!w)return;
  const a=Math.max(0,Math.floor(r.from)),z=Math.min(B.length-1,Math.ceil(r.to)),v=B.slice(a,z+1);if(!v.length)return;
  const lo=Math.min(...v.map(x=>x.low)),hi=Math.max(...v.map(x=>x.high)),N=48,st=(hi-lo)/N||1,vol=Array(N).fill(0);
  v.forEach(x=>{const i0=Math.max(0,Math.floor((x.low-lo)/st)),i1=Math.min(N-1,Math.floor((x.high-lo)/st));for(let i=i0;i<=i1;i++)vol[i]+=(x.volume||0)/(i1-i0+1)});
  const mx=Math.max(...vol);if(!(mx>0))return;
  const key=[a,z,main.priceToCoordinate(lo),main.priceToCoordinate(hi),w,h].join();if(key===sig)return;sig=key;
  const d=devicePixelRatio||1;cv.width=w*d;cv.height=h*d;const c=cv.getContext("2d");c.scale(d,d);
  const poc=vol.indexOf(mx),tot=vol.reduce((s,x)=>s+x,0);let l=poc,u=poc,acc=vol[poc];
  while(acc<.7*tot&&(l>0||u<N-1)){const dn=l>0?vol[l-1]:-1,up=u<N-1?vol[u+1]:-1;if(up>=dn){acc+=vol[++u]}else{acc+=vol[--l]}}
  let rw=0;try{rw=ch.priceScale("right").width()}catch(e){}
  vol.forEach((q,i)=>{const y=main.priceToCoordinate(lo+(i+.5)*st),y2=main.priceToCoordinate(lo+(i+1)*st),y1=main.priceToCoordinate(lo+i*st);if(y==null)return;
   const bh=Math.max(1,Math.abs((y2??y)-(y1??y))-1),bw=w*.28*q/mx;
   c.fillStyle=i===poc?"#f59e0bcc":i>=l&&i<=u?"#38bdf866":"#94a3b844";c.fillRect(w-rw-bw,y-bh/2,bw,bh)});
 };
 const loop=()=>{if(!cv.isConnected)return;paint();requestAnimationFrame(loop)};loop();
}
// Three-line-break blocks: a new line only when the close extends the trend or breaks the last three lines.
function lineBreak(b){const L=[];b.forEach(x=>{const t=L.at(-1);if(!t){L.push({time:x.time,open:x.open,close:x.close,high:Math.max(x.open,x.close),low:Math.min(x.open,x.close)});return}
 const up=t.close>=t.open,l3=L.slice(-3),hi=Math.max(...l3.map(y=>Math.max(y.open,y.close))),lo=Math.min(...l3.map(y=>Math.min(y.open,y.close)));let n=null;
 if(up&&x.close>t.close||!up&&x.close<t.close)n={open:t.close,close:x.close};else if(up&&x.close<lo||!up&&x.close>hi)n={open:t.open,close:x.close};
 if(n)L.push({time:x.time,...n,high:Math.max(n.open,n.close),low:Math.min(n.open,n.close)})});return L}
// Kagi: line joins reversal points; green after a break above the last peak, red after a break below the last trough.
function kagi(B,pct=.04){let dir=0,cur=B[0].close,yang=true,top=null,bot=null;const P=[{v:cur,y:yang}];
 const push=(c,d)=>{dir=d;cur=c;P.push({v:c,y:yang})},ext=c=>{cur=c;if(dir>0&&top!=null&&c>top)yang=true;if(dir<0&&bot!=null&&c<bot)yang=false;P[P.length-1]={v:c,y:yang}};
 for(const{close:c}of B){
  if(!dir){if(c>=cur*(1+pct))push(c,1);else if(c<=cur*(1-pct))push(c,-1)}
  else if(dir>0){if(c>cur)ext(c);else if(c<=cur*(1-pct)){top=cur;if(bot!=null&&c<bot)yang=false;push(c,-1)}}
  else{if(c<cur)ext(c);else if(c>=cur*(1+pct)){bot=cur;if(top!=null&&c>top)yang=true;push(c,1)}}}
 return P.map((p,i)=>({time:86400*(i+1),value:p.v,color:p.y?"#22c55e":"#ef4444"}))}
// Point and figure: 1% boxes, three-box reversal, on closing prices. X and O glyphs are drawn on a canvas over the chart.
function pnf(ch,box,B,rev=3){
 const bs=Math.max(B.at(-1).close*.01,1e-6),f=x=>Math.floor(x/bs+1e-9)*bs,C=[];let col=null;
 B.forEach(x=>{const c=x.close;
  if(!col){col={up:null,lo:f(c),hi:f(c)};C.push(col);return}
  if(col.up===null){if(c>=col.hi+bs){col.up=true;col.hi=f(c)}else if(c<=col.lo-bs){col.up=false;col.lo=f(c)}return}
  if(col.up){if(c>=col.hi+bs)col.hi=f(c);else if(c<=col.hi-rev*bs)C.push(col={up:false,hi:col.hi-bs,lo:f(c)})}
  else{if(c<=col.lo-bs)col.lo=f(c);else if(c>=col.lo+rev*bs)C.push(col={up:true,lo:col.lo+bs,hi:f(c)})}});
 const s=ch.addCandlestickSeries({upColor:"rgba(0,0,0,0)",downColor:"rgba(0,0,0,0)",borderVisible:false,wickVisible:false,priceLineVisible:false,lastValueVisible:false});
 s.setData(C.map((c,k)=>({time:86400*(k+1),open:c.lo,high:c.hi+bs,low:c.lo,close:c.hi})));
 if(getComputedStyle(box).position==="static")box.style.position="relative";
 const cv=document.createElement("canvas");cv.className="vp";cv.style.cssText="position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:2";box.append(cv);
 const loop=()=>{if(!cv.isConnected)return;const w=cv.clientWidth,h=cv.clientHeight,d=devicePixelRatio||1;
  if(cv.width!==w*d||cv.height!==h*d){cv.width=w*d;cv.height=h*d}
  const c=cv.getContext("2d");c.setTransform(d,0,0,d,0,0);c.clearRect(0,0,w,h);c.textAlign="center";c.textBaseline="middle";
  C.forEach((k,i)=>{const x=ch.timeScale().timeToCoordinate(86400*(i+1));if(x==null||x<-20||x>w+20)return;
   for(let p=k.lo;p<=k.hi+bs/2;p+=bs){const y1=s.priceToCoordinate(p),y2=s.priceToCoordinate(p+bs);if(y1==null||y2==null)continue;
    const sz=Math.min(Math.abs(y1-y2)*.95,18);c.font=`bold ${sz}px system-ui`;c.fillStyle=k.up===false?"#ef4444":"#22c55e";c.fillText(k.up===false?"O":"X",x,(y1+y2)/2)}});
  requestAnimationFrame(loop)};loop();return s}
function drawShape(ch,B,m){
 const at=t=>B.findIndex(x=>x.time>=t),o={priceLineVisible:false,lastValueVisible:false,crosshairMarkerVisible:false};
 const [a,b,c]=m.p,i=at(a.time);let j=at(b.time);
 if(i<0)return;if(j<0)j=B.length-1;
 if(m.k==="w"&&c){ // Andrews pitchfork
  const k=at(c.time);if(k<0||j<=i||k<=i)return;const sl=((b.value+c.value)/2-a.value)/((j+k)/2-i),end=B.length-1;
  [[i,a.value,"#f59e0b"],[j,b.value,"#34d399"],[k,c.value,"#34d399"]].forEach(([s,v,col])=>ch.addLineSeries({...o,color:col,lineWidth:1}).setData(B.slice(s,end+1).map((x,q)=>({time:x.time,value:v+sl*q}))));return}
 if(m.k==="p"&&c){ // long/short position: entry, stop, target; works in either direction
  const e=a.value,seg=B.slice(i,Math.min(B.length-1,i+30)+1),rr=Math.abs(c.value-e)/(Math.abs(e-b.value)||1);
  const zone=(price,col,title,entry)=>{const f=col+"33",s=ch.addBaselineSeries({...o,baseValue:{type:"price",price:e},lineWidth:1,topLineColor:col,bottomLineColor:col,topFillColor1:f,topFillColor2:f,bottomFillColor1:f,bottomFillColor2:f});
   s.setData(seg.map(x=>({time:x.time,value:price})));s.createPriceLine({price,title,color:col,lineWidth:1,axisLabelVisible:true});
   if(entry)s.createPriceLine({price:e,title:"Entry",color:"#94a3b8",lineWidth:1,lineStyle:2,axisLabelVisible:true})};
  zone(c.value,"#22c55e","Target  R:R 1:"+rr.toFixed(1),true);zone(b.value,"#ef4444","Stop");return;
 }
 if(m.k==="b"){
  const top=Math.max(a.value,b.value),bot=Math.min(a.value,b.value),fill="#38bdf833";
  ch.addBaselineSeries({...o,baseValue:{type:"price",price:bot},lineWidth:2,topLineColor:"#38bdf8",topFillColor1:fill,topFillColor2:fill})
   .setData(B.slice(i,j+1).map(x=>({time:x.time,value:top})));
  return;
 }
 if(j<=i)return;
 const slope=(b.value-a.value)/(j-i),end=B.length-1;
 const line=off=>ch.addLineSeries({...o,color:"#34d399",lineWidth:2}).setData(B.slice(i,end+1).map((x,k)=>({time:x.time,value:a.value+off+slope*k})));
 line(0);
 if(m.k==="c"&&c){const k=at(c.time);if(k>=0)line(c.value-(a.value+slope*(k-i)))}
}
window.DLExtra={atr,adx,stoch,ichimoku,drawShape,profile,lineBreak,kagi,pnf};
})();
