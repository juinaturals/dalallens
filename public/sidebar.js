// Left sidebar: icon rail that expands into layered groups. Replaces the bottom bar and floating buttons.
(function(){
const T=(t,i)=>({t,i}),L=(u,n,i)=>({u,n,i});
const G=[["Home",[T("Pulse","📊")]],
["Portfolio",[T("Portfolio","💼"),T("My Analysis","🧠"),T("Alerts","🔔"),T("Builder","🏗️")]],
["Markets",[T("Stocks","📈"),T("Ideas","🎯"),T("Reversals","🔄"),T("Screener","🔎"),T("Signals","⚡"),T("Sectors","🧩"),T("All NSE","🗂️"),T("Company","🏢"),T("Upcoming","📅"),T("Compare","⚖️")]],
["News",[T("News","📰"),T("News Impact","🛰️")]],
["Charts and trading",[T("Charts","🕯️"),L("chart.html","Chart any stock","📉"),L("trade.html","Paper trading","🎮"),L("patternreview.html","Pattern review","✅"),L("patterns.html","Pattern scanner","🔍"),L("risk.html","Portfolio risk","🛡️")]]];
const ls0=(k,d)=>{try{return localStorage.getItem(k)??d}catch(e){return d}},ss=(k,v)=>{try{localStorage.setItem(k,v)}catch(e){}};
const wide=()=>matchMedia("(min-width:900px)").matches;
const shut=new Set((ls0("dl_sbshut","")||"").split("|").filter(Boolean)),badge={};
const css=document.createElement("style");css.textContent=`
nav#nav,a[href$=".html"][style*="fixed"],button[onclick*="trade.html"][style*="fixed"]{display:none!important}
body{padding-left:54px}body.sbo{padding-left:220px}
#sb{position:fixed;left:0;top:0;bottom:0;width:54px;z-index:35;background:var(--card);border-right:1px solid var(--bd);overflow:hidden auto;padding:6px 0 calc(12px + env(safe-area-inset-bottom));transition:width .18s}
body.sbo #sb{width:220px}
#sb button,#sb a{display:flex;align-items:center;gap:12px;width:100%;padding:10px 17px;border:0;background:none;color:var(--tx);font:inherit;font-size:14px;text-align:left;text-decoration:none;white-space:nowrap;cursor:pointer;position:relative;border-radius:0}
#sb .i{width:20px;text-align:center;flex:none;font-size:17px}#sb .l{display:none}body.sbo #sb .l{display:inline}
#sb .sgh{display:none;font-size:11px;text-transform:uppercase;letter-spacing:.6px;opacity:.65;padding:12px 17px 4px}
body.sbo #sb .sgh{display:flex;justify-content:space-between}body.sbo #sb .sg.shut .si{display:none}
#sb .on{background:color-mix(in srgb,var(--ac) 15%,transparent);box-shadow:inset 3px 0 var(--ac);font-weight:600}
#sb .bd{position:absolute;left:30px;top:5px;min-width:16px;height:16px;border-radius:8px;background:var(--dn,#d33);color:#fff;font-size:10px;line-height:16px;text-align:center;padding:0 4px}
#sb hr{border:0;border-top:1px solid var(--bd);margin:4px 10px}
#sbs{display:none}
@media(max-width:899px){body.sbo{padding-left:54px}body.sbo #sbs{display:block;position:fixed;inset:0;z-index:34;background:#0006}main{padding-bottom:16px!important}#toasts{bottom:18px!important;left:70px!important}}`;
document.head.append(css);
const sb=document.createElement("aside");sb.id="sb";sb.setAttribute("aria-label","Main menu");
const scrim=document.createElement("div");scrim.id="sbs";scrim.onclick=()=>set(false);
document.body.append(sb,scrim);
function set(v){document.body.classList.toggle("sbo",v);ss("dl_sb",v?"1":"0");const b=sb.querySelector(".tg");if(b)b.setAttribute("aria-expanded",v)}
const open=()=>document.body.classList.contains("sbo");
function build(){
 sb.innerHTML=`<button class="tg" aria-label="Expand or collapse menu" aria-expanded="${open()}"><span class="i">☰</span><span class="l"><b>Menu</b></span></button><hr>`+
 G.map(([n,it])=>`<div class="sg${shut.has(n)?" shut":""}"><div class="sgh" data-g="${n}" role="button" tabindex="0">${n}<span>${shut.has(n)?"▸":"▾"}</span></div><div class="si">`+
 it.map(x=>x.t?`<button data-t="${x.t}" title="${x.t}"><span class="i">${x.i}</span><span class="l">${x.t}</span><b class="bd" hidden></b></button>`
  :`<a href="${x.u}" title="${x.n}"><span class="i">${x.i}</span><span class="l">${x.n}</span></a>`).join("")+`</div></div>`).join("");
 sb.querySelector(".tg").onclick=()=>set(!open());
 sb.querySelectorAll(".sgh").forEach(h=>{const f=()=>{const n=h.dataset.g;shut.has(n)?shut.delete(n):shut.add(n);ss("dl_sbshut",[...shut].join("|"));build();paint()};h.onclick=f;h.onkeydown=e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();f()}}});
 sb.querySelectorAll("[data-t]").forEach(b=>b.onclick=()=>{go(b.dataset.t);if(!wide())set(false)});
}
function paint(){
 sb.querySelectorAll("[data-t]").forEach(b=>{const on=b.dataset.t===window.tab||b.dataset.t===(typeof tab!=="undefined"&&tab);b.classList.toggle("on",on);on?b.setAttribute("aria-current","page"):b.removeAttribute("aria-current");
  const n=badge[b.dataset.t],e=b.querySelector(".bd");e.hidden=!n;e.textContent=n>9?"9+":n||""})}
window.dlSbBadge=(t,n)=>{badge[t]=n;paint()};
build();set(ls0("dl_sb",wide()?"1":"0")==="1");paint();
const n0=nav;nav=function(){n0();paint()};
const g0=go;go=function(t){g0(t);paint()};
})();
