// Static checks: the paper order form has a GTC option wired to the engine.
import { readFileSync } from "fs";
const html = readFileSync(new URL("../public/paper.html", import.meta.url), "utf8");
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
ok(/id="gtcw"/.test(html), "GTC row exists in the order ticket");
ok(/id="tgtc"/.test(html), "GTC checkbox exists");
ok(/\$\("gtcw"\)\.style\.display=t==="LIMIT"\|\|t==="SL"/.test(html), "GTC row shows only for limit and stop-limit orders");
ok(/gtc:\$\("tgtc"\)\.checked/.test(html), "order passes the GTC choice to the engine");
ok(/\$\("tgtc"\)\.checked=false/.test(html), "GTC resets when the ticket resets");
console.log(fails ? `${fails} FAILED` : "ALL PASS");
process.exit(fails ? 1 : 0);
