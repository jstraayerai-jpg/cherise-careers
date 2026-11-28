import type { FastifyInstance } from "fastify";
import { DateTime } from "luxon";
import { z } from "zod";
import type { Media, MediaAnalysis, Milestone } from "../../../shared/types.ts";
import { ageLabel, dateRange, monthLabel, weekLabel } from "../../../shared/i18n.ts";
import { getSpec, PRINT_SPECS } from "../../../shared/postcard/specs.ts";
import type { Ctx } from "../context.ts";
import { monthSpendCents } from "../costs.ts";
import { cancelOrder, releaseHeldOrders, retryOrder } from "../fulfillment/orders.ts";
import { fulfillmentStatus } from "../fulfillment/registry.ts";
import { listJobs, retryJob } from "../jobs/queue.ts";
import { describeSchedule } from "../jobs/scheduler.ts";
import { listMedia, mediaCounts } from "../media/repo.ts";
import { approveEdition, replacePhoto, requestRun, reshuffle, rewrite, skipEdition, weekKeyOf } from "../pipeline.ts";
import { buildPdf, rasterize } from "../postcards/raster.ts";
import { currentEdition, getEdition, getOrder, getPostcard, listEditions, listOrders, plansFor, refreshEditionStatus, saveDesign, setPostcardStatus } from "../postcards/repo.ts";
import { createRecipient, getRecipient, listRecipients, removeRecipient, updateRecipient } from "../recipients.ts";
import { audit, getSettings, updateSettings } from "../settings.ts";
import { badRequest, HttpError, newId, notFound, now } from "../util.ts";
import { who } from "./app.ts";

const id = (req: { params: unknown }) => (req.params as { id: string }).id;

export function cardRoutes(app: FastifyInstance, ctx: Ctx): void {
  // ───────────── recipients ─────────────
  app.get("/api/recipients", async (req) => ({ recipients: listRecipients(ctx, who(req).householdId, { withStats: true }) }));
  app.post("/api/recipients", async (req) => {
    const p = who(req);
    const recipient = createRecipient(ctx, p.householdId, req.body);
    audit(ctx, p.householdId, p.userName, "recipient.created", recipient.name);
    return { recipient };
  });
  app.patch("/api/recipients/:id", async (req) => ({ recipient: updateRecipient(ctx, who(req).householdId, id(req), req.body) }));
  app.delete("/api/recipients/:id", async (req) => {
    const p = who(req);
    removeRecipient(ctx, p.householdId, id(req));
    audit(ctx, p.householdId, p.userName, "recipient.removed");
    return { ok: true };
  });

  // ───────────── weekly editions ─────────────
  const withCandidates = (householdId: string, editionId: string) => {
    const edition = getEdition(ctx, householdId, editionId);
    const ids = new Set<string>([...(edition.curation?.ranked.slice(0, 30).map((r) => r.mediaId) ?? []), ...edition.postcards.flatMap((c) => c.design.photos.map((ph) => ph.mediaId))]);
    return { edition, candidates: listMedia(ctx, householdId, { ids: [...ids], limit: 100 }).items };
  };

  app.get("/api/editions", async (req) => ({ editions: listEditions(ctx, who(req).householdId, 80).map((e) => ({ ...e, curation: e.curation ? { ...e.curation, ranked: [] } : null })) }));
  app.get("/api/editions/current", async (req) => {
    const p = who(req);
    const edition = currentEdition(ctx, p.householdId);
    return edition ? withCandidates(p.householdId, edition.id) : { edition: null, candidates: [] };
  });
  app.get("/api/editions/:id", async (req) => withCandidates(who(req).householdId, id(req)));

  app.post("/api/editions/run", async (req) => {
    const p = who(req);
    const body = z.object({ force: z.boolean().optional() }).parse(req.body ?? {});
    if (getSettings(ctx, p.householdId).automation.paused) throw new HttpError(409, "Everything is paused. Resume automations first.", "paused");
    const jobId = requestRun(ctx, p.householdId, { force: body.force, reason: "you asked" });
    ctx.wake();
    return { jobId };
  });

  app.patch("/api/editions/:id", async (req) => {
    const p = who(req);
    const body = z.object({ weekNote: z.string().max(600).nullable() }).parse(req.body);
    getEdition(ctx, p.householdId, id(req));
    ctx.db.prepare("UPDATE editions SET week_note = ?, updated_at = ? WHERE id = ?").run(body.weekNote?.trim() || null, now(), id(req));
    return withCandidates(p.householdId, id(req));
  });

  app.post("/api/editions/:id/approve", async (req) => {
    const p = who(req);
    const body = z.object({ recipientIds: z.array(z.string()).optional() }).parse(req.body ?? {});
    const result = approveEdition(ctx, p.householdId, id(req), body.recipientIds ?? null, p.userName);
    ctx.wake();
    return result;
  });

  app.post("/api/editions/:id/skip", async (req) => {
    const p = who(req);
    return { edition: skipEdition(ctx, p.householdId, id(req), p.userName) };
  });

  // ───────────── postcards ─────────────
  app.get("/api/postcards/:id", async (req) => {
    const p = who(req);
    const postcard = getPostcard(ctx, p.householdId, id(req));
    return { postcard, ...withCandidates(p.householdId, postcard.editionId), recipient: getRecipient(ctx, p.householdId, postcard.recipientId) };
  });

  app.put("/api/postcards/:id/design", async (req) => ({ postcard: saveDesign(ctx, who(req).householdId, id(req), req.body) }));

  app.post("/api/postcards/:id/replace-photo", async (req) => {
    const body = z.object({ slot: z.number().int().min(0).max(2), mediaId: z.string() }).parse(req.body);
    return { postcard: replacePhoto(ctx, who(req).householdId, id(req), body.slot, body.mediaId) };
  });
  app.post("/api/postcards/:id/reshuffle", async (req) => ({ postcard: reshuffle(ctx, who(req).householdId, id(req)) }));
  app.post("/api/postcards/:id/rewrite", async (req) => rewrite(ctx, who(req).householdId, id(req)));

  app.post("/api/postcards/:id/status", async (req) => {
    const p = who(req);
    const body = z.object({ status: z.enum(["draft", "skipped"]) }).parse(req.body);
    const card = getPostcard(ctx, p.householdId, id(req));
    if (card.order && !["cancelled", "failed", "needs_attention", "pending"].includes(card.order.status)) {
      throw new HttpError(409, "This card has already gone to the printer.", "already_ordered");
    }
    if (card.order && card.order.status !== "cancelled") await cancelOrder(ctx, p.householdId, card.order.id, p.userName);
    const postcard = setPostcardStatus(ctx, p.householdId, card.id, body.status, p.userName);
    refreshEditionStatus(ctx, card.editionId);
    return { postcard };
  });

  /** Print-ready files. `spec` lets the same design be exported for a different printer or to print yourself. */
  app.get("/api/postcards/:id/export", async (req, reply) => {
    const p = who(req);
    const q = z.object({ kind: z.enum(["pdf", "front", "back"]).default("pdf"), spec: z.string().optional(), preview: z.string().optional() }).parse(req.query);
    const card = getPostcard(ctx, p.householdId, id(req));
    if (q.spec && !PRINT_SPECS.some((s) => s.id === q.spec)) throw badRequest("Unknown print format.");
    const spec = getSpec(q.spec ?? card.specId);
    const preview = q.preview === "1";
    const plans = plansFor(ctx, p.householdId, { ...card, specId: spec.id }, preview ? "preview" : "print");
    const name = `afterglow-${card.recipientName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${card.id.slice(-6)}`;
    const opts = preview ? { scale: 0.5, forPrint: false } : { forPrint: true };
    if (q.kind === "pdf") {
      const front = await rasterize(ctx, p.householdId, plans.front, { forPrint: true });
      const back = await rasterize(ctx, p.householdId, plans.back, { forPrint: true });
      const pdf = await buildPdf(front, back, { width: plans.back.width, height: plans.back.height, dpi: spec.dpi, bleedPx: spec.bleed * spec.dpi }, name);
      return reply.header("content-type", "application/pdf").header("content-disposition", `attachment; filename="${name}-${spec.id}.pdf"`).send(pdf);
    }
    const image = await rasterize(ctx, p.householdId, q.kind === "front" ? plans.front : plans.back, opts);
    return reply
      .header("content-type", "image/jpeg")
      .header("content-disposition", `${preview ? "inline" : "attachment"}; filename="${name}-${q.kind}.jpg"`)
      .send(image);
  });

  // ───────────── orders and automation ─────────────
  app.get("/api/orders", async (req) => ({ orders: listOrders(ctx, who(req).householdId, 120) }));
  app.post("/api/orders/:id/retry", async (req) => {
    const p = who(req);
    const body = z.object({ confirm: z.boolean().optional() }).parse(req.body ?? {});
    const order = retryOrder(ctx, p.householdId, id(req), p.userName, body.confirm);
    ctx.wake();
    return { order };
  });
  app.post("/api/orders/:id/cancel", async (req) => {
    const p = who(req);
    return { order: await cancelOrder(ctx, p.householdId, id(req), p.userName) };
  });
  app.get("/api/orders/:id", async (req) => ({ order: getOrder(ctx, who(req).householdId, id(req)) }));

  app.get("/api/automation", async (req) => {
    const p = who(req);
    const settings = getSettings(ctx, p.householdId);
    const counts = mediaCounts(ctx, p.householdId);
    const bySource = ctx.db
      .prepare("SELECT source, COUNT(*) AS n, MAX(imported_at) AS last FROM media WHERE household_id = ? AND deleted_at IS NULL GROUP BY source")
      .all(p.householdId) as { source: string; n: number; last: string }[];
    const edition = currentEdition(ctx, p.householdId);
    return {
      schedule: describeSchedule(ctx, p.householdId),
      paused: settings.automation.paused,
      autoSend: settings.automation.autoSend,
      consent: !!settings.consent.parentalConsentAt,
      budget: { monthlyCents: settings.automation.monthlyBudgetCents, currency: settings.automation.budgetCurrency, spentCents: monthSpendCents(ctx, p.householdId) },
      ingest: { lastImportAt: counts.lastImportAt, processing: Number(counts.processing), errors: Number(counts.errors), bySource, tokens: (ctx.db.prepare("SELECT COUNT(*) AS n FROM api_tokens WHERE household_id = ? AND revoked_at IS NULL AND kind = 'ingest'").get(p.householdId) as { n: number }).n },
      edition: edition ? { id: edition.id, weekKey: edition.weekKey, label: edition.label, status: edition.status, error: edition.error, postcards: edition.postcards.length, curated: edition.curation ? { considered: edition.curation.considered, eligible: edition.curation.eligible, selected: edition.curation.selected.length, provider: edition.curation.provider } : null } : null,
      jobs: listJobs(ctx, p.householdId, { limit: 40, quiet: true }),
      orders: listOrders(ctx, p.householdId, 40),
      fulfillment: fulfillmentStatus(ctx, p.householdId),
    };
  });

  app.post("/api/automation/pause", async (req) => {
    const p = who(req);
    const body = z.object({ paused: z.boolean() }).parse(req.body);
    updateSettings(ctx, p.householdId, { automation: { paused: body.paused } });
    audit(ctx, p.householdId, p.userName, body.paused ? "automation.paused" : "automation.resumed");
    const released = body.paused ? 0 : releaseHeldOrders(ctx, p.householdId, p.userName);
    ctx.wake();
    return { paused: body.paused, released };
  });

  app.get("/api/jobs/:id", async (req) => {
    const job = listJobs(ctx, who(req).householdId, { limit: 200 }).find((j) => j.id === id(req));
    if (!job) throw notFound();
    return { job };
  });
  app.post("/api/jobs/:id/retry", async (req) => {
    const job = retryJob(ctx, who(req).householdId, id(req));
    ctx.wake();
    return { job };
  });

  // ───────────── the living yearbook ─────────────
  app.get("/api/timeline", async (req) => {
    const p = who(req);
    const settings = getSettings(ctx, p.householdId);
    const zone = settings.household.timezone;
    const subject = (ctx.db.prepare("SELECT name, birth_date AS birthDate FROM subjects WHERE household_id = ? ORDER BY created_at ASC LIMIT 1").get(p.householdId) as { name: string; birthDate: string | null } | undefined) ?? null;
    // The whole archive, lightly: enough to count every week and to pick each week's nine
    // strongest photographs. Only those are then loaded in full, so years of memories stay quick.
    const light = ctx.db
      .prepare(
        `SELECT m.id, m.captured_at AS capturedAt,
           (m.favorite * 3.0)
           + (CASE WHEN EXISTS (SELECT 1 FROM postcard_media pm JOIN postcards pc ON pc.id = pm.postcard_id WHERE pm.media_id = m.id AND pc.status IN ('approved','ordered')) THEN 2.0 ELSE 0 END)
           + COALESCE((SELECT (json_extract(a.result_json, '$.scores.emotion') + json_extract(a.result_json, '$.scores.story')) / 20.0 FROM media_analysis a WHERE a.media_id = m.id ORDER BY a.created_at DESC LIMIT 1), 0.5) AS weight
         FROM media m WHERE m.household_id = ? AND m.deleted_at IS NULL AND m.status = 'ready' AND m.duplicate_of IS NULL
         ORDER BY m.captured_at DESC`,
      )
      .all(p.householdId) as { id: string; capturedAt: string; weight: number }[];
    const perWeek = new Map<string, { id: string; weight: number }[]>();
    for (const m of light) {
      const dt = DateTime.fromISO(m.capturedAt, { zone });
      const key = `${dt.toFormat("yyyy-MM")}|${weekKeyOf(dt)}`;
      perWeek.set(key, [...(perWeek.get(key) ?? []), { id: m.id, weight: m.weight }]);
    }
    const wanted = [...perWeek.values()].flatMap((list) => list.sort((x, y) => y.weight - x.weight).slice(0, 9).map((x) => x.id));
    const full = new Map<string, Media>();
    for (let i = 0; i < wanted.length; i += 400) {
      for (const m of listMedia(ctx, p.householdId, { ids: wanted.slice(i, i + 400), limit: 500 }).items) full.set(m.id, m);
    }
    const counts = new Map<string, number>();
    for (const [key, list] of perWeek) counts.set(key, list.length);
    const media = light.map((l) => full.get(l.id)).filter((m): m is Media => !!m);
    const editions = listEditions(ctx, p.householdId, 200);
    const milestones = listMilestones(ctx, p.householdId).filter((m) => m.confirmed);

    const weight = (m: Media) => (m.favorite ? 3 : 0) + (m.usedOn > 0 ? 2 : 0) + ((m.analysis?.scores.emotion ?? 5) + (m.analysis?.scores.story ?? 5)) / 20;
    const months = new Map<string, { key: string; label: string; age: string | null; count: number; weeks: Map<string, { weekKey: string; label: string; range: string; count: number; photos: Media[] }>; milestones: Milestone[] }>();
    for (const m of media) {
      const dt = DateTime.fromISO(m.capturedAt, { zone });
      const key = dt.toFormat("yyyy-MM");
      let month = months.get(key);
      if (!month) {
        month = { key, label: monthLabel("en", m.capturedAt, zone), age: subject ? ageLabel("en", subject.birthDate, dt.endOf("month").toUTC().toISO()!) : null, count: 0, weeks: new Map(), milestones: [] };
        months.set(key, month);
      }
      const wk = weekKeyOf(dt);
      let week = month.weeks.get(wk);
      if (!week) {
        const start = dt.startOf("week");
        week = { weekKey: wk, label: weekLabel("en", dt.weekNumber), range: dateRange("en", start.toUTC().toISO()!, start.plus({ days: 6 }).toUTC().toISO()!, zone), count: 0, photos: [] };
        month.weeks.set(wk, week);
      }
      week.photos.push(m);
    }
    for (const [key, n] of counts) {
      const [monthKey, wk] = key.split("|");
      const month = months.get(monthKey);
      if (!month) continue;
      month.count += n;
      const week = month.weeks.get(wk);
      if (week) week.count = n;
    }
    for (const ms of milestones) months.get(ms.date.slice(0, 7))?.milestones.push(ms);
    const byWeek = new Map(editions.map((e) => [e.weekKey, e]));
    return {
      subject,
      totals: { memories: light.length, postcards: editions.reduce((n, e) => n + e.postcards.filter((c) => c.status === "ordered" || c.status === "approved").length, 0), milestones: milestones.length, since: light.length ? light[light.length - 1].capturedAt : null },
      months: [...months.values()]
        .sort((a, b) => b.key.localeCompare(a.key))
        .map((month) => ({
          ...month,
          weeks: [...month.weeks.values()]
            .sort((a, b) => b.weekKey.localeCompare(a.weekKey))
            .map((w) => {
              const e = byWeek.get(w.weekKey);
              return {
                ...w,
                photos: [...w.photos].sort((a, b) => weight(b) - weight(a)).slice(0, 9),
                edition: e ? { id: e.id, status: e.status, weekNote: e.weekNote, postcards: e.postcards.filter((c) => c.status !== "skipped") } : null,
              };
            }),
        })),
    };
  });

  // ───────────── milestones: only ever what a parent has confirmed ─────────────
  app.get("/api/milestones", async (req) => {
    const p = who(req);
    const all = listMilestones(ctx, p.householdId);
    const known = new Set(all.map((m) => m.mediaId).filter(Boolean));
    const suggestions = (
      ctx.db
        .prepare(
          `SELECT m.id AS mediaId, m.captured_at AS capturedAt, a.result_json AS analysis FROM media m JOIN media_analysis a ON a.media_id = m.id
           WHERE m.household_id = ? AND m.deleted_at IS NULL AND a.result_json LIKE '%"possibleMilestone":"%' ORDER BY m.captured_at DESC LIMIT 40`,
        )
        .all(p.householdId) as { mediaId: string; capturedAt: string; analysis: string }[]
    )
      .filter((s) => !known.has(s.mediaId))
      .map((s) => ({ mediaId: s.mediaId, date: s.capturedAt.slice(0, 10), question: (JSON.parse(s.analysis) as MediaAnalysis).possibleMilestone! }));
    return { milestones: all.filter((m) => m.confirmed), suggestions };
  });

  app.post("/api/milestones", async (req) => {
    const p = who(req);
    const body = z
      .object({ title: z.string().trim().min(1, "Give the milestone a name.").max(80), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date."), mediaId: z.string().nullable().optional(), note: z.string().max(300).nullable().optional(), confirmed: z.boolean().default(true), source: z.enum(["user", "suggested"]).default("user") })
      .parse(req.body);
    if (body.mediaId && !ctx.db.prepare("SELECT 1 FROM media WHERE id = ? AND household_id = ?").get(body.mediaId, p.householdId)) throw notFound();
    const mid = newId("ms");
    ctx.db
      .prepare("INSERT INTO milestones (id, household_id, title, date, media_id, note, source, confirmed, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(mid, p.householdId, body.title, body.date, body.mediaId ?? null, body.note ?? null, body.source, body.confirmed ? 1 : 0, now());
    return { id: mid };
  });

  app.delete("/api/milestones/:id", async (req) => {
    ctx.db.prepare("DELETE FROM milestones WHERE id = ? AND household_id = ?").run(id(req), who(req).householdId);
    return { ok: true };
  });
}

function listMilestones(ctx: Ctx, householdId: string): Milestone[] {
  return (
    ctx.db.prepare("SELECT id, title, date, media_id AS mediaId, note, confirmed, source FROM milestones WHERE household_id = ? ORDER BY date DESC").all(householdId) as (Omit<Milestone, "confirmed"> & { confirmed: number })[]
  ).map((m) => ({ ...m, confirmed: !!m.confirmed }));
}
