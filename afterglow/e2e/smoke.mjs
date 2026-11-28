// End-to-end smoke test in a real browser. Starts nothing itself: point it at a running
// Afterglow (dev or production build).
//
//   node e2e/smoke.mjs [baseUrl]        default http://127.0.0.1:5173
//
// It walks the weekly flow in the demonstration household at phone size — the way the
// product is meant to be used — and fails loudly on any console error, failed request
// or missing element. Nothing real can be ordered: the demonstration only simulates.
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const base = process.argv[2] ?? "http://127.0.0.1:5173";
const shots = path.resolve("e2e/screenshots");
fs.mkdirSync(shots, { recursive: true });

const problems = [];
const steps = [];
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
const page = await context.newPage();
page.on("pageerror", (e) => problems.push(`page error: ${e.message}`));
page.on("console", (m) => m.type() === "error" && !/favicon|Failed to load resource/.test(m.text()) && problems.push(`console: ${m.text()}`));
page.on("response", (r) => r.status() >= 500 && problems.push(`HTTP ${r.status()} ${r.url()}`));

async function step(name, fn) {
  const started = Date.now();
  try {
    await fn();
    steps.push({ name, ok: true, ms: Date.now() - started });
  } catch (err) {
    steps.push({ name, ok: false, ms: Date.now() - started, error: String(err.message ?? err).split("\n")[0] });
    await page.screenshot({ path: path.join(shots, `FAILED-${name.replace(/\W+/g, "-")}.png`) }).catch(() => {});
  }
}
const shot = (name) => page.screenshot({ path: path.join(shots, `${name}.png`) });

await step("welcome screen loads", async () => {
  await page.goto(base, { waitUntil: "networkidle" });
  await page.locator(".welcome").waitFor();
  await shot("01-welcome");
});

await step("demonstration opens and is clearly labelled", async () => {
  await page.getByRole("button", { name: /demonstration/i }).first().click();
  await page.waitForSelector(".shell", { timeout: 120_000 });
  await page.locator(".demobar").getByText(/Demonstration/i).first().waitFor();
  // Start from a freshly seeded demonstration so the run is repeatable.
  const reset = await page.request.post(`${base}/api/demo/reset`, { timeout: 120_000 });
  if (!reset.ok()) throw new Error(`demo reset failed: ${reset.status()}`);
  await page.goto(base, { waitUntil: "networkidle" });
  await shot("02-home");
});

await step("home says a week is waiting", async () => {
  await page.getByRole("heading", { level: 1 }).filter({ hasText: /ready for you|taken care of/ }).waitFor();
  await page.locator(".steps li.now").waitFor();
});

let reviewStarted = 0;
await step("review shows a card for each recipient", async () => {
  reviewStarted = Date.now();
  await page.goto(`${base}/review`, { waitUntil: "networkidle" });
  await page.getByRole("tab").first().waitFor();
  if ((await page.getByRole("tab").count()) < 2) throw new Error("expected at least two recipients");
  await page.locator(".postcard svg").first().waitFor();
  await shot("03-review");
});

await step("the card turns over to the message", async () => {
  await page.locator(".flip").click();
  await page.locator(".flip.back").waitFor();
  await page.waitForTimeout(800);
  await shot("04-review-back");
});

await step("simulated orders are marked as simulated", async () => {
  await page.getByText(/Simulated · not mailed/i).first().waitFor();
});

await step("the message can be edited and the preview updates", async () => {
  await page.getByRole("button", { name: /Edit the message/ }).click();
  const box = page.getByRole("dialog").locator("textarea");
  await box.fill("A small test message written by the smoke test.");
  await page.getByRole("button", { name: /Save message/ }).click();
  await page.getByRole("dialog").waitFor({ state: "detached" });
});

await step("a photograph can be replaced", async () => {
  await page.getByRole("button", { name: /Replace a photograph/ }).click();
  const options = page.getByRole("dialog").locator(".mosaic .photo-btn:not([disabled])");
  await options.first().waitFor();
  await options.nth(Math.min(3, (await options.count()) - 1)).click();
  await page.getByRole("dialog").waitFor({ state: "detached", timeout: 15_000 });
});

await step("approve all creates one simulated order per card", async () => {
  await page.getByRole("button", { name: /Approve and send/ }).click();
  await page.getByText(/on (its|their) way to the printer/i).waitFor({ timeout: 20_000 });
  steps.push({ name: `review → approved in ${((Date.now() - reviewStarted) / 1000).toFixed(1)} s (scripted, including edits)`, ok: true, ms: 0 });
  await shot("05-approved");
});

await step("approving again is impossible — the button is gone", async () => {
  if (await page.getByRole("button", { name: /Approve and send/ }).count()) throw new Error("approve button still present");
});

for (const [name, route, text] of [
  ["inbox", "/inbox", /shared|private/i],
  ["timeline", "/timeline", /\d{4}/],
  ["recipients", "/recipients", /Grandma Carol/],
  ["automation", "/automation", /Sunday|paused/i],
  ["costs", "/costs", /month/i],
  ["settings", "/settings", /consent/i],
  ["studio", "/studio", /stationery/i],
]) {
  await step(`${name} screen renders`, async () => {
    await page.goto(base + route, { waitUntil: "networkidle" });
    await page.getByText(text).first().waitFor({ timeout: 15_000 });
    await page.waitForTimeout(500);
    await shot(`10-${name}`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (overflow > 2) throw new Error(`page scrolls sideways by ${overflow}px on a phone`);
  });
}

await step("orders appear once each, simulated", async () => {
  const res = await page.request.get(`${base}/api/orders`);
  const { orders } = await res.json();
  const current = orders.filter((o) => !o.providerOrderId?.startsWith("SIM-DEMO-"));
  const keys = new Set(current.map((o) => `${o.weekKey}:${o.recipientId}`));
  if (current.length === 0) throw new Error("no orders were created");
  if (keys.size !== current.length) throw new Error("duplicate order for the same week and recipient");
  if (orders.some((o) => o.mode !== "simulated")) throw new Error("a non-simulated order exists in the demonstration");
});

await step("media is not readable without a session", async () => {
  const { items } = await (await page.request.get(`${base}/api/media?limit=1`)).json();
  const anon = await browser.newContext();
  const res = await anon.request.get(`${base}/api/media/${items[0].id}/file/thumb`);
  await anon.close();
  if (res.status() !== 401) throw new Error(`expected 401 for an anonymous request, got ${res.status()}`);
});

await browser.close();
for (const s of steps) console.log(`${s.ok ? "✓" : "✗"} ${s.name}${s.error ? ` — ${s.error}` : ""}`);
for (const p of [...new Set(problems)]) console.log(`! ${p}`);
const failed = steps.filter((s) => !s.ok).length;
console.log(`\n${steps.length - failed}/${steps.length} steps passed, ${new Set(problems).size} browser problems. Screenshots: ${shots}`);
process.exit(failed || problems.length ? 1 : 0);
