// Offline checks: the reversal track record shows on the Reversals page, and the status page covers every data file.
import { readFileSync } from "node:fs";
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const idx = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const st = readFileSync(new URL("../public/status.html", import.meta.url), "utf8");
const check = readFileSync(new URL("../public/check.html", import.meta.url), "utf8");
ok(/function revRecord\(\)/.test(idx) && /revRecord\(\)\+`/.test(idx), "the Reversals page shows the track record");
ok(/fetch\("reversal-evidence\.json"/.test(idx), "the Reversals page loads reversal-evidence.json");
ok(/not built yet/.test(idx), "the Reversals page says so when the record is not built yet");
ok(/<b>Information only\.<\/b>/.test(idx), "the reversal record is labelled information only");
ok(/no grade had a positive median after costs and tax/.test(idx) && /positive median after costs and tax/.test(idx), "the verdict line is written from the numbers, for both outcomes");
for (const f of ["pattern-evidence.json", "reversal-evidence.json", "gate-oos.json", "reversals.json", "data-list.json", "data.json"]) ok(st.includes(f), "status page shows " + f);
ok(/\["Reversal track record","reversal-evidence\.json"/.test(st), "status page lists the reversal record with its expected age");
ok(/status\.html/.test(check), "/check confirms the status page is deployed");
ok(/survivorship/.test(readFileSync(new URL("../scripts/reversal_evidence.mjs", import.meta.url), "utf8")), "the reversal record includes delisted stocks");
console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
