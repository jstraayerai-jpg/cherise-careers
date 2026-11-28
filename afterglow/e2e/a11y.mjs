// Accessibility audit with axe-core against a running Afterglow (demonstration data).
//   node e2e/a11y.mjs [baseUrl]
import { createRequire } from "node:module";
import fs from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const axe = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const base = process.argv[2] ?? "http://127.0.0.1:5173";
const browser = await chromium.launch();
let total = 0;
for (const size of [{ name: "phone", width: 390, height: 844 }, { name: "desktop", width: 1440, height: 900 }]) {
  const page = await (await browser.newContext({ viewport: size })).newPage();
  await page.goto(base, { waitUntil: "networkidle" });
  const audit = async (label) => {
    await page.addScriptTag({ content: axe });
    const res = await page.evaluate(() => window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] }));
    total += res.violations.length;
    console.log(`${size.name.padEnd(8)}${label.padEnd(14)}${res.violations.length ? "" : "no violations"}`);
    for (const v of res.violations) console.log(`    ${v.impact}: ${v.id} ×${v.nodes.length} — ${v.help}\n      e.g. ${v.nodes[0].html.slice(0, 140)}`);
  };
  await audit("/welcome");
  await page.getByRole("button", { name: /demonstration/i }).first().click();
  await page.waitForSelector(".shell", { timeout: 120_000 });
  for (const route of ["/", "/review", "/inbox", "/timeline", "/studio", "/recipients", "/automation", "/costs", "/settings", "/more"]) {
    await page.goto(base + route, { waitUntil: "networkidle" });
    await page.waitForTimeout(700);
    await audit(route);
  }
}
await browser.close();
console.log(`\n${total} violation group(s) in total`);
process.exit(total ? 1 : 0);
