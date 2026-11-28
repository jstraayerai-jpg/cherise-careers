import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import fsp from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { MediaSource, Sharing } from "../../../shared/types.ts";
import type { Principal } from "../auth.ts";
import type { Ctx } from "../context.ts";
import { enqueue } from "../jobs/queue.ts";
import { deleteMedia, getMedia, ingestFile, listMedia, mediaCounts, mediaFile, updateMedia, type IngestResult, type Variant } from "../media/repo.ts";
import { getSettings } from "../settings.ts";
import { badRequest, HttpError, notFound } from "../util.ts";
import { uploader, who } from "./app.ts";

const Patch = z.object({
  sharing: z.enum(["private", "eligible", "held"]).optional(),
  favorite: z.boolean().optional(),
  note: z.string().max(500).nullable().optional(),
  blockedRecipientIds: z.array(z.string()).max(50).optional(),
  capturedAt: z.string().optional(),
});

export function mediaRoutes(app: FastifyInstance, ctx: Ctx): void {
  const tmpdir = path.join(ctx.config.dataDir, "tmp");

  async function receive(req: FastifyRequest, p: Principal, source: MediaSource, sharingOverride?: Sharing) {
    if (!req.isMultipart()) throw badRequest("Send photographs as multipart/form-data with one or more `file` parts.");
    await fsp.mkdir(tmpdir, { recursive: true });
    const { files } = await req.saveRequestFiles({ tmpdir });
    if (files.length === 0) throw badRequest("No file was received.");
    const results: (IngestResult & { filename: string })[] = [];
    for (const f of files) {
      const field = (name: string) => {
        const v = f.fields[name];
        const one = Array.isArray(v) ? v[0] : v;
        return one && "value" in one && typeof one.value === "string" ? one.value : undefined;
      };
      // multipart moves temp files away on response; ingest needs to own the file, so copy the path out first
      const own = path.join(tmpdir, `in-${Date.now()}-${Math.random().toString(36).slice(2)}${path.extname(f.filename || "")}`);
      await fsp.rename(f.filepath, own).catch(async () => fsp.copyFile(f.filepath, own));
      const result = await ingestFile(ctx, p.householdId, {
        filePath: own,
        filename: f.filename || "photo.jpg",
        mime: f.mimetype,
        source,
        sourceRef: field("source_ref") ?? null,
        contributor: field("contributor") ?? p.contributor,
        capturedAtHint: field("captured_at") ?? null,
        sharing: sharingOverride,
      });
      if (result.outcome === "stored" && result.id) {
        enqueue(ctx, { householdId: p.householdId, type: "media.process", label: `Prepare ${f.filename}`, payload: { mediaId: result.id }, dedupeKey: `media.process:${result.id}` });
      }
      results.push({ ...result, filename: f.filename });
    }
    ctx.wake();
    return {
      results,
      stored: results.filter((r) => r.outcome === "stored" || r.outcome === "attached_live").length,
      duplicates: results.filter((r) => r.outcome === "duplicate" || r.outcome === "previously_deleted").length,
      rejected: results.filter((r) => r.outcome === "rejected").length,
    };
  }

  // ───────────── the archive ─────────────
  app.get("/api/media", async (req) => {
    const p = who(req);
    const q = z
      .object({
        sharing: z.enum(["private", "eligible", "held"]).optional(),
        favorite: z.string().optional(),
        kind: z.enum(["photo", "video"]).optional(),
        status: z.enum(["processing", "ready", "error"]).optional(),
        q: z.string().max(80).optional(),
        from: z.string().optional(),
        to: z.string().optional(),
        duplicates: z.string().optional(),
        duplicatesOf: z.string().optional(),
        limit: z.coerce.number().optional(),
        offset: z.coerce.number().optional(),
      })
      .parse(req.query);
    const page = listMedia(ctx, p.householdId, { ...q, favorite: q.favorite === "1", includeDuplicates: q.duplicates === "1" });
    return { ...page, counts: mediaCounts(ctx, p.householdId) };
  });

  app.get("/api/media/:id", async (req) => {
    const p = who(req);
    const id = (req.params as { id: string }).id;
    const media = getMedia(ctx, p.householdId, id);
    const group = media.duplicateOf ?? (media.duplicateCount > 0 ? media.id : null);
    return { media, duplicates: group ? listMedia(ctx, p.householdId, { duplicatesOf: group, limit: 30 }).items.filter((m) => m.id !== id) : [] };
  });

  /** Every byte of media goes through here, behind a session. There are no public file URLs. */
  app.get("/api/media/:id/file/:variant", async (req, reply: FastifyReply) => {
    const p = who(req);
    const { id, variant } = req.params as { id: string; variant: string };
    if (!["thumb", "display", "original", "live"].includes(variant)) throw notFound();
    const file = mediaFile(ctx, p.householdId, id, variant as Variant);
    const size = await ctx.storage.size(file.key).catch(() => {
      throw notFound("That file is missing from storage.");
    });
    reply.header("content-type", file.mime).header("cache-control", "private, max-age=604800, immutable").header("accept-ranges", "bytes");
    if (variant === "original") reply.header("content-disposition", `attachment; filename="${file.name.replace(/[^\w.-]+/g, "_")}"`);
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
    if (range && (range[1] || range[2])) {
      const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
      const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      if (start >= size || start > end) return reply.status(416).header("content-range", `bytes */${size}`).send();
      return reply.status(206).header("content-range", `bytes ${start}-${end}/${size}`).header("content-length", end - start + 1).send(ctx.storage.stream(file.key, { start, end }));
    }
    return reply.header("content-length", size).send(ctx.storage.stream(file.key));
  });

  app.post("/api/media/upload", async (req) => {
    const p = who(req);
    const sharing = (req.query as { sharing?: string }).sharing;
    return receive(req, p, p.isDemo ? "demo" : "upload", sharing === "eligible" || sharing === "private" ? sharing : undefined);
  });

  app.patch("/api/media/:id", async (req) => {
    const p = who(req);
    return { media: updateMedia(ctx, p.householdId, (req.params as { id: string }).id, Patch.parse(req.body)) };
  });

  app.post("/api/media/bulk", async (req) => {
    const p = who(req);
    const body = z.object({ ids: z.array(z.string()).min(1).max(500), patch: Patch.optional(), delete: z.boolean().optional() }).parse(req.body);
    const failed: { id: string; message: string }[] = [];
    for (const id of body.ids) {
      try {
        if (body.delete) await deleteMedia(ctx, p.householdId, id);
        else if (body.patch) updateMedia(ctx, p.householdId, id, body.patch);
      } catch (err) {
        failed.push({ id, message: err instanceof Error ? err.message : "failed" });
      }
    }
    return { ok: failed.length === 0, done: body.ids.length - failed.length, failed };
  });

  app.delete("/api/media/:id", async (req) => {
    const p = who(req);
    await deleteMedia(ctx, p.householdId, (req.params as { id: string }).id);
    return { ok: true };
  });

  app.post("/api/media/:id/reprocess", async (req) => {
    const p = who(req);
    const id = (req.params as { id: string }).id;
    getMedia(ctx, p.householdId, id);
    ctx.db.prepare("UPDATE media SET status = 'processing', error = NULL WHERE id = ?").run(id);
    enqueue(ctx, { householdId: p.householdId, type: "media.process", label: "Prepare photograph again", payload: { mediaId: id }, dedupeKey: `media.process:${id}`, requeue: true });
    ctx.wake();
    return { ok: true };
  });

  // ───────────── ingestion: the Mac companion, an iPhone Shortcut, or anything with a token ─────────────
  app.get("/api/ingest/ping", async (req) => {
    const p = uploader(req);
    const settings = getSettings(ctx, p.householdId);
    return { ok: true, household: settings.household.name, scope: p.scope, accepts: ["image/heic", "image/jpeg", "image/png", "video/quicktime", "video/mp4"], maxBytes: 800 * 1024 * 1024 };
  });

  /** Lets a companion skip uploads the server already has (or that the parent deleted). */
  app.post("/api/ingest/check", async (req) => {
    const p = uploader(req);
    const body = z.object({ sha256: z.array(z.string().regex(/^[0-9a-f]{64}$/)).max(2000) }).parse(req.body);
    if (body.sha256.length === 0) return { known: [] };
    const marks = body.sha256.map(() => "?").join(",");
    const rows = ctx.db
      .prepare(`SELECT sha256, live_sha256 FROM media WHERE household_id = ? AND (sha256 IN (${marks}) OR live_sha256 IN (${marks}))`)
      .all(p.householdId, ...body.sha256, ...body.sha256) as { sha256: string; live_sha256: string | null }[];
    const asked = new Set(body.sha256);
    return { known: [...new Set(rows.flatMap((r) => [r.sha256, r.live_sha256]).filter((h): h is string => !!h && asked.has(h)))] };
  });

  app.post("/api/ingest", { config: { rateLimit: { max: 600, timeWindow: "1 minute" } } }, async (req) => {
    const p = uploader(req);
    if (p.isDemo) throw new HttpError(403, "The demonstration does not accept real photographs.", "demo");
    const hinted = String(req.headers["x-afterglow-source"] ?? "").toLowerCase();
    const source: MediaSource = hinted === "shortcut" ? "shortcut" : hinted === "companion" ? "companion" : p.scope === "ingest" ? "companion" : "api";
    return receive(req, p, source);
  });

  app.get("/api/ingest/status", async (req) => {
    const p = who(req);
    const bySource = ctx.db
      .prepare("SELECT source, COUNT(*) AS n, MAX(imported_at) AS last FROM media WHERE household_id = ? AND deleted_at IS NULL GROUP BY source")
      .all(p.householdId) as { source: string; n: number; last: string }[];
    const byContributor = ctx.db
      .prepare("SELECT COALESCE(contributor, 'unknown') AS contributor, COUNT(*) AS n FROM media WHERE household_id = ? AND deleted_at IS NULL GROUP BY contributor")
      .all(p.householdId);
    return { counts: mediaCounts(ctx, p.householdId), bySource, byContributor, endpoint: `${ctx.config.baseUrl}/api/ingest` };
  });
}
