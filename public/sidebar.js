// Left sidebar: icon rail that expands into layered groups. Replaces the bottom bar and floating buttons.
(function(){
const T=(t,i)=>({t,i}),L=(u,n,i)=>({u,n,i});
const G=[["Home",[T("Pulse","📊"),T("Daily Brief","☀️"),T("Performance","📈"),T("Tools","🛠️"),L("backup.html","Backup and restore","💾")]],
["Portfolio",[T("Portfolio","💼"),T("My Analysis","🧠"),T("Plan","🧭"),T("My plan","📋"),T("Build plan","🧱"),T("Alerts","🔔"),T("Builder","🏗️"),T("Wealth","🏦"),T("Risk desk","🛡️"),T("Tax","🧾")]],
["Markets",[T("Stocks","📈"),T("Ideas","🎯"),T("Reversals","🔄"),T("Screener","🔎"),T("Signals","⚡"),T("Sectors","🧩"),T("All NSE","🗂️"),T("Company","🏢"),T("Upcoming","📅"),T("Compare","⚖️"),T("Smart money","🏛️"),T("Finder","🔍"),T("NSE Data","🗃️"),L("fo.html","F&O option chain","🧮"),T("Research","🔬"),L("evidence.html","Signal rules","⚖️"),L("factors.html","Factor lab","🧪")]],
["News",[T("News","📰"),T("News Impact","🛰️")]],
["Charts and trading",[T("Charts","🕯️"),L("chart.html","Chart any stock","📉"),L("paper.html","Paper trading terminal","🎮"),L("autopilot.html","Autopilot (top 20)","🤖"),L("watch.html","Accumulation and bottoming","🔭"),L("lab.html","Strategy Lab","🧪"),L("patternreview.html","Pattern review","✅"),L("patterns.html","Pattern scanner","🔍"),L("risk.html","Portfolio risk","🛡️"),L("trade.html","Trade ticket (paper)","🎫")]],
["System and checks",[L("check.html","Data checks","✅"),L("status.html","System status","🩺"),L("rules.html","Rules and conditions","📐"),L("gate.html","Buy-gate study","🚧"),L("tracker.html","Call tracker","📒")]]];
const shut=new Set((localStorage.getItem("dl_sbshut")||"").split("|").filter(Boolean)),badge={};
const ss=(k,v)=>{try{localStorage.setItem(k,v)}catch(e){}};
const css=document.createElement("style");css.textContent=`
nav#nav,a[href$=".html"][style*="fixed"],button[onclick*="trade.html"][style*="fixed"]{display:none!important}
header{padding-left:56px!important}
#sbt{position:fixed;left:8px;top:calc(env(safe-area-inset-top) + 10px);z-index:37;width:40px;height:40px;border-radius:10px;border:1px solid var(--bd);background:var(--card);color:var(--tx);font-size:20px;cursor:pointer;position:fixed}
#sbt[data-n]:not([data-n="0"])::after{content:"";position:absolute;right:5px;top:5px;width:9px;height:9px;border-radius:50%;background:var(--dn,#d33)}
#sb{position:fixed;left:0;top:0;bottom:0;width:240px;max-width:84vw;z-index:36;background:var(--card);border-right:1px solid var(--bd);overflow:hidden auto;padding:58px 0 calc(12px + env(safe-area-inset-bottom));transform:translateX(-102%);visibility:hidden;transition:transform .18s,visibility .18s;box-shadow:6px 0 24px #0005}
body.sbo #sb{transform:none;visibility:visible}
#sb button,#sb a{display:flex;align-items:center;gap:12px;width:100%;padding:11px 17px;border:0;background:none;color:var(--tx);font:inherit;font-size:14px;text-align:left;text-decoration:none;white-space:nowrap;cursor:pointer;position:relative;border-radius:0}
#sb .i{width:20px;text-align:center;flex:none;font-size:17px}
#sb .sgh{display:flex;justify-content:space-between;font-size:11px;text-transform:uppercase;letter-spacing:.6px;opacity:.65;padding:12px 17px 4px;cursor:pointer}
#sb .sg.shut .si{display:none}
#sb .on{background:color-mix(in srgb,var(--ac) 15%,transparent);box-shadow:inset 3px 0 var(--ac);font-weight:600}
#sb .bd{margin-left:auto;min-width:18px;height:18px;border-radius:9px;background:var(--dn,#d33);color:#fff;font-size:11px;line-height:18px;text-align:center;padding:0 5px}
#sbs{display:none}body.sbo #sbs{display:block;position:fixed;inset:0;z-index:35;background:#0006}
main{padding-bottom:16px!important}#toasts{bottom:18px!important}`;
document.head.append(css);
const sb=document.createElement("aside");sb.id="sb";sb.setAttribute("aria-label","Main menu");
const scrim=document.createElement("div");scrim.id="sbs";scrim.onclick=()=>set(false);
const tg=document.createElement("button");tg.id="sbt";tg.textContent="☰";tg.setAttribute("aria-label","Open menu");tg.setAttribute("aria-expanded","false");tg.onclick=()=>set(!open());
document.body.append(sb,scrim,tg);
const open=()=>document.body.classList.contains("sbo");
function set(v){document.body.classList.toggle("sbo",v);tg.textContent=v?"✕":"☰";tg.setAttribute("aria-expanded",v);tg.setAttribute("aria-label",v?"Close menu":"Open menu")}
addEventListener("keydown",e=>{if(e.key==="Escape"&&open())set(false)});
function build(){
 sb.innerHTML=G.map(([n,it])=>`<div class="sg${shut.has(n)?" shut":""}"><div class="sgh" data-g="${n}" role="button" tabindex="0">${n}<span>${shut.has(n)?"▸":"▾"}</span></div><div class="si">`+
 it.map(x=>x.t?`<button data-t="${x.t}"><span class="i">${x.i}</span><span>${x.t}</span><b class="bd" hidden></b></button>`
  :`<a href="${x.u}"><span class="i">${x.i}</span><span>${x.n}</span></a>`).join("")+`</div></div>`).join("");
 if(window.DLAuth&&window.DLAuth.uid){const o=document.createElement("button");o.id="sbout";o.innerHTML='<span class="i">🚪</span><span>Log out</span>';o.onclick=()=>window.DLAuth.logout();sb.append(o)}
 sb.querySelectorAll(".sgh").forEach(h=>{const f=()=>{const n=h.dataset.g;shut.has(n)?shut.delete(n):shut.add(n);ss("dl_sbshut",[...shut].join("|"));build();paint()};h.onclick=f;h.onkeydown=e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();f()}}});
 sb.querySelectorAll("[data-t]").forEach(b=>b.onclick=()=>{go(b.dataset.t);set(false)});
}
function paint(){
 sb.querySelectorAll("[data-t]").forEach(b=>{const on=b.dataset.t===(typeof tab!=="undefined"&&tab);b.classList.toggle("on",on);on?b.setAttribute("aria-current","page"):b.removeAttribute("aria-current");
  const n=badge[b.dataset.t],e=b.querySelector(".bd");e.hidden=!n;e.textContent=n>9?"9+":n||""});
 tg.dataset.n=Object.values(badge).reduce((s,x)=>s+(x||0),0)}
window.dlSbBadge=(t,n)=>{badge[t]=n;paint()};
build();paint();
const n0=nav;nav=function(){n0();paint()};
const g0=go;go=function(t){g0(t);paint()};
})();
