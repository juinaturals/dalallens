// Offline checks for the alert centre storage: corrupt data, full storage, long text.
import { readFileSync } from "fs";
import vm from "vm";
const src = readFileSync(new URL("../public/alertcentre.js", import.meta.url), "utf8");
function make(initial = {}, limit = Infinity) {
  const store = { ...initial };
  const ls = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { if (String(v).length > limit) throw new Error("QuotaExceeded"); store[k] = String(v); },
  };
  const win = { addEventListener() {}, localStorage: ls, dlSbBadge() {} };
  const ctx = { window: win, localStorage: ls, document: { getElementById: () => null, addEventListener() {} },
    render() {}, console, Date, JSON, Math, String, Array, Object, Number, Error, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {} };
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  return { store, inbox: win.DLInbox };
}
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };

// 1. corrupted list is backed up, not silently overwritten by the next save
{
  const { store, inbox } = make({ dl_inbox: "{not json" });
  ok(inbox.load().length === 0, "corrupt list reads as empty");
  ok(store.dl_inbox_bad === "{not json", "corrupt list kept under backup key");
}
// 2. full storage: read alerts are dropped so a new alert still saves
{
  const old = Array.from({ length: 40 }, (_, i) => ({ id: "r" + i, kind: "info", text: "x".repeat(150), at: 1, read: true }));
  const { store, inbox } = make({ dl_inbox: JSON.stringify(old) }, 6000);
  const ok1 = inbox.add({ id: "new1", text: "Fresh alert" });
  ok(ok1 === true, "add succeeds when storage is nearly full");
  ok(inbox.load().some(x => x.id === "new1"), "new alert is stored after trimming");
}
// 3. text capped at 500 characters
{
  const { inbox } = make({});
  inbox.add({ id: "long1", text: "y".repeat(2000) });
  const got = inbox.load().find(x => x.id === "long1");
  ok(got && got.text.length === 500, "long alert text capped at 500 characters");
}
console.log(fails ? `${fails} FAILED` : "ALL PASS");
process.exit(fails ? 1 : 0);
