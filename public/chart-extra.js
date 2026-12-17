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
function drawShape(ch,B,m){
 const at=t=>B.findIndex(x=>x.time>=t),o={priceLineVisible:false,lastValueVisible:false,crosshairMarkerVisible:false};
 const [a,b,c]=m.p,i=at(a.time);let j=at(b.time);
 if(i<0)return;if(j<0)j=B.length-1;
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
window.DLExtra={atr,adx,stoch,ichimoku,drawShape};
})();
