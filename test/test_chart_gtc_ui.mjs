// Static checks: the chart-page order button has a GTC option wired to the engine.
import { readFileSync } from "fs";
const html = readFileSync(new URL("../public/chart.html", import.meta.url), "utf8");
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
ok(/data-gtc/.test(html), "GTC checkbox exists on the chart order bar");
ok(/gtc:!!\$\("\[data-gtc\]"\)\?\.checked/.test(html), "chart order passes the GTC choice to the engine");
ok(/data-prod aria-label="Product"[\s\S]{0,400}data-gtc/.test(html), "GTC sits beside the product selector");
console.log(fails ? `${fails} FAILED` : "ALL PASS");
process.exit(fails ? 1 : 0);
