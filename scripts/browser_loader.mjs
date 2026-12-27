import { readFileSync } from "node:fs";
import vm from "node:vm";
// Loads a browser script the way the page does: into a sandbox with a window object. Returns window.<name>.
export function loadBrowserScript(url, name) {
  const win = {};
  const sandbox = { window: win, console, setTimeout, Promise };
  vm.createContext(sandbox);
  vm.runInContext(readFileSync(url, "utf8"), sandbox);
  return win[name];
}
