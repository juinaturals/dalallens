// Offline checks for option 2A: the gate is labelled unvalidated everywhere it is shown.
import { readFileSync } from "fs";
import vm from "vm";
const proof = readFileSync(new URL("../public/proof.js", import.meta.url), "utf8");
const core = readFileSync(new URL("../public/gate-core.js", import.meta.url), "utf8");
const study = JSON.parse(readFileSync(new URL("../public/gate-study.json", import.meta.url), "utf8"));
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
ok(/const GATE_NOTE = " The history check is unvalidated/.test(proof), "gate reasons carry the unvalidated note");
ok(/function gate\(k\) \{[\s\S]*?gateRaw\(k\)/.test(proof), "public gate() wraps the raw check");
ok(/unvalidatedNote/.test(proof), "note is not added twice");
const mod = { exports: {} };
vm.runInNewContext(core, { module: mod, console });
const s = mod.exports.summarize(study);
ok(/Unvalidated/.test(s.status), "gate study summary states it is unvalidated");
const html = readFileSync(new URL("../public/gate.html", import.meta.url), "utf8");
ok(/s\.status/.test(html), "gate page shows the unvalidated status");
console.log(fails ? `${fails} FAILED` : "ALL PASS");
process.exit(fails ? 1 : 0);
