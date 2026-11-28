// Developer tool: a short picture tour of the demonstration, for sharing or for a README.
//   node e2e/tour.mjs <baseUrl> <outDir>
// Viewport-sized captures at 2× so they look right on a phone or a retina screen.
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const [base = "http://127.0.0.1:5173", out = "e2e/screenshots/tour"] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch();

async function open(viewport, mobile) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2, isMobile: mobile, hasTouch: mobile });
  const page = await context.newPage();
  await page.goto(base, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /demonstration/i }).first().click();
  await page.waitForSelector(".shell", { timeout: 120_000 });
  return page;
}
const settle = (page) => page.waitForLoadState("networkidle").then(() => page.waitForTimeout(900));

// Desktop
let page = await open({ width: 1440, height: 900 }, false);
await page.request.post(`${base}/api/demo/reset`, { timeout: 120_000 });
for (const [name, route] of [["1-home", "/"], ["2-this-week", "/review"], ["5-timeline", "/timeline"], ["6-inbox", "/inbox"], ["7-stationery", "/studio"], ["8-automation", "/automation"]]) {
  await page.goto(base + route, { waitUntil: "networkidle" });
  await settle(page);
  await page.screenshot({ path: path.join(out, `desktop-${name}.png`) });
}
await page.goto(`${base}/review`, { waitUntil: "networkidle" });
await page.getByRole("tab", { name: /Farmor/ }).click();
await page.locator(".flip").click();
await page.waitForTimeout(1300);
await page.locator(".stage").screenshot({ path: path.join(out, "3-card-back-danish.png") });
await page.getByRole("tab", { name: /Grandma/ }).click();
await page.waitForTimeout(700);
await page.locator(".stage").screenshot({ path: path.join(out, "4-card-front.png") });
await page.context().close();

// Phone
page = await open({ width: 390, height: 844 }, true);
for (const [name, route] of [["1-home", "/"], ["2-this-week", "/review"], ["3-inbox", "/inbox"], ["4-timeline", "/timeline"]]) {
  await page.goto(base + route, { waitUntil: "networkidle" });
  await settle(page);
  await page.screenshot({ path: path.join(out, `phone-${name}.png`) });
}
await browser.close();
console.log(`tour written to ${out}`);
