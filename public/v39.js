// v39: export the portfolio (with value, P&L, weight and day P&L) to CSV.
window.exportPort=()=>{
 const rows=H.map(h=>{const p=dlPx(h.s)||get(h.s)?.price||0;return{...h,p,v:h.q*p}});
 const cur=rows.reduce((t,r)=>t+r.v,0);
 const head=["Symbol","Qty","Avg","LTP","Value","PnL","PnL%","Weight%","DayPnL","BuyDate"];
 const lines=rows.map(r=>{const ch=chgOf(r.s);const cost=r.q*r.a,pl=r.v-cost;const day=ch==null||!r.p?"":(r.q*(r.p-r.p/(1+ch/100))).toFixed(2);
  return [r.s,r.q,r.a.toFixed(2),r.p.toFixed(2),r.v.toFixed(2),pl.toFixed(2),cost?(pl/cost*100).toFixed(2):"",cur?(r.v/cur*100).toFixed(2):"",day,r.d||""].join(",")});
 const blob=new Blob([[head.join(","),...lines].join("\n")],{type:"text/csv"});
 const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="dalallens-portfolio.csv";a.click();
};
