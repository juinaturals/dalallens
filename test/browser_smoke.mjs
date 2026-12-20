// Browser smoke test for My Analysis. Runs on your own computer (needs internet).
// Setup once:   npm i -D playwright && npx playwright install chromium
// Run:          node test/browser_smoke.mjs https://dalallens.juinaturals.com
// Output: a report in the console, screenshots in ./smoke-output/, exit code 1 if any check fails.
// Not yet run by the author: treat the first run as a test of the test.
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";

const url = process.argv[2] || "https://dalallens.juinaturals.com";
const out = "smoke-output";
mkdirSync(out, { recursive: true });

const results = [];
const check = (ok, msg) => { results.push({ ok: !!ok, msg }); console.log((ok ? "PASS " : "FAIL ") + msg); };
const consoleErrors = [];

const browser = await chromium.launch();
for (const [name, viewport] of [["desktop", { width: 1280, height: 900 }], ["phone", { width: 390, height: 844 }]]) {
  console.log(`\n== ${name} ==`);
  const page = await browser.newPage({ viewport });
  page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(`${name}: ${m.text()}`); });
  page.on("pageerror", (e) => consoleErrors.push(`${name}: ${e.message}`));

  await page.goto(url, { waitUntil: "networkidle", timeout: 60000 });
  await page.evaluate(() => go("My Analysis"));

  let loaded = true;
  try { await page.waitForSelector("#mx2", { timeout: 30000 }); } catch (e) { loaded = false; }
  check(loaded, `${name}: My Analysis loads (needs holdings saved in this browser)`);
  if (!loaded) { await page.screenshot({ path: `${out}/${name}-failed.png`, fullPage: true }); continue; }

  check((await page.locator(".mx2-nav button").count()) === 5, `${name}: five section buttons`);
  check(await page.locator("#mx2 h3", { hasText: "Data freshness" }).count() > 0, `${name}: data freshness card`);
  check(await page.locator("#mx2 h3", { hasText: "Goal" }).count() > 0, `${name}: goal card`);
  check(await page.locator("#mx2 h3", { hasText: "Call scorecard" }).count() > 0, `${name}: call scorecard card`);
  check(await page.locator("#mx2 h3", { hasText: "Gold factors" }).count() > 0, `${name}: gold factors card`);
  const badges = await page.locator(".mx2-badge").count();
  check(badges >= 5, `${name}: date badges shown (${badges} found)`);

  await page.getByRole("button", { name: "Actions", exact: true }).click();
  check(await page.locator('[data-sec="Actions"]').isVisible(), `${name}: Actions section opens`);
  check(await page.locator('[data-sec="Overview"]').isHidden(), `${name}: Overview hides when Actions is open`);
  await page.getByRole("button", { name: "Overview", exact: true }).click();

  const rows = page.locator("#mxlist summary");
  if ((await rows.count()) > 0) {
    await rows.first().click();
    await page.waitForSelector("#mx2-panel:not([hidden])", { timeout: 10000 });
    const panel = await page.locator("#mx2-panel").innerText();
    check(panel.includes("XIRR") && panel.includes("Thesis"), `${name}: side panel opens with XIRR and thesis`);
    await page.screenshot({ path: `${out}/${name}-panel.png`, fullPage: false });
    await page.getByRole("button", { name: "Close", exact: true }).click();
    check(await page.locator("#mx2-panel").isHidden(), `${name}: side panel closes`);
  } else {
    check(false, `${name}: no holdings rows found to open the side panel`);
  }

  await page.screenshot({ path: `${out}/${name}-overview.png`, fullPage: true });

  // More menu and Build plan (added with the More-menu fix)
  await page.evaluate(() => go("Pulse"));
  const moreTabs = await page.evaluate(() => moreTabs().slice());
  check(moreTabs.includes("Build plan") && moreTabs.includes("News Impact"), `${name}: More menu lists Build plan and News Impact (${moreTabs.length} tabs)`);
  await page.evaluate(() => go("Build plan"));
  const planText = await page.locator("#app").innerText();
  check(planText.includes("Build a portfolio plan"), `${name}: Build plan screen opens`);
  // Reversals page shows the track record (or says it is not built yet)
  await page.evaluate(() => go("Reversals"));
  await page.waitForTimeout(1500);
  const revText = await page.locator("#app").innerText();
  check(/Track record|not built yet/.test(revText), `${name}: Reversals page shows the track record or says it is not built yet`);
  check(/Information only|not built yet/.test(revText), `${name}: Reversals record is labelled information only`);
  await page.close();
}
// Backup and status pages load
{
  const pg = await browser.newPage();
  await pg.goto(url + "/backup.html", { waitUntil: "networkidle", timeout: 60000 });
  check((await pg.locator("text=Save backup file").count()) > 0, "backup page loads and offers a backup");
  await pg.goto(url + "/status.html", { waitUntil: "networkidle", timeout: 60000 });
  check((await pg.locator("text=DalalLens status").count()) > 0, "status page loads");
  await pg.close();
}
await browser.close();

if (consoleErrors.length) {
  console.log("\nConsole errors:");
  consoleErrors.forEach((e) => console.log("  " + e));
}
const failed = results.filter((r) => !r.ok).length;
writeFileSync(`${out}/report.json`, JSON.stringify({ url, when: new Date().toISOString(), results, consoleErrors }, null, 2));
console.log(`\n${results.length - failed} passed, ${failed} failed, ${consoleErrors.length} console error(s). Report: ${out}/report.json`);
process.exit(failed || consoleErrors.length ? 1 : 0);
