// Builds public/app.js by concatenating the feature modules in load order.
// Run after editing any module: npm run bundle
import { readFile, writeFile } from "node:fs/promises";
const ORDER = ["pro.js", "engine.js", "v11.js", "v12.js", "v13.js", "v14.js", "v15.js", "v16.js", "v17.js", "v18.js", "v19.js", "v20.js", "v21.js", "v22.js", "v23.js", "v24.js", "v25.js", "v26.js", "v27.js", "v28.js", "v29.js", "v30.js", "v31.js", "v32.js", "v33.js", "v35.js", "v36.js", "v37.js", "v38.js", "v39.js", "v40.js", "v41.js"];
const dir = new URL("../public/", import.meta.url);
const parts = [];
for (const f of ORDER) parts.push(`/* ---- ${f} ---- */\n` + (await readFile(new URL(f, dir), "utf8")) + "\n;\n");
await writeFile(new URL("app.js", dir), parts.join(""), "utf8");
console.log("Bundled " + ORDER.length + " modules into public/app.js");
