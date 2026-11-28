/**
 * Developer smoke run: builds a throwaway instance, makes a handful of test images,
 * runs the weekly pipeline with the local curator and the simulated printer, and writes
 * the resulting print files to a folder so they can be looked at.
 *
 *   npx tsx scripts/try-pipeline.ts [outDir]
 */
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { createContext } from "../server/src/index.ts";
import { drain } from "../server/src/jobs/queue.ts";
import { ingestFile } from "../server/src/media/repo.ts";
import { approveEdition, runWeekly } from "../server/src/pipeline.ts";
import { plansFor } from "../server/src/postcards/repo.ts";
import { rasterize } from "../server/src/postcards/raster.ts";
import { createRecipient } from "../server/src/recipients.ts";
import { createHousehold } from "../server/src/settings.ts";
import { TEMPLATES } from "../shared/postcard/templates.ts";
import { checkDesign } from "../server/src/postcards/repo.ts";

const out = path.resolve(process.argv[2] ?? "./data/try");
const dataDir = await fsp.mkdtemp(path.join(os.tmpdir(), "afterglow-try-"));
const ctx = createContext({ dataDir, env: "test", scheduler: false });
const hh = createHousehold(ctx, "Try");
ctx.db.prepare("INSERT INTO subjects (id, household_id, name, birth_date, created_at) VALUES ('sub_try', ?, 'Noah', '2026-02-17', ?)").run(hh, new Date().toISOString());
createRecipient(ctx, hh, { name: "Grandma", addressee: "Carol Bennett", address: { line1: "1425 Seagrape Lane", city: "Sarasota", region: "FL", postalCode: "34236", country: "US" }, language: "en" });
createRecipient(ctx, hh, { name: "Farmor og Farfar", addressee: "Inge og Søren Madsen", address: { line1: "Birkevej 12", city: "Aarhus C", postalCode: "8000", country: "DK" }, language: "da", greeting: "Kære Farmor og Farfar," });

const colours = ["#c8744f", "#7d8f6b", "#5f7f93", "#d9b26a", "#b98a8a"];
for (let i = 0; i < 5; i++) {
  const portrait = i % 2 === 0;
  const [w, h] = portrait ? [1500, 2000] : [2000, 1500];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="${colours[i]}"/><circle cx="${w * (0.3 + i * 0.1)}" cy="${h * 0.4}" r="${w * 0.16}" fill="#f6f1e7"/><rect x="${w * 0.1}" y="${h * 0.75}" width="${w * 0.8}" height="${h * 0.04}" fill="#2b2622" opacity="0.5"/></svg>`;
  const file = path.join(dataDir, `t${i}.jpg`);
  await sharp(Buffer.from(svg)).jpeg().toFile(file);
  await ingestFile(ctx, hh, { filePath: file, filename: `IMG_${i}.jpg`, mime: "image/jpeg", source: "companion", capturedAtHint: new Date(Date.now() - (i + 1) * 20 * 3600e3).toISOString() });
  ctx.db.prepare("INSERT INTO jobs (id, household_id, type, label, payload_json, run_at, created_at) SELECT 'job_'||id, household_id, 'media.process', 'p', json_object('mediaId', id), datetime('now'), datetime('now') FROM media WHERE status = 'processing' AND 'job_'||id NOT IN (SELECT id FROM jobs)").run();
}
ctx.db.prepare("UPDATE jobs SET run_at = ?").run(new Date(Date.now() - 1000).toISOString());
console.log("processed jobs:", await drain(ctx));
ctx.db.prepare("UPDATE media SET note = 'First time on the swing.', favorite = 1 WHERE original_name = 'IMG_1.jpg'").run();

const edition = await runWeekly(ctx, hh, { log: (m) => console.log("  ·", m) });
console.log("edition", edition.weekKey, edition.status, "-", edition.curation?.summary);
for (const note of edition.curation?.notes ?? []) console.log("  note:", note);
for (const card of edition.postcards) {
  console.log(`  ${card.recipientName}: ${card.design.templateId}/${card.design.orientation}/${card.design.palette} via ${card.provider} est ${card.estimate?.totalCents}c · ${card.messageSource}`);
  console.log(`    “${card.design.text.message}”`);
  if (card.warnings.length) console.log("    warnings:", card.warnings);
}

fs.mkdirSync(out, { recursive: true });
// Every template, both orientations, for a look at the whole stationery range.
const first = edition.postcards[0];
const photos = ctx.db.prepare("SELECT id, width, height FROM media WHERE household_id = ? AND status = 'ready'").all(hh) as { id: string; width: number; height: number }[];
for (const template of TEMPLATES) {
  for (const orientation of template.orientations) {
    const design = checkDesign(ctx, hh, first.recipientId, {
      ...first.design,
      templateId: template.id,
      orientation,
      photos: photos.slice(0, template.photos).map((p) => ({ mediaId: p.id, width: p.width, height: p.height, focus: { x: 0.5, y: 0.45 }, zoom: 1 })),
      text: { ...first.design.text, caption: "The week he found the swing" },
    });
    const plans = plansFor(ctx, hh, { ...first, design }, "preview");
    await fsp.writeFile(path.join(out, `front-${template.id}-${orientation}.jpg`), await rasterize(ctx, hh, plans.front, { scale: 0.4 }));
  }
}
for (const card of edition.postcards) {
  const plans = plansFor(ctx, hh, card, "preview");
  await fsp.writeFile(path.join(out, `back-${card.recipientName.split(" ")[0]}.jpg`), await rasterize(ctx, hh, plans.back, { scale: 0.6 }));
}

const result = approveEdition(ctx, hh, edition.id, null, "try");
console.log("approved", result.approved, "problems", result.problems);
console.log("order jobs:", await drain(ctx));
const orders = ctx.db.prepare("SELECT provider, mode, status, provider_order_id, total_cents, idempotency_key FROM orders").all();
console.table(orders);
const again = approveEdition(ctx, hh, edition.id, null, "try");
console.log("approve again →", again.approved, "orders now:", (ctx.db.prepare("SELECT COUNT(*) n FROM orders").get() as { n: number }).n);
ctx.db.close();
await fsp.rm(dataDir, { recursive: true, force: true });
console.log("wrote previews to", out);
