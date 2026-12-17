// Chart and candle pattern detection. Bars: {time,open,high,low,close}. Rule based; levels are pattern geometry, not forecasts.
(function(){
const max=a=>Math.max(...a),min=a=>Math.min(...a);
const at=(l,i)=>l[0].p+(l[1].p-l[0].p)*(i-l[0].i)/((l[1].i-l[0].i)||1);
function find(b,piv,n,atr){
 const out=[],c=b[n-1].close,i=n-1,Q=piv.filter(p=>p.conf<n);
 const add=(name,dir,shape,up,dn,h,stop)=>{
  if(dir===0){const brk=c>up?1:c<dn?-1:0;out.push({name,dir:brk,shape,confirmed:!!brk,trigger:brk<0?dn:up,target:brk<0?dn-h:up+h,stop:brk<0?up:dn,alt:brk?null:{trigger:dn,target:dn-h}});return}
  const t=dir>0?up:dn,target=t+dir*h;if((c-stop)*dir>0&&(target-c)*dir>0)out.push({name,dir,shape,trigger:t,target,stop,confirmed:(c-t)*dir>0})};
 const H=Q.filter(p=>p.t==="H").slice(-3),L=Q.filter(p=>p.t==="L").slice(-3);
 if(window.DLPatterns)for(const p of DLPatterns.patternsNow(Q,c)){if(p.endI<n-40)continue;const d=p.bias==="bull"?1:-1;add(DLPatterns.NAMES[p.type],d,[p.pivots],p.neck,p.neck,Math.abs(p.target-p.neck),p.stop)}
 for(const [X,Y,d,name] of [[H,L,-1,"Triple top"],[L,H,1,"Triple bottom"]])if(X.length===3&&Y.length>1&&max(X.map(x=>x.p))/min(X.map(x=>x.p))<1.03){
  const neck=d<0?min(Y.slice(-2).map(y=>y.p)):max(Y.slice(-2).map(y=>y.p)),ext=d<0?max(X.map(x=>x.p)):min(X.map(x=>x.p));add(name,d,[X],neck,neck,Math.abs(ext-neck),ext)}
 if(H.length>1&&L.length>1&&i-min([H.at(-1).i,L.at(-1).i])<60){
  const u=[H[0],H.at(-1)],l=[L[0],L.at(-1)],s=Math.min(u[0].i,l[0].i),move=x=>(x[1].p-x[0].p)/c,a=move(u),z=move(l),w0=at(u,s)-at(l,s),w=at(u,i)-at(l,i);
  if(w0>0&&w>0){const F=.025,fu=Math.abs(a)<F,fl=Math.abs(z)<F,conv=w<w0*.75;
   const k=fu&&fl?["Rectangle",0]:fu&&z>F?["Ascending triangle",1]:fl&&a<-F?["Descending triangle",-1]:a<-F&&z>F?["Symmetrical triangle",0]:a>F&&z>F?(conv?["Rising wedge",-1]:["Rising channel",1]):a<-F&&z<-F?(conv?["Falling wedge",1]:["Falling channel",-1]):null;
   if(k){const up=at(u,i),dn=at(l,i);add(k[0],k[1],[[u[0],{i,p:up}],[l[0],{i,p:dn}]],up,dn,w0,k[1]>0?dn:up)}}}
 for(let len=6;len<=15;len+=3){const s=n-len,p0=s-10;if(p0<0)break;const pole=b[s].close-b[p0].close,f=b.slice(s,n-1),hi=max(f.map(x=>x.high)),lo=min(f.map(x=>x.low));
  if(Math.abs(pole)>5*atr&&hi-lo<Math.abs(pole)*.5){const d=Math.sign(pole);add(d>0?"Bull flag":"Bear flag",d,[[{i:p0,p:b[p0].close},{i:s,p:b[s].close}],[{i:s,p:hi},{i,p:hi}],[{i:s,p:lo},{i,p:lo}]],hi,lo,Math.abs(pole),d>0?lo:hi);break}}
 if(n>60){const s=Math.max(0,n-150),z=b.slice(s,n),third=z.length/3|0;let li=0;for(let k=1;k<third;k++)if(z[k].high>z[li].high)li=k;
  let bi=li;for(let k=li;k<z.length-10;k++)if(z[k].low<z[bi].low)bi=k;let ri=bi;for(let k=bi;k<z.length-3;k++)if(z[k].high>z[ri].high)ri=k;
  const rim=z[li].high,depth=rim-z[bi].low,hl=min(z.slice(ri).map(x=>x.low));
  if(depth/rim>.12&&depth/rim<.4&&bi-li>10&&ri-bi>10&&Math.abs(z[ri].high/rim-1)<.05&&z[ri].high-hl<depth*.5)add("Cup and handle",1,[[{i:s+li,p:rim},{i:s+((li+bi)/2|0),p:rim-depth*.75},{i:s+bi,p:z[bi].low},{i:s+((bi+ri)/2|0),p:rim-depth*.75},{i:s+ri,p:z[ri].high}]],rim,rim,depth,hl)}
 return out;
}
function candles(b){
 const [a,p,x]=b.slice(-3),body=k=>Math.abs(k.close-k.open),rg=k=>k.high-k.low||1e-9,up=k=>k.close>k.open,r=[];if(!a||!x)return r;
 const top=x.high-Math.max(x.open,x.close),bot=Math.min(x.open,x.close)-x.low;
 if(body(x)<rg(x)*.1)r.push("Doji (indecision)");
 else if(bot>body(x)*2&&top<body(x))r.push("Hammer shape");else if(top>body(x)*2&&bot<body(x))r.push("Shooting star shape");
 else if(body(x)>rg(x)*.9)r.push(up(x)?"Bullish marubozu":"Bearish marubozu");
 if(up(x)!==up(p)&&body(x)>body(p)&&Math.max(x.open,x.close)>=Math.max(p.open,p.close)&&Math.min(x.open,x.close)<=Math.min(p.open,p.close))r.push(up(x)?"Bullish engulfing":"Bearish engulfing");
 if(body(p)<body(a)*.4&&up(a)!==up(x)&&(up(x)?x.close>(a.open+a.close)/2:x.close<(a.open+a.close)/2))r.push(up(x)?"Morning star":"Evening star");
 return r;
}
function analyse(b){
 const n=b.length;if(n<40||!window.DLPatterns)return null;
 const tr=b.slice(-60).map(k=>k.high-k.low),atr=tr.reduce((s,v)=>s+v,0)/tr.length;
 const piv=DLPatterns.zigzag(b.map(k=>k.high),b.map(k=>k.low),Math.max(.004,2*atr/b[n-1].close));
 const list=find(b,piv,n,atr),H=piv.filter(p=>p.t==="H").slice(-2),L=piv.filter(p=>p.t==="L").slice(-2);
 const trend=H.length<2||L.length<2?"Not enough swings":H[1].p>H[0].p&&L[1].p>L[0].p?"Uptrend: higher highs and higher lows":H[1].p<H[0].p&&L[1].p<L[0].p?"Downtrend: lower highs and lower lows":"Sideways or changing";
 // past record of each current pattern on this chart: target before stop within 40 bars
 for(const m of list){let hit=0,tot=0,skip=0;if(m.dir)for(let e=60;e<n-1;e+=2){if(e<skip)continue;const q=find(b,piv,e,atr).find(x=>x.name===m.name&&x.dir===m.dir&&x.confirmed);if(!q)continue;
   for(let k=e;k<Math.min(n,e+40);k++){const bad=m.dir>0?b[k].low<=q.stop:b[k].high>=q.stop,good=m.dir>0?b[k].high>=q.target:b[k].low<=q.target;if(bad||good||k===e+39){tot++;if(good&&!bad)hit++;break}}skip=e+20}
  m.hist={hit,tot}}
 list.sort((x,y)=>y.confirmed-x.confirmed);
 return{trend,list:list.filter((x,i)=>list.findIndex(y=>y.name===x.name)===i),candles:candles(b)};
}
window.DLDetect={analyse};
})();
