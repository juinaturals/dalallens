// Offline checks for src/alerts.mjs: validation, client ids, and crossing rules used by the server.
import { clientOk, keyFor, validateAlert, evaluateAlerts, ALERT_LIMIT } from "../public/alerts-core.mjs";
let fails = 0;
const check = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };

check(clientOk("abcdefghijklmnop1234"), "a 20-character client id is accepted");
check(!clientOk("short") && !clientOk(undefined) && !clientOk("has space in it here!!"), "short, empty or odd client ids are refused");
check(keyFor("abcdefghijklmnop1234") === "a:abcdefghijklmnop1234", "alerts are stored under a per-client key");
check(ALERT_LIMIT === 50, "one browser may keep 50 alerts");

const ok = validateAlert({ sym: " tcs ", op: "above", value: "4000" });
check(ok.sym === "TCS" && ok.value === 4000 && ok.op === "above", "a valid alert is cleaned (capitals, number)");
check(validateAlert({ sym: "TCS", op: "sideways", value: 5 }).error, "an unknown direction is refused");
check(validateAlert({ sym: "TCS", op: "above", value: -1 }).error, "a negative price is refused");
check(validateAlert({ sym: "TCS", op: "above", value: 1e9 }).error, "an absurd price is refused");
check(validateAlert({ sym: "<script>", op: "above", value: 5 }).error, "a symbol with markup is refused");

let a = [{ id: "1", sym: "TCS", op: "above", value: 100, lastPrice: null, fired: false }];
let r = evaluateAlerts(a, "TCS", 95, 1); a = r.alerts;
check(r.fired.length === 0, "below the level: nothing fires");
r = evaluateAlerts(a, "TCS", 101, 2); a = r.alerts;
check(r.fired.length === 1 && a[0].fired === true && a[0].firedAt === 2, "crossing up fires once and records when");
r = evaluateAlerts(a, "TCS", 130, 3);
check(r.fired.length === 0, "a fired alert does not fire again");

const start = [{ id: "2", sym: "INFY", op: "below", value: 100, lastPrice: null, fired: false }];
check(evaluateAlerts(start, "INFY", 90, 1).fired.length === 0, "starting below a below-alert does not fire");
check(evaluateAlerts(evaluateAlerts(start, "INFY", 110, 1).alerts, "INFY", 99, 2).fired.length === 1, "crossing down fires a below-alert");
check(evaluateAlerts(start, "TCS", 50, 1).fired.length === 0, "alerts for other symbols are untouched");
check(evaluateAlerts(start, "INFY", null, 1).fired.length === 0, "no price means no firing and no change");

console.log(fails ? `\n${fails} FAILED` : "\nAll server alert checks passed.");
process.exit(fails ? 1 : 0);
