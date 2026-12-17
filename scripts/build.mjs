import { access, cp, mkdir, rm } from "node:fs/promises";

// Builds dist/ for Cloudflare: the site (public/) plus the packed 10-year price files, served at /ph/<folder>/<name>.bin.
const out = new URL("../dist/", import.meta.url);
const packed = new URL("../packed/prices/", import.meta.url);

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await cp(new URL("../public/", import.meta.url), out, { recursive: true });
console.log("Built static site in dist/");

try {
  await access(packed);
  await cp(packed, new URL("ph/", out), { recursive: true });
  console.log("Copied packed price history to dist/ph/");
} catch {
  console.log("No packed/prices folder found; the site will use live data only.");
}
