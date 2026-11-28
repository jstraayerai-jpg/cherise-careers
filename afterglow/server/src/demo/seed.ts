/**
 * The demonstration household: a synthetic family, illustrated "photographs", three
 * made-up recipients and nine weeks of history. It lives in its own household, never
 * calls an AI or a printer, and can be reset at any time. Nothing in it is real.
 */
import { DateTime } from "luxon";
import fsp from "node:fs/promises";
import path from "node:path";
import type { Ctx } from "../context.ts";
import { processMedia } from "../media/process.ts";
import { ingestFile } from "../media/repo.ts";
import { approveEdition, runWeekly } from "../pipeline.ts";
import { createRecipient } from "../recipients.ts";
import { createHousehold } from "../settings.ts";
import { newId, now } from "../util.ts";
import { DEMO_SCENES, renderDemoScene, type DemoScene } from "./scenes.ts";

const ZONE = "Europe/Lisbon";
const WEEKS_OF_HISTORY = 8;
let seeding: Promise<string> | null = null;

export function findDemo(ctx: Ctx): string | null {
  return (ctx.db.prepare("SELECT id FROM households WHERE is_demo = 1 ORDER BY created_at DESC LIMIT 1").get() as { id: string } | undefined)?.id ?? null;
}

export async function ensureDemo(ctx: Ctx): Promise<string> {
  const existing = findDemo(ctx);
  if (existing && ctx.db.prepare("SELECT 1 FROM editions WHERE household_id = ? LIMIT 1").get(existing)) return existing;
  // Two tabs opening the demonstration at once share one seeding run.
  seeding ??= seed(ctx, existing).finally(() => (seeding = null));
  return seeding;
}

/** Empty the demonstration household but keep it (and anyone looking at it) in place. */
async function wipe(ctx: Ctx, householdId: string): Promise<void> {
  await ctx.storage.removePrefix(`h/${householdId}`);
  ctx.db.transaction(() => {
    for (const table of ["orders", "postcards", "editions", "milestones", "media", "recipients", "jobs", "cost_events", "notices", "api_tokens", "subjects"]) {
      ctx.db.prepare(`DELETE FROM ${table} WHERE household_id = ?`).run(householdId);
    }
  })();
}

export async function resetDemo(ctx: Ctx): Promise<string> {
  const existing = findDemo(ctx);
  if (!existing) return ensureDemo(ctx);
  seeding ??= seed(ctx, existing).finally(() => (seeding = null));
  return seeding;
}

function capturedAt(scene: DemoScene, base: DateTime): DateTime {
  const whole = Math.floor(scene.daysAgo);
  const frac = scene.daysAgo - whole;
  let at = base.startOf("day").minus({ days: whole }).plus({ hours: scene.hour, minutes: frac * 100 });
  if (at > base.minus({ minutes: 20 })) at = at.minus({ days: 1 });
  return at;
}

async function addScene(ctx: Ctx, householdId: string, scene: DemoScene, at: DateTime, tmpdir: string): Promise<void> {
  const file = path.join(tmpdir, `${scene.id}.jpg`);
  await fsp.writeFile(file, await renderDemoScene(scene));
  const result = await ingestFile(ctx, householdId, {
    filePath: file,
    filename: `IMG_${scene.id}.jpg`,
    mime: "image/jpeg",
    source: "demo",
    sourceRef: scene.id,
    contributor: "Demonstration",
    capturedAtHint: at.toUTC().toISO(),
    sharing: scene.sharing === "held" ? "eligible" : scene.sharing,
  });
  if (result.outcome !== "stored" || !result.id) return;
  await processMedia(ctx, result.id);
  ctx.db.prepare("UPDATE media SET favorite = ?, note = ?, imported_at = ? WHERE id = ?").run(scene.favorite ? 1 : 0, scene.note, at.plus({ minutes: 30 }).toUTC().toISO(), result.id);
  if (scene.sharing === "held") ctx.db.prepare("UPDATE media SET sharing = 'held', held_reason = ? WHERE id = ?").run(scene.heldReason ?? "Held for you to check.", result.id);
  ctx.db
    .prepare("INSERT OR REPLACE INTO media_analysis (media_id, cache_key, provider, model, result_json, created_at) VALUES (?, 'demo:v1', 'demo', 'demo-fixtures', ?, ?)")
    .run(result.id, JSON.stringify({ provider: "demo", model: "demo-fixtures", ...scene.analysis }), now());
}

async function seed(ctx: Ctx, reuse: string | null): Promise<string> {
  const started = Date.now();
  if (reuse) await wipe(ctx, reuse); // also clears a half-finished earlier attempt
  const hh =
    reuse ??
    createHousehold(ctx, "The demonstration family", true, {
      household: { timezone: ZONE },
      ai: { provider: "demo", scope: "eligible" },
      schedule: { weekday: 7, hour: 8, minute: 0 },
    });
  const base = DateTime.now().setZone(ZONE);
  ctx.db.prepare("INSERT INTO subjects (id, household_id, name, birth_date, created_at) VALUES (?, ?, 'Noah', ?, ?)").run(newId("sub"), hh, base.minus({ months: 9, days: 11 }).toISODate(), now());

  // Invented people at invented addresses.
  createRecipient(ctx, hh, {
    name: "Grandma Carol",
    addressee: "Carol Bennett",
    relationship: "Grandmother",
    address: { line1: "1425 Seagrape Lane", city: "Sarasota", region: "FL", postalCode: "34236", country: "US" },
    language: "en",
    frequency: "weekly",
    tone: "warm",
    greeting: "Dear Grandma,",
    signoff: "With love, Noah",
  });
  createRecipient(ctx, hh, {
    name: "Farmor og Farfar",
    addressee: "Inge og Søren Madsen",
    relationship: "Grandparents",
    address: { line1: "Birkevej 12", city: "Aarhus C", postalCode: "8000", country: "DK" },
    language: "da",
    frequency: "weekly",
    tone: "warm",
    greeting: "Kære Farmor og Farfar,",
    signoff: "Kærlig hilsen Noah",
  });
  createRecipient(ctx, hh, {
    name: "Tia Marta",
    addressee: "Marta Reis",
    relationship: "Aunt",
    address: { line1: "Rua das Flores 18", line2: "2.º Esq.", city: "Lisboa", postalCode: "1200-195", country: "PT" },
    language: "pt",
    frequency: "monthly",
    tone: "playful",
    greeting: "Olá Tia Marta,",
    signoff: "Beijinhos do Noah",
  });

  // Photographs, oldest first so bursts find their originals.
  const tmpdir = path.join(ctx.config.dataDir, "tmp", `demo-${Date.now()}`);
  await fsp.mkdir(tmpdir, { recursive: true });
  const times = new Map<string, DateTime>();
  for (const s of DEMO_SCENES) if (!s.burstOf) times.set(s.id, capturedAt(s, base));
  for (const s of DEMO_SCENES) if (s.burstOf) times.set(s.id, (times.get(s.burstOf) ?? capturedAt(s, base)).plus({ seconds: 2.5 }));
  const ordered = [...DEMO_SCENES].sort((a, b) => times.get(a.id)!.toMillis() - times.get(b.id)!.toMillis());
  for (let i = 0; i < ordered.length; i += 4) {
    await Promise.all(ordered.slice(i, i + 4).map((s) => addScene(ctx, hh, s, times.get(s.id)!, tmpdir)));
  }
  await fsp.rm(tmpdir, { recursive: true, force: true });

  // One milestone the "parent" has confirmed, so the yearbook has something to show.
  const confirmed = DEMO_SCENES.filter((s) => s.analysis.possibleMilestone && s.daysAgo > 8)[0];
  if (confirmed) {
    const media = ctx.db.prepare("SELECT id, captured_at FROM media WHERE household_id = ? AND source_ref = ?").get(hh, confirmed.id) as { id: string; captured_at: string } | undefined;
    if (media) {
      ctx.db
        .prepare("INSERT INTO milestones (id, household_id, title, date, media_id, note, source, confirmed, created_at) VALUES (?, ?, ?, ?, ?, ?, 'suggested', 1, ?)")
        .run(newId("ms"), hh, confirmed.analysis.possibleMilestone!.replace(/\?$/, ""), media.captured_at.slice(0, 10), media.id, confirmed.note, now());
    }
  }

  // History: run the real pipeline for each past week, approve it, and record the (simulated) delivery.
  for (let k = WEEKS_OF_HISTORY; k >= 1; k--) {
    const at = base.minus({ weeks: k });
    const edition = await runWeekly(ctx, hh, { at: at.toUTC().toISO()! });
    if (edition.status !== "ready") continue;
    const approvedAt = at.plus({ minutes: 14 }).toUTC().toISO()!;
    approveEdition(ctx, hh, edition.id, null, "Demonstration");
    const cards = ctx.db.prepare("SELECT id FROM postcards WHERE edition_id = ?").all(edition.id) as { id: string }[];
    for (const card of cards) {
      const order = ctx.db.prepare("SELECT id, print_cents, postage_cents, currency FROM orders WHERE postcard_id = ?").get(card.id) as { id: string; print_cents: number; postage_cents: number; currency: string } | undefined;
      if (!order) continue;
      const days = [0, 1, 2, 6 + (k % 3)];
      const stamp = (d: number) => at.plus({ days: d, minutes: 20 }).toUTC().toISO()!;
      const events = [
        { at: approvedAt, status: "pending", note: "Approved (demonstration)" },
        { at: stamp(days[0]), status: "submitted", note: "Simulated: accepted" },
        { at: stamp(days[1]), status: "in_production", note: "Simulated: printing" },
        { at: stamp(days[2]), status: "mailed", note: "Simulated: handed to the post" },
        { at: stamp(days[3]), status: "delivered", note: "Simulated: delivered" },
      ].filter((e) => e.at <= now());
      const last = events[events.length - 1];
      ctx.db
        .prepare("UPDATE orders SET status = ?, provider_order_id = ?, submitted_at = ?, created_at = ?, updated_at = ?, events_json = ?, attempts = 1 WHERE id = ?")
        .run(last.status, `SIM-DEMO-${order.id.slice(-6).toUpperCase()}`, stamp(0), approvedAt, last.at, JSON.stringify(events), order.id);
      ctx.db.prepare("UPDATE postcards SET status = 'ordered', approved_at = ?, created_at = ?, updated_at = ? WHERE id = ?").run(approvedAt, at.toUTC().toISO(), approvedAt, card.id);
      const cost = ctx.db.prepare("INSERT INTO cost_events (id, household_id, at, category, amount_micros, currency, simulated, ref_type, ref_id) VALUES (?, ?, ?, ?, ?, ?, 1, 'order', ?)");
      cost.run(newId("cst"), hh, stamp(0), "print", order.print_cents * 1e4, order.currency, order.id);
      cost.run(newId("cst"), hh, stamp(0), "postage", order.postage_cents * 1e4, order.currency, order.id);
    }
    ctx.db.prepare("UPDATE editions SET status = 'sent', created_at = ?, updated_at = ? WHERE id = ?").run(at.toUTC().toISO(), approvedAt, edition.id);
  }
  // The submit jobs queued by approval have nothing left to do; remove them and the history's notices.
  ctx.db.prepare("DELETE FROM jobs WHERE household_id = ?").run(hh);
  ctx.db.prepare("UPDATE notices SET read_at = created_at WHERE household_id = ?").run(hh);

  // This week: prepared and waiting for review.
  await runWeekly(ctx, hh, { at: base.toUTC().toISO()! });
  ctx.log.info(`demonstration seeded: ${DEMO_SCENES.length} scenes in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  return hh;
}
