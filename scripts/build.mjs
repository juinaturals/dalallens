import { access, cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";

// Builds dist/ for Cloudflare: the site (public/) plus the packed 10-year price files, served at /ph/<folder>/<name>.bin.
const out = new URL("../dist/", import.meta.url);
const packed = new URL("../packed/prices/", import.meta.url);

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await cp(new URL("../public/", import.meta.url), out, { recursive: true });
// data-full.json (about 12.5 MB, mostly price history) stays in the repo for the scoring jobs but is not served.
// The screens read the slim public/data-list.json, and load each stock's history one stock at a time.
await rm(new URL("data-full.json", out), { force: true });
// Strategy Lab runs the same rules in the browser as the nightly backtest.
await cp(new URL("./strategy_core.mjs", import.meta.url), new URL("strategy_core.mjs", out));
// Every page gets the login script ahead of its own scripts.
for (const name of (await readdir(out)).filter((f) => f.endsWith(".html"))) {
  const url = new URL(name, out), html = await readFile(url, "utf8"), tag = '<script src="/auth.js"></script>\n';
  const at = html.search(/<script\b/i), end = html.lastIndexOf("</body>");
  const i = at >= 0 ? at : end >= 0 ? end : html.length;
  await writeFile(url, html.slice(0, i) + tag + html.slice(i));
}
console.log("Built static site in dist/");

try {
  await access(packed);
  await cp(packed, new URL("ph/", out), { recursive: true });
  console.log("Copied packed price history to dist/ph/");
  const { extendPacked } = await import("./apply_tail.mjs");
  const r = await extendPacked(new URL("ph/", out)).catch((e) => ({ error: e.message }));
  console.log(r.error ? "Daily prices not joined: " + r.error : `Daily prices joined to ${r.changed} stocks${r.last ? ", up to " + r.last : " (no daily files yet)"}`);
} catch {
  console.log("No packed/prices folder found; the site will use live data only.");
}
