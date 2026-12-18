// Data labels: say where a number came from and how old it is.
// Pure helpers (window.DLLabel). Used next to headlines and prices so people can judge freshness.
(function(){
const SRC={nse:"NSE live",nse_close:"NSE last close",yahoo:"Yahoo Finance",yahoo_delayed:"Yahoo, 15 minutes late",news:"Google News and business feeds",snapshot:"saved snapshot"};
// Minutes after which a timestamped value is flagged as possibly out of date.
const STALE_MIN={nse:20,nse_close:24*60,yahoo:20,yahoo_delayed:20,news:40,snapshot:24*60};
function ago(at,now){const m=Math.round((now-at)/6e4);if(m<1)return"just now";if(m<60)return m+" min ago";if(m<1440)return Math.round(m/60)+" h ago";return Math.round(m/1440)+" days ago"}
function label({source,at,now=Date.now()}){
 const name=SRC[source]||String(source||"Unknown source");
 if(!at)return name+", time unknown";
 const mins=(now-at)/6e4,stale=mins>(STALE_MIN[source]??60);
 return name+", "+ago(at,now)+(stale?" (may be out of date)":"");
}
window.DLLabel={label,SRC,ago};
})();
