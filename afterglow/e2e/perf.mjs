// Developer tool: rough load timings for a running production build, at phone size with
// a throttled connection. node e2e/perf.mjs [baseUrl]
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const base = process.argv[2] ?? "http://127.0.0.1:8787";
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 2 });
const page = await context.newPage();
const cdp = await context.newCDPSession(page);
await page.goto(base, { waitUntil: "networkidle" });
if (await page.getByRole("button", { name: /demonstration/i }).count()) {
  await page.getByRole("button", { name: /demonstration/i }).first().click();
  await page.waitForSelector(".shell", { timeout: 120_000 });
}
// "Fast 4G": 9 Mbit/s down, 150 ms round trip; cold cache.
await cdp.send("Network.enable");
await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: (9 * 1024 * 1024) / 8, uploadThroughput: (2 * 1024 * 1024) / 8 });
await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
for (const route of ["/", "/review", "/inbox", "/timeline"]) {
  let bytes = 0;
  const onResponse = async (r) => { try { bytes += Number(r.headers()["content-length"] ?? 0); } catch {} };
  page.on("response", onResponse);
  const t0 = Date.now();
  await page.goto(base + route, { waitUntil: "domcontentloaded" });
  const dcl = Date.now() - t0;
  await page.waitForLoadState("networkidle");
  const idle = Date.now() - t0;
  const lcp = await page.evaluate(() => new Promise((resolve) => { new PerformanceObserver((l) => { const e = l.getEntries(); resolve(Math.round(e[e.length - 1].startTime)); }).observe({ type: "largest-contentful-paint", buffered: true }); setTimeout(() => resolve(null), 1500); }));
  page.off("response", onResponse);
  console.log(`${route.padEnd(10)} DOMContentLoaded ${dcl} ms · LCP ${lcp} ms · network idle ${idle} ms · ${(bytes / 1024).toFixed(0)} KB transferred`);
}
await browser.close();
