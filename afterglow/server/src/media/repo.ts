import fs from "node:fs";
import fsp from "node:fs/promises";
import crypto from "node:crypto";
import path from "node:path";
import type { Media, MediaAnalysis, MediaKind, MediaMetrics, MediaSource, Sharing } from "../../../shared/types.ts";
import type { Ctx } from "../context.ts";
import { getSettings } from "../settings.ts";
import { HttpError, newId, notFound, now, parseJson } from "../util.ts";
import { kindOf } from "./process.ts";

export interface IngestInput {
  /** Path of a temporary file holding the upload (it is moved into storage). */
  filePath: string;
  filename: string;
  mime: string;
  source: MediaSource;
  sourceRef?: string | null;
  contributor?: string | null;
  /** Used only when the file itself carries no capture date. */
  capturedAtHint?: string | null;
  sharing?: Sharing;
}

export interface IngestResult {
  id: string | null;
  outcome: "stored" | "duplicate" | "previously_deleted" | "attached_live" | "rejected";
  message: string;
}

async function hashFile(file: string): Promise<{ sha: string; bytes: number }> {
  const hash = crypto.createHash("sha256");
  let bytes = 0;
  for await (const chunk of fs.createReadStream(file)) {
    hash.update(chunk as Buffer);
    bytes += (chunk as Buffer).length;
  }
  return { sha: hash.digest("hex"), bytes };
}

const stem = (name: string) => path.basename(name, path.extname(name)).toLowerCase();

/**
 * Accept one file. Safe to call repeatedly with the same bytes: the content hash makes
 * re-imports a no-op, and a photograph the parent deleted is never resurrected by a sync.
 */
export async function ingestFile(ctx: Ctx, householdId: string, input: IngestInput): Promise<IngestResult> {
  const kind = kindOf(input.filename, input.mime);
  if (!kind) {
    await fsp.rm(input.filePath, { force: true });
    return { id: null, outcome: "rejected", message: `${input.filename} is not a photograph or video Afterglow can read.` };
  }
  const { sha, bytes } = await hashFile(input.filePath);
  if (bytes === 0) {
    await fsp.rm(input.filePath, { force: true });
    return { id: null, outcome: "rejected", message: `${input.filename} is empty.` };
  }
  const existing = ctx.db
    .prepare("SELECT id, deleted_at FROM media WHERE household_id = ? AND (sha256 = ? OR live_sha256 = ?) ORDER BY deleted_at IS NOT NULL LIMIT 1")
    .get(householdId, sha, sha) as { id: string; deleted_at: string | null } | undefined;
  if (existing) {
    await fsp.rm(input.filePath, { force: true });
    return existing.deleted_at
      ? { id: existing.id, outcome: "previously_deleted", message: "You deleted this one before, so it was not imported again." }
      : { id: existing.id, outcome: "duplicate", message: "Already in your archive." };
  }

  const settings = getSettings(ctx, householdId);
  const id = newId("med");
  const ext = (path.extname(input.filename) || (kind === "video" ? ".mov" : ".jpg")).toLowerCase().replace(/[^.a-z0-9]/g, "");
  const base = `h/${householdId}`;

  // Live Photos arrive as a still plus a short .MOV with the same name. Keep them as one memory.
  if (kind === "video" && bytes < 12 * 1024 * 1024) {
    const still = ctx.db
      .prepare(
        `SELECT id FROM media WHERE household_id = ? AND kind = 'photo' AND deleted_at IS NULL AND live_video_key IS NULL
         AND lower(original_name) GLOB ? AND imported_at > ? ORDER BY imported_at DESC LIMIT 1`,
      )
      .get(householdId, `${stem(input.filename).replace(/[[\]*?]/g, "?")}.*`, new Date(Date.now() - 36 * 3600e3).toISOString()) as { id: string } | undefined;
    if (still) {
      const key = `${base}/live/${still.id}${ext}`;
      await ctx.storage.putFile(key, input.filePath);
      ctx.db.prepare("UPDATE media SET live_video_key = ?, live_sha256 = ? WHERE id = ?").run(key, sha, still.id);
      return { id: still.id, outcome: "attached_live", message: "Kept as the moving half of a Live Photo." };
    }
  }

  const originalKey = `${base}/original/${id}${ext}`;
  await ctx.storage.putFile(originalKey, input.filePath);
  const hint = input.capturedAtHint && !Number.isNaN(Date.parse(input.capturedAtHint)) ? new Date(input.capturedAtHint).toISOString() : now();
  const sharing: Sharing = kind === "video" ? "private" : (input.sharing ?? settings.privacy.defaultSharing[input.source] ?? "private");
  ctx.db
    .prepare(
      `INSERT INTO media (id, household_id, kind, status, sha256, original_key, original_name, mime, bytes, captured_at, imported_at, source, source_ref, contributor, sharing)
       VALUES (?, ?, ?, 'processing', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(id, householdId, kind, sha, originalKey, input.filename.slice(0, 200), input.mime || "application/octet-stream", bytes, hint, now(), input.source, input.sourceRef ?? null, input.contributor ?? null, sharing);

  // A Live Photo's still may arrive after its video: adopt the orphan clip.
  if (kind === "photo") {
    const clip = ctx.db
      .prepare(
        `SELECT id, original_key, sha256 FROM media WHERE household_id = ? AND kind = 'video' AND deleted_at IS NULL AND bytes < ?
         AND lower(original_name) GLOB ? AND imported_at > ? AND (duration_ms IS NULL OR duration_ms <= 4000) LIMIT 1`,
      )
      .get(householdId, 12 * 1024 * 1024, `${stem(input.filename).replace(/[[\]*?]/g, "?")}.*`, new Date(Date.now() - 36 * 3600e3).toISOString()) as { id: string; original_key: string; sha256: string } | undefined;
    if (clip) {
      // The clip stops being its own item: its row goes, and its hash moves onto the still.
      ctx.db.prepare("DELETE FROM media WHERE id = ?").run(clip.id);
      ctx.db.prepare("UPDATE media SET live_video_key = ?, live_sha256 = ? WHERE id = ?").run(clip.original_key, clip.sha256, id);
    }
  }
  return { id, outcome: "stored", message: "Added to your archive." };
}

// ───────────────────────────── reading ─────────────────────────────

interface Row {
  id: string;
  kind: MediaKind;
  status: Media["status"];
  error: string | null;
  original_name: string;
  mime: string;
  bytes: number;
  width: number;
  height: number;
  duration_ms: number | null;
  live_video_key: string | null;
  captured_at: string;
  imported_at: string;
  source: MediaSource;
  contributor: string | null;
  sharing: Sharing;
  held_reason: string | null;
  favorite: number;
  note: string | null;
  duplicate_of: string | null;
  metrics_json: string | null;
}

const COLUMNS =
  "id, kind, status, error, original_name, mime, bytes, width, height, duration_ms, live_video_key, captured_at, imported_at, source, contributor, sharing, held_reason, favorite, note, duplicate_of, metrics_json";

function hydrate(ctx: Ctx, rows: Row[]): Media[] {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const marks = ids.map(() => "?").join(",");
  const analysis = new Map<string, MediaAnalysis>();
  for (const a of ctx.db.prepare(`SELECT media_id, result_json FROM media_analysis WHERE media_id IN (${marks}) ORDER BY created_at ASC`).all(...ids) as { media_id: string; result_json: string }[]) {
    analysis.set(a.media_id, parseJson<MediaAnalysis>(a.result_json, null as never));
  }
  const blocks = new Map<string, string[]>();
  for (const b of ctx.db.prepare(`SELECT media_id, recipient_id FROM media_blocks WHERE media_id IN (${marks})`).all(...ids) as { media_id: string; recipient_id: string }[]) {
    blocks.set(b.media_id, [...(blocks.get(b.media_id) ?? []), b.recipient_id]);
  }
  const dupes = new Map<string, number>();
  for (const d of ctx.db.prepare(`SELECT duplicate_of AS id, COUNT(*) AS n FROM media WHERE duplicate_of IN (${marks}) AND deleted_at IS NULL GROUP BY duplicate_of`).all(...ids) as { id: string; n: number }[]) {
    dupes.set(d.id, d.n);
  }
  const used = new Map<string, number>();
  for (const u of ctx.db
    .prepare(`SELECT pm.media_id AS id, COUNT(*) AS n FROM postcard_media pm JOIN postcards p ON p.id = pm.postcard_id WHERE pm.media_id IN (${marks}) AND p.status IN ('approved','ordered') GROUP BY pm.media_id`)
    .all(...ids) as { id: string; n: number }[]) {
    used.set(u.id, u.n);
  }
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    status: r.status,
    error: r.error,
    originalName: r.original_name,
    mime: r.mime,
    bytes: r.bytes,
    width: r.width,
    height: r.height,
    durationMs: r.duration_ms,
    isLive: !!r.live_video_key,
    capturedAt: r.captured_at,
    importedAt: r.imported_at,
    source: r.source,
    contributor: r.contributor,
    sharing: r.sharing,
    favorite: !!r.favorite,
    note: r.note,
    duplicateOf: r.duplicate_of,
    duplicateCount: dupes.get(r.id) ?? 0,
    metrics: parseJson<MediaMetrics | null>(r.metrics_json, null),
    analysis: analysis.get(r.id) ?? null,
    heldReason: r.held_reason,
    blockedRecipientIds: blocks.get(r.id) ?? [],
    usedOn: used.get(r.id) ?? 0,
  }));
}

export interface MediaQuery {
  sharing?: Sharing;
  favorite?: boolean;
  kind?: MediaKind;
  status?: Media["status"];
  q?: string;
  from?: string;
  to?: string;
  includeDuplicates?: boolean;
  duplicatesOf?: string;
  ids?: string[];
  limit?: number;
  offset?: number;
}

export function listMedia(ctx: Ctx, householdId: string, query: MediaQuery = {}): { items: Media[]; total: number } {
  const where = ["m.household_id = ?", "m.deleted_at IS NULL"];
  const args: unknown[] = [householdId];
  if (query.sharing) (where.push("m.sharing = ?"), args.push(query.sharing));
  if (query.favorite) where.push("m.favorite = 1");
  if (query.kind) (where.push("m.kind = ?"), args.push(query.kind));
  if (query.status) (where.push("m.status = ?"), args.push(query.status));
  if (query.from) (where.push("m.captured_at >= ?"), args.push(query.from));
  if (query.to) (where.push("m.captured_at < ?"), args.push(query.to));
  if (query.duplicatesOf) (where.push("(m.duplicate_of = ? OR m.id = ?)"), args.push(query.duplicatesOf, query.duplicatesOf));
  else if (!query.includeDuplicates && !query.ids) where.push("m.duplicate_of IS NULL");
  if (query.ids) {
    if (query.ids.length === 0) return { items: [], total: 0 };
    where.push(`m.id IN (${query.ids.map(() => "?").join(",")})`);
    args.push(...query.ids);
  }
  if (query.q?.trim()) {
    const like = `%${query.q.trim().toLowerCase().replace(/[%_]/g, "")}%`;
    where.push(
      "(lower(coalesce(m.note,'')) LIKE ? OR lower(m.original_name) LIKE ? OR EXISTS (SELECT 1 FROM media_analysis a WHERE a.media_id = m.id AND lower(a.result_json) LIKE ?))",
    );
    args.push(like, like, like);
  }
  const clause = where.join(" AND ");
  const total = (ctx.db.prepare(`SELECT COUNT(*) AS n FROM media m WHERE ${clause}`).get(...args) as { n: number }).n;
  const limit = Math.min(500, Math.max(1, query.limit ?? 200));
  const rows = ctx.db
    .prepare(`SELECT ${COLUMNS.split(", ").map((c) => `m.${c}`).join(", ")} FROM media m WHERE ${clause} ORDER BY m.captured_at DESC, m.id DESC LIMIT ? OFFSET ?`)
    .all(...args, limit, Math.max(0, query.offset ?? 0)) as Row[];
  return { items: hydrate(ctx, rows), total };
}

export function getMedia(ctx: Ctx, householdId: string, id: string): Media {
  const row = ctx.db.prepare(`SELECT ${COLUMNS} FROM media WHERE id = ? AND household_id = ? AND deleted_at IS NULL`).get(id, householdId) as Row | undefined;
  if (!row) throw notFound("That memory is no longer in the archive.");
  return hydrate(ctx, [row])[0];
}

export type Variant = "thumb" | "display" | "original" | "print" | "live";

export function mediaFile(ctx: Ctx, householdId: string, id: string, variant: Variant): { key: string; mime: string; name: string } {
  const row = ctx.db
    .prepare("SELECT kind, original_key, original_name, mime, master_key, display_key, thumb_key, live_video_key FROM media WHERE id = ? AND household_id = ? AND deleted_at IS NULL")
    .get(id, householdId) as { kind: MediaKind; original_key: string; original_name: string; mime: string; master_key: string | null; display_key: string | null; thumb_key: string | null; live_video_key: string | null } | undefined;
  if (!row) throw notFound();
  if (variant === "thumb" || variant === "display") {
    const key = variant === "thumb" ? (row.thumb_key ?? row.display_key) : (row.display_key ?? row.thumb_key);
    if (!key) throw new HttpError(404, "Still being prepared.", "not_ready");
    return { key, mime: "image/jpeg", name: `${id}.jpg` };
  }
  if (variant === "live") {
    if (!row.live_video_key) throw notFound();
    return { key: row.live_video_key, mime: "video/quicktime", name: `${id}.mov` };
  }
  if (variant === "print" && row.kind === "photo") return { key: row.master_key ?? row.original_key, mime: row.master_key ? "image/jpeg" : row.mime, name: row.original_name };
  return { key: row.original_key, mime: row.mime, name: row.original_name };
}

export interface MediaPatch {
  sharing?: Sharing;
  favorite?: boolean;
  note?: string | null;
  blockedRecipientIds?: string[];
  capturedAt?: string;
}

export function updateMedia(ctx: Ctx, householdId: string, id: string, patch: MediaPatch): Media {
  const row = ctx.db.prepare("SELECT kind, sharing FROM media WHERE id = ? AND household_id = ? AND deleted_at IS NULL").get(id, householdId) as { kind: MediaKind; sharing: Sharing } | undefined;
  if (!row) throw notFound();
  ctx.db.transaction(() => {
    if (patch.sharing) {
      if (patch.sharing === "eligible" && row.kind === "video") throw new HttpError(400, "Videos stay in the private archive — postcards carry photographs.", "video_not_shareable");
      // Clearing a hold is a human decision, so the reason is cleared with it.
      ctx.db.prepare("UPDATE media SET sharing = ?, held_reason = CASE WHEN ? = 'held' THEN held_reason ELSE NULL END WHERE id = ?").run(patch.sharing, patch.sharing, id);
    }
    if (patch.favorite != null) ctx.db.prepare("UPDATE media SET favorite = ? WHERE id = ?").run(patch.favorite ? 1 : 0, id);
    if (patch.note !== undefined) ctx.db.prepare("UPDATE media SET note = ? WHERE id = ?").run(patch.note?.trim().slice(0, 500) || null, id);
    if (patch.capturedAt && !Number.isNaN(Date.parse(patch.capturedAt))) ctx.db.prepare("UPDATE media SET captured_at = ? WHERE id = ?").run(new Date(patch.capturedAt).toISOString(), id);
    if (patch.blockedRecipientIds) {
      ctx.db.prepare("DELETE FROM media_blocks WHERE media_id = ?").run(id);
      const ins = ctx.db.prepare("INSERT OR IGNORE INTO media_blocks (media_id, recipient_id) SELECT ?, id FROM recipients WHERE id = ? AND household_id = ?");
      for (const rid of patch.blockedRecipientIds) ins.run(id, rid, householdId);
    }
  })();
  return getMedia(ctx, householdId, id);
}

/** Deleting removes every stored file. The content hash stays behind as a tombstone so a sync cannot bring it back. */
export async function deleteMedia(ctx: Ctx, householdId: string, id: string): Promise<void> {
  const row = ctx.db
    .prepare("SELECT original_key, master_key, display_key, thumb_key, live_video_key FROM media WHERE id = ? AND household_id = ? AND deleted_at IS NULL")
    .get(id, householdId) as Record<string, string | null> | undefined;
  if (!row) throw notFound();
  const inUse = ctx.db.prepare("SELECT COUNT(*) AS n FROM postcard_media pm JOIN postcards p ON p.id = pm.postcard_id WHERE pm.media_id = ? AND p.status = 'draft'").get(id) as { n: number };
  if (inUse.n > 0) throw new HttpError(409, "This photograph is on a postcard waiting for review. Replace it there first.", "in_use");
  for (const key of Object.values(row)) if (key) await ctx.storage.remove(key);
  ctx.db.transaction(() => {
    ctx.db.prepare("UPDATE media SET duplicate_of = NULL WHERE duplicate_of = ?").run(id);
    ctx.db.prepare("DELETE FROM media_analysis WHERE media_id = ?").run(id);
    ctx.db
      .prepare(
        "UPDATE media SET deleted_at = ?, original_key = '', master_key = NULL, display_key = NULL, thumb_key = NULL, live_video_key = NULL, note = NULL, metrics_json = NULL, exif_json = NULL, phash = NULL, original_name = 'deleted' WHERE id = ?",
      )
      .run(now(), id);
  })();
}

export function mediaCounts(ctx: Ctx, householdId: string) {
  return ctx.db
    .prepare(
      `SELECT COUNT(*) AS total,
        SUM(CASE WHEN sharing = 'eligible' AND duplicate_of IS NULL THEN 1 ELSE 0 END) AS eligible,
        SUM(CASE WHEN sharing = 'private' THEN 1 ELSE 0 END) AS private,
        SUM(CASE WHEN sharing = 'held' THEN 1 ELSE 0 END) AS held,
        SUM(CASE WHEN favorite = 1 THEN 1 ELSE 0 END) AS favorites,
        SUM(CASE WHEN status = 'processing' THEN 1 ELSE 0 END) AS processing,
        SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) AS errors,
        SUM(CASE WHEN duplicate_of IS NOT NULL THEN 1 ELSE 0 END) AS duplicates,
        SUM(CASE WHEN kind = 'video' THEN 1 ELSE 0 END) AS videos,
        COALESCE(SUM(bytes), 0) AS bytes,
        MAX(imported_at) AS lastImportAt
       FROM media WHERE household_id = ? AND deleted_at IS NULL`,
    )
    .get(householdId) as Record<string, number | string | null>;
}
