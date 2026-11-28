// Developer tool: screenshot routes of a running Afterglow at desktop and phone sizes.
//   node e2e/shots.mjs <baseUrl> <outDir> [--demo] [route ...]
// Uses the Playwright that is already installed on the machine.
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const [base, out, ...rest] = process.argv.slice(2);
const demo = rest.includes("--demo");
const routes = rest.filter((r) => !r.startsWith("--"));
// --login=email:passphrase signs in to a real household first.
const login = rest.find((r) => r.startsWith("--login="))?.slice(8).split(":");
fs.mkdirSync(out, { recursive: true });

const sizes = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "phone", width: 390, height: 844 },
];
const browser = await chromium.launch();
for (const size of sizes) {
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: 1, isMobile: size.name === "phone", hasTouch: size.name === "phone" });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && errors.push(`console: ${m.text()}`));
  await page.goto(base, { waitUntil: "networkidle" });
  if (login) {
    await page.locator('input[name="email"]').fill(login[0]);
    await page.locator('input[name="password"]').fill(login.slice(1).join(":"));
    await page.getByRole("button", { name: /sign in/i }).click();
    await page.waitForSelector(".shell", { timeout: 30_000 });
  }
  if (demo && (await page.getByRole("button", { name: /demonstration/i }).count())) {
    await page.getByRole("button", { name: /demonstration/i }).first().click();
    await page.waitForSelector(".shell", { timeout: 120_000 });
  }
  for (const route of routes.length ? routes : ["/"]) {
    await page.goto(base + route, { waitUntil: "networkidle" });
    await page.waitForTimeout(900);
    const name = `${size.name}-${route.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") || "home"}.png`;
    await page.screenshot({ path: path.join(out, name), fullPage: true });
    console.log(name, errors.length ? `\n  ${errors.splice(0).join("\n  ")}` : "");
  }
  await context.close();
}
await browser.close();
