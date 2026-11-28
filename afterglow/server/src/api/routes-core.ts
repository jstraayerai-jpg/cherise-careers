import type { FastifyInstance } from "fastify";
import { DateTime, IANAZone } from "luxon";
import { PassThrough } from "node:stream";
import { Zip, ZipDeflate, ZipPassThrough } from "fflate";
import { z } from "zod";
import type { PipelineStage } from "../../../shared/types.ts";
import { createApiToken, createSession, destroySession, hasOwner, listApiTokens, login, revokeApiToken, SESSION_COOKIE, setupOwner, switchSessionHousehold } from "../auth.ts";
import type { Ctx } from "../context.ts";
import { costSummary } from "../costs.ts";
import { aiStatus } from "../curation/curate.ts";
import { ensureDemo, resetDemo } from "../demo/seed.ts";
import { releaseHeldOrders } from "../fulfillment/orders.ts";
import { fulfillmentStatus } from "../fulfillment/registry.ts";
import { listJobs } from "../jobs/queue.ts";
import { describeSchedule } from "../jobs/scheduler.ts";
import { hasFfmpeg } from "../media/process.ts";
import { listMedia, mediaCounts } from "../media/repo.ts";
import { listNotices, markNoticesRead, webhookSecret } from "../notify.ts";
import { currentEdition, listEditions, listOrders } from "../postcards/repo.ts";
import { listRecipients } from "../recipients.ts";
import { audit, getSettings, redactSettings, updateSettings } from "../settings.ts";
import { badRequest, HttpError, newId, now } from "../util.ts";
import { setSessionCookie, who } from "./app.ts";

const httpsUrl = z.string().trim().url().refine((u) => u.startsWith("https://"), "Use an https:// address.");
const Address = z.object({ line1: z.string().trim().min(1), line2: z.string().trim().optional(), city: z.string().trim().min(1), region: z.string().trim().optional(), postalCode: z.string().trim().min(1), country: z.string().trim().length(2).transform((s) => s.toUpperCase()) });
const Share = z.enum(["private", "eligible"]);

const SettingsPatch = z
  .object({
    household: z.object({ name: z.string().trim().min(1).max(60), timezone: z.string().refine((tz) => IANAZone.isValidZone(tz), "Unknown time zone.") }).partial(),
    schedule: z.object({ weekday: z.number().int().min(1).max(7), hour: z.number().int().min(0).max(23), minute: z.number().int().min(0).max(59) }).partial(),
    automation: z.object({ autoSend: z.boolean(), monthlyBudgetCents: z.number().int().min(0).max(500_000), budgetCurrency: z.string().length(3) }).partial(),
    ai: z.object({ provider: z.enum(["anthropic", "local"]), scope: z.enum(["none", "eligible"]), thumbnailPx: z.number().int().min(256).max(1024) }).partial(),
    privacy: z.object({ keepLocation: z.boolean(), defaultSharing: z.object({ upload: Share, companion: Share, shortcut: Share, api: Share }).partial() }).partial(),
    fulfillment: z.object({ routing: z.record(z.string(), z.enum(["simulated", "lob"])), returnAddress: z.object({ name: z.string().trim().min(1).max(40), address: Address }).nullable() }).partial(),
    notifications: z.object({ slackWebhookUrl: httpsUrl.nullable(), webhookUrl: httpsUrl.nullable(), ntfyTopicUrl: httpsUrl.nullable() }).partial(),
    display: z.object({ currency: z.string().length(3), fx: z.record(z.string(), z.number().positive()) }).partial(),
  })
  .partial();

export function coreRoutes(app: FastifyInstance, ctx: Ctx): void {
  // ───────────── sign-in ─────────────
  app.get("/api/auth/state", async (req) => ({
    hasOwner: hasOwner(ctx),
    demoAvailable: ctx.config.demoGuest || !!req.principal,
    authenticated: !!req.principal && req.principal.scope !== "ingest",
  }));

  app.post("/api/auth/setup", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (req, reply) => {
    const body = z
      .object({
        email: z.string().trim().email("That email address doesn't look right."),
        name: z.string().trim().min(1, "Tell us your name.").max(60),
        password: z.string().min(10, "Choose a passphrase of at least 10 characters.").max(200),
        householdName: z.string().trim().max(60).default("Our family"),
        childName: z.string().trim().max(40).optional(),
        childBirthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("").transform(() => undefined)),
        timezone: z.string().optional(),
      })
      .parse(req.body);
    const { userId, householdId } = setupOwner(ctx, body);
    if (body.timezone && IANAZone.isValidZone(body.timezone)) updateSettings(ctx, householdId, { household: { timezone: body.timezone } });
    if (body.childName) ctx.db.prepare("INSERT INTO subjects (id, household_id, name, birth_date, created_at) VALUES (?, ?, ?, ?, ?)").run(newId("sub"), householdId, body.childName, body.childBirthDate ?? null, now());
    setSessionCookie(ctx, reply, createSession(ctx, { userId, householdId, userAgent: req.headers["user-agent"] }));
    audit(ctx, householdId, body.name, "account.created");
    return { ok: true };
  });

  app.post("/api/auth/login", { config: { rateLimit: { max: 8, timeWindow: "1 minute" } } }, async (req, reply) => {
    const body = z.object({ email: z.string(), password: z.string() }).parse(req.body);
    const { userId, householdId } = login(ctx, body.email, body.password);
    setSessionCookie(ctx, reply, createSession(ctx, { userId, householdId, userAgent: req.headers["user-agent"] }));
    return { ok: true };
  });

  app.post("/api/auth/logout", async (req, reply) => {
    const token = req.cookies[SESSION_COOKIE];
    if (token) destroySession(ctx, token);
    reply.clearCookie(SESSION_COOKIE, { path: "/" });
    return { ok: true };
  });

  // ───────────── demonstration mode ─────────────
  app.post("/api/demo/enter", async (req, reply) => {
    const p = req.principal;
    if (!p && !ctx.config.demoGuest) throw new HttpError(403, "Sign in to open the demonstration.", "demo_disabled");
    const demoId = await ensureDemo(ctx);
    if (p?.sessionId) switchSessionHousehold(ctx, p.sessionId, demoId, p.isDemo ? p.homeHouseholdId : p.householdId);
    else setSessionCookie(ctx, reply, createSession(ctx, { userId: null, householdId: demoId, userAgent: req.headers["user-agent"] }));
    return { ok: true };
  });

  app.post("/api/demo/exit", async (req, reply) => {
    const p = who(req);
    if (p.sessionId && p.homeHouseholdId) switchSessionHousehold(ctx, p.sessionId, p.homeHouseholdId, null);
    else {
      const token = req.cookies[SESSION_COOKIE];
      if (token) destroySession(ctx, token);
      reply.clearCookie(SESSION_COOKIE, { path: "/" });
    }
    return { ok: true };
  });

  app.post("/api/demo/reset", async (req) => {
    const p = who(req);
    if (!p.isDemo) throw badRequest("Only the demonstration can be reset.");
    const demoId = await resetDemo(ctx);
    if (p.sessionId) switchSessionHousehold(ctx, p.sessionId, demoId, p.homeHouseholdId);
    return { ok: true };
  });

  // ───────────── who and where ─────────────
  app.get("/api/me", async (req) => {
    const p = who(req);
    const settings = getSettings(ctx, p.householdId);
    const subject = ctx.db.prepare("SELECT id, name, birth_date AS birthDate FROM subjects WHERE household_id = ? ORDER BY created_at ASC LIMIT 1").get(p.householdId) ?? null;
    return {
      user: { name: p.userName, guest: !p.userId && p.kind === "session" },
      household: { id: p.householdId, name: settings.household.name, isDemo: p.isDemo },
      canLeaveDemo: p.isDemo,
      subject,
      settings: redactSettings(settings),
      ai: aiStatus(ctx, p.householdId, settings),
      fulfillment: fulfillmentStatus(ctx, p.householdId),
      schedule: describeSchedule(ctx, p.householdId),
      capabilities: { video: await hasFfmpeg() },
    };
  });

  app.put("/api/subject", async (req) => {
    const p = who(req);
    const body = z.object({ name: z.string().trim().min(1, "A name is needed.").max(40), birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional() }).parse(req.body);
    const existing = ctx.db.prepare("SELECT id FROM subjects WHERE household_id = ? ORDER BY created_at ASC LIMIT 1").get(p.householdId) as { id: string } | undefined;
    if (existing) ctx.db.prepare("UPDATE subjects SET name = ?, birth_date = ? WHERE id = ?").run(body.name, body.birthDate ?? null, existing.id);
    else ctx.db.prepare("INSERT INTO subjects (id, household_id, name, birth_date, created_at) VALUES (?, ?, ?, ?, ?)").run(newId("sub"), p.householdId, body.name, body.birthDate ?? null, now());
    return { ok: true };
  });

  app.get("/api/overview", async (req) => {
    const p = who(req);
    const settings = getSettings(ctx, p.householdId);
    const counts = mediaCounts(ctx, p.householdId);
    const edition = currentEdition(ctx, p.householdId);
    const schedule = describeSchedule(ctx, p.householdId);
    const orders = listOrders(ctx, p.householdId, 200);
    const recipients = listRecipients(ctx, p.householdId);
    const failedJobs = listJobs(ctx, p.householdId, { limit: 20 }).filter((j) => j.status === "failed");
    const ai = aiStatus(ctx, p.householdId, settings);
    const fulfil = fulfillmentStatus(ctx, p.householdId);

    const attention: { level: "info" | "warn" | "error"; title: string; body: string; link: string }[] = [];
    if (settings.automation.paused) attention.push({ level: "warn", title: "Everything is paused", body: "No weekly run and no post will go out until you resume.", link: "/automation" });
    for (const o of orders.filter((o) => o.status === "needs_attention" || o.status === "failed")) {
      attention.push({ level: "error", title: `The postcard to ${o.recipientName} needs you`, body: o.lastError ?? "It could not be sent.", link: "/automation" });
    }
    for (const j of failedJobs.slice(0, 3)) attention.push({ level: "error", title: `${j.label} did not finish`, body: j.lastError ?? "It stopped unexpectedly.", link: "/automation" });
    if (Number(counts.held) > 0) attention.push({ level: "warn", title: `${counts.held} photograph${Number(counts.held) === 1 ? "" : "s"} on hold`, body: Number(counts.held) === 1 ? "Have a look before it can be shared." : "Have a look before they can be shared.", link: "/inbox?filter=held" });
    if (Number(counts.errors) > 0) attention.push({ level: "warn", title: `${counts.errors} file${Number(counts.errors) === 1 ? "" : "s"} could not be read`, body: "Open the inbox to retry or remove them.", link: "/inbox?filter=errors" });
    if (recipients.length === 0) attention.push({ level: "info", title: "Add someone to send to", body: "Postcards need at least one recipient.", link: "/recipients" });
    const usesRealPrinter = Object.values(fulfil.routing).some((v) => v !== "simulated");
    if (usesRealPrinter && !settings.consent.parentalConsentAt) attention.push({ level: "warn", title: "Parental consent is not confirmed", body: "Nothing can go to a real printer until you confirm it in Settings.", link: "/settings" });
    if (edition?.status === "failed") attention.push({ level: "error", title: "This week's run stopped", body: edition.error ?? "It will be retried.", link: "/automation" });

    let stage: PipelineStage = "Collect";
    if (edition) {
      stage = ({ collecting: "Collect", curating: "Curate", ready: "Approve", approved: "Deliver", sent: "Preserve", skipped: "Preserve", empty: "Collect", failed: "Curate" } as const)[edition.status];
      if (edition.status === "sent" && orders.some((o) => edition.postcards.some((c) => c.id === o.postcardId) && o.status !== "delivered")) stage = "Deliver";
    }
    const real = orders.filter((o) => o.mode === "live");
    return {
      child: (ctx.db.prepare("SELECT name FROM subjects WHERE household_id = ? ORDER BY created_at ASC LIMIT 1").get(p.householdId) as { name: string } | undefined)?.name ?? null,
      userName: p.userName,
      stage,
      edition,
      schedule,
      ai,
      counts: {
        memories: Number(counts.total),
        eligible: Number(counts.eligible),
        held: Number(counts.held),
        processing: Number(counts.processing),
        favorites: Number(counts.favorites),
        recipients: recipients.filter((r) => r.status === "active").length,
        postcards: orders.filter((o) => !["cancelled", "failed", "needs_attention", "pending"].includes(o.status)).length,
        delivered: orders.filter((o) => o.status === "delivered").length,
        realPostcards: real.filter((o) => !["cancelled", "failed", "needs_attention", "pending"].includes(o.status)).length,
        weeks: listEditions(ctx, p.householdId, 500).filter((e) => e.status === "sent" || e.status === "approved").length,
        lastImportAt: counts.lastImportAt,
      },
      recent: listMedia(ctx, p.householdId, { limit: 12, status: "ready" }).items,
      attention,
      upcoming: settings.automation.paused
        ? []
        : [
            { at: schedule.nextRunAt, label: "Collect, curate and design next week's postcards" },
            ...recipients
              .filter((r) => r.status === "active" && r.frequency !== "weekly")
              .map((r) => ({ at: schedule.nextRunAt, label: `${r.name} receives a card ${r.frequency === "monthly" ? "once a month" : "every two weeks"}` })),
          ],
      unread: listNotices(ctx, p.householdId, 50).filter((n) => !n.readAt).length,
    };
  });

  // ───────────── settings ─────────────
  app.get("/api/settings", async (req) => {
    const p = who(req);
    return { settings: redactSettings(getSettings(ctx, p.householdId)), webhookSecret: p.isDemo ? null : webhookSecret(ctx, p.householdId) };
  });

  app.patch("/api/settings", async (req) => {
    const p = who(req);
    const patch = SettingsPatch.parse(req.body);
    const current = getSettings(ctx, p.householdId);
    if (patch.automation?.autoSend && !current.consent.parentalConsentAt) throw badRequest("Confirm parental consent before turning on automatic sending.");
    const next = updateSettings(ctx, p.householdId, patch);
    audit(ctx, p.householdId, p.userName, "settings.updated", Object.keys(patch).join(", "));
    return { settings: redactSettings(next) };
  });

  app.post("/api/settings/consent", async (req) => {
    const p = who(req);
    const body = z.object({ granted: z.boolean() }).parse(req.body);
    const next = updateSettings(ctx, p.householdId, {
      consent: { parentalConsentAt: body.granted ? now() : null, parentalConsentBy: body.granted ? p.userName : null },
      ...(body.granted ? {} : { automation: { autoSend: false } }),
    });
    audit(ctx, p.householdId, p.userName, body.granted ? "consent.granted" : "consent.withdrawn");
    const released = body.granted ? releaseHeldOrders(ctx, p.householdId, p.userName) : 0;
    if (released) ctx.wake();
    return { settings: redactSettings(next), released };
  });

  app.get("/api/tokens", async (req) => ({ tokens: listApiTokens(ctx, who(req).householdId) }));
  app.post("/api/tokens", async (req) => {
    const p = who(req);
    const body = z.object({ name: z.string().trim().min(1, "Give the token a name.").max(60), kind: z.enum(["ingest", "api"]), contributor: z.string().trim().max(40).optional() }).parse(req.body);
    const created = createApiToken(ctx, p.householdId, body.name, body.kind, body.contributor);
    audit(ctx, p.householdId, p.userName, "token.created", `${body.kind}: ${body.name}`);
    // The token is shown exactly once; only its hash is stored.
    return { id: created.id, token: created.token };
  });
  app.delete("/api/tokens/:id", async (req) => {
    const p = who(req);
    revokeApiToken(ctx, p.householdId, (req.params as { id: string }).id);
    audit(ctx, p.householdId, p.userName, "token.revoked");
    return { ok: true };
  });

  app.get("/api/notices", async (req) => ({ notices: listNotices(ctx, who(req).householdId) }));
  app.post("/api/notices/read", async (req) => {
    markNoticesRead(ctx, who(req).householdId, z.object({ ids: z.array(z.string()).optional() }).parse(req.body ?? {}).ids);
    return { ok: true };
  });

  app.get("/api/costs", async (req) => costSummary(ctx, who(req).householdId));

  // ───────────── your data ─────────────
  app.get("/api/data/export", async (req, reply) => {
    const p = who(req);
    const hh = p.householdId;
    const out = new PassThrough();
    const zip = new Zip((err, chunk, final) => {
      if (err) out.destroy(err);
      else {
        out.write(Buffer.from(chunk));
        if (final) out.end();
      }
    });
    const addText = (name: string, text: string) => {
      const f = new ZipDeflate(name, { level: 6 });
      zip.add(f);
      f.push(Buffer.from(text), true);
    };
    const all = (sql: string) => ctx.db.prepare(sql).all(hh);
    addText(
      "afterglow.json",
      JSON.stringify(
        {
          exportedAt: now(),
          household: getSettings(ctx, hh).household,
          subjects: all("SELECT name, birth_date FROM subjects WHERE household_id = ?"),
          recipients: all("SELECT * FROM recipients WHERE household_id = ?"),
          media: all("SELECT id, kind, original_name, captured_at, imported_at, source, contributor, sharing, favorite, note, width, height, bytes FROM media WHERE household_id = ? AND deleted_at IS NULL"),
          analyses: all("SELECT a.media_id, a.provider, a.model, a.result_json FROM media_analysis a JOIN media m ON m.id = a.media_id WHERE m.household_id = ?"),
          milestones: all("SELECT * FROM milestones WHERE household_id = ?"),
          editions: all("SELECT * FROM editions WHERE household_id = ?"),
          postcards: all("SELECT id, edition_id, recipient_id, status, design_json, spec_id, provider, approved_at FROM postcards WHERE household_id = ?"),
          orders: all("SELECT * FROM orders WHERE household_id = ?"),
          costs: all("SELECT * FROM cost_events WHERE household_id = ?"),
          audit: all("SELECT at, actor, action, detail FROM audit_log WHERE household_id = ?"),
        },
        null,
        2,
      ),
    );
    reply.header("content-type", "application/zip").header("content-disposition", `attachment; filename="afterglow-export-${DateTime.now().toFormat("yyyy-MM-dd")}.zip"`);
    (async () => {
      const files = ctx.db.prepare("SELECT id, original_key, original_name, captured_at FROM media WHERE household_id = ? AND deleted_at IS NULL AND original_key != '' ORDER BY captured_at").all(hh) as { id: string; original_key: string; original_name: string; captured_at: string }[];
      for (const f of files) {
        const entry = new ZipPassThrough(`originals/${f.captured_at.slice(0, 10)}_${f.id}_${f.original_name.replace(/[^\w.-]+/g, "_")}`);
        zip.add(entry);
        entry.push(await ctx.storage.get(f.original_key), true);
        if (out.writableNeedDrain) await new Promise((r) => out.once("drain", r));
      }
      const cards = ctx.db.prepare("SELECT p.id, p.pdf_key, e.week_key FROM postcards p JOIN editions e ON e.id = p.edition_id WHERE p.household_id = ? AND p.pdf_key IS NOT NULL").all(hh) as { id: string; pdf_key: string; week_key: string }[];
      for (const c of cards) {
        if (!(await ctx.storage.exists(c.pdf_key))) continue;
        const entry = new ZipPassThrough(`postcards/${c.week_key}_${c.id}.pdf`);
        zip.add(entry);
        entry.push(await ctx.storage.get(c.pdf_key), true);
      }
      zip.end();
    })().catch((err) => out.destroy(err));
    audit(ctx, hh, p.userName, "data.exported");
    return reply.send(out);
  });

  app.delete("/api/data", async (req) => {
    const p = who(req);
    const body = z.object({ confirm: z.string() }).parse(req.body);
    if (body.confirm.trim().toLowerCase() !== "delete everything") throw badRequest("Type “delete everything” to confirm.");
    const open = ctx.db.prepare("SELECT COUNT(*) AS n FROM orders WHERE household_id = ? AND status = 'submitting'").get(p.householdId) as { n: number };
    if (open.n > 0) throw new HttpError(409, "A postcard is being handed to the printer right now. Try again in a minute.", "busy");
    await ctx.storage.removePrefix(`h/${p.householdId}`);
    ctx.db.transaction(() => {
      for (const table of ["orders", "postcards", "editions", "milestones", "media", "recipients", "jobs", "cost_events", "notices", "api_tokens", "subjects"]) {
        ctx.db.prepare(`DELETE FROM ${table} WHERE household_id = ?`).run(p.householdId);
      }
    })();
    audit(ctx, p.householdId, p.userName, "data.deleted", "all memories, recipients, postcards and tokens");
    return { ok: true };
  });
}
