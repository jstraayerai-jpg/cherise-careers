/**
 * Turns an uploaded original into what the rest of Afterglow needs: an upright
 * full-resolution master for print, screen-sized derivatives with all metadata
 * removed, a capture date, a perceptual hash for duplicate detection, and a few cheap
 * quality measurements. No network calls happen here.
 */
import sharp from "sharp";
import exifr from "exifr";
import { DateTime } from "luxon";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { FocusPoint, MediaKind, MediaMetrics } from "../../../shared/types.ts";
import type { Ctx } from "../context.ts";
import { getSettings } from "../settings.ts";
import { clamp, errorMessage, now } from "../util.ts";

const run = promisify(execFile);

const HEIC = /\.(heic|heif)$/i;
const VIDEO = /\.(mov|mp4|m4v|avi|3gp)$/i;
const PHOTO = /\.(jpe?g|png|webp|heic|heif|tiff?|avif|gif)$/i;

export function kindOf(filename: string, mime: string): MediaKind | null {
  if (mime.startsWith("video/") || VIDEO.test(filename)) return "video";
  if (mime.startsWith("image/") || PHOTO.test(filename)) return "photo";
  return null;
}

export function isHeic(filename: string, mime: string, head?: Buffer): boolean {
  if (/heic|heif/i.test(mime) || HEIC.test(filename)) return true;
  // ISO-BMFF brand check: ....ftypheic / heix / mif1 / msf1
  if (head && head.length >= 12 && head.toString("latin1", 4, 8) === "ftyp") {
    return /^(heic|heix|hevc|hevx|mif1|msf1|heim|heis)$/.test(head.toString("latin1", 8, 12));
  }
  return false;
}

export async function decodeHeic(buffer: Buffer): Promise<Buffer> {
  // libheif (WASM) decodes HEVC stills; prebuilt libvips cannot. Rotation boxes are applied by the decoder.
  const { default: convert } = (await import("heic-convert")) as { default: (o: { buffer: Buffer; format: "JPEG" | "PNG"; quality: number }) => Promise<ArrayBuffer> };
  const out = await convert({ buffer, format: "JPEG", quality: 0.93 });
  return Buffer.from(out);
}

/** 64-bit difference hash: robust to resizing and recompression, cheap to compare. */
export async function differenceHash(image: Buffer): Promise<string> {
  const { data } = await sharp(image).greyscale().resize(9, 8, { fit: "fill" }).raw().toBuffer({ resolveWithObject: true });
  let bits = "";
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits += data[y * 9 + x] < data[y * 9 + x + 1] ? "1" : "0";
  let hex = "";
  for (let i = 0; i < 64; i += 4) hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
  return hex;
}

export function hammingDistance(a: string, b: string): number {
  if (a.length !== b.length) return 64;
  let d = 0;
  for (let i = 0; i < a.length; i++) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (x) {
      d += x & 1;
      x >>= 1;
    }
  }
  return d;
}

/** Where the eye goes. Two strip crops with libvips' attention strategy give x and y. */
async function focalPoint(small: Buffer, w: number, h: number): Promise<FocusPoint> {
  try {
    const stripW = Math.max(8, Math.round(w / 3));
    const stripH = Math.max(8, Math.round(h / 3));
    const [vx, vy] = await Promise.all([
      sharp(small).resize(stripW, h, { fit: "cover", position: sharp.strategy.attention }).toBuffer({ resolveWithObject: true }),
      sharp(small).resize(w, stripH, { fit: "cover", position: sharp.strategy.attention }).toBuffer({ resolveWithObject: true }),
    ]);
    const left = Math.abs((vx.info as { cropOffsetLeft?: number }).cropOffsetLeft ?? (w - stripW) / 2);
    const top = Math.abs((vy.info as { cropOffsetTop?: number }).cropOffsetTop ?? (h - stripH) / 2);
    // pull gently towards the centre: attention is a hint, not a face detector
    const x = 0.5 + ((left + stripW / 2) / w - 0.5) * 0.85;
    const y = 0.5 + ((top + stripH / 2) / h - 0.5) * 0.85;
    return { x: clamp(x, 0.1, 0.9), y: clamp(y, 0.1, 0.9) };
  } catch {
    return { x: 0.5, y: 0.45 };
  }
}

export async function measure(thumb: Buffer, fullWidth: number, fullHeight: number): Promise<MediaMetrics> {
  const meta = await sharp(thumb).metadata();
  const stats = await sharp(thumb).stats();
  const grey = await sharp(thumb).greyscale().stats();
  const mean = grey.channels[0].mean / 255;
  const stdev = grey.channels[0].stdev / 255;
  // libvips reports the standard deviation of a Laplacian; squash it to 0..1
  const sharpness = clamp(stats.sharpness / (stats.sharpness + 1.2), 0, 1);
  return {
    sharpness: Number(sharpness.toFixed(3)),
    exposure: Number(mean.toFixed(3)),
    contrast: Number(clamp(stdev / 0.3, 0, 1).toFixed(3)),
    megapixels: Number(((fullWidth * fullHeight) / 1e6).toFixed(2)),
    focus: await focalPoint(thumb, meta.width ?? 1, meta.height ?? 1),
    dominant: stats.dominant,
  };
}

interface ExifFacts {
  capturedAt: string | null;
  camera: string | null;
  lens: string | null;
  location: { lat: number; lon: number } | null;
}

export async function readExif(buffer: Buffer, timezone: string, keepLocation: boolean): Promise<ExifFacts> {
  try {
    const tags = await exifr.parse(buffer, { reviveValues: false, gps: keepLocation, pick: undefined });
    if (!tags) return { capturedAt: null, camera: null, lens: null, location: null };
    const raw: string | undefined = tags.DateTimeOriginal ?? tags.CreateDate ?? tags.DateTime;
    let capturedAt: string | null = null;
    if (typeof raw === "string") {
      const offset: string | undefined = tags.OffsetTimeOriginal ?? tags.OffsetTime;
      const dt = DateTime.fromFormat(raw.trim().slice(0, 19), "yyyy:MM:dd HH:mm:ss", { zone: offset && /^[+-]\d\d:\d\d$/.test(offset) ? `UTC${offset}` : timezone });
      if (dt.isValid) capturedAt = dt.toUTC().toISO();
    }
    const camera = [tags.Make, tags.Model].filter((v) => typeof v === "string").join(" ").trim() || null;
    let location: ExifFacts["location"] = null;
    if (keepLocation && typeof tags.latitude === "number" && typeof tags.longitude === "number") {
      location = { lat: Number(tags.latitude.toFixed(5)), lon: Number(tags.longitude.toFixed(5)) };
    }
    return { capturedAt, camera, lens: typeof tags.LensModel === "string" ? tags.LensModel : null, location };
  } catch {
    return { capturedAt: null, camera: null, lens: null, location: null };
  }
}

let ffmpegAvailable: boolean | null = null;
export async function hasFfmpeg(): Promise<boolean> {
  if (ffmpegAvailable != null) return ffmpegAvailable;
  try {
    await run("ffprobe", ["-version"]);
    await run("ffmpeg", ["-version"]);
    ffmpegAvailable = true;
  } catch {
    ffmpegAvailable = false;
  }
  return ffmpegAvailable;
}

async function probeVideo(file: string): Promise<{ width: number; height: number; durationMs: number; createdAt: string | null }> {
  const { stdout } = await run("ffprobe", ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", file]);
  const info = JSON.parse(stdout) as { streams?: { codec_type: string; width?: number; height?: number; tags?: Record<string, string>; side_data_list?: { rotation?: number }[] }[]; format?: { duration?: string; tags?: Record<string, string> } };
  const v = info.streams?.find((s) => s.codec_type === "video");
  const rotation = Math.abs(Number(v?.side_data_list?.find((s) => s.rotation != null)?.rotation ?? v?.tags?.rotate ?? 0));
  const swap = rotation === 90 || rotation === 270;
  const created = info.format?.tags?.["com.apple.quicktime.creationdate"] ?? info.format?.tags?.creation_time ?? null;
  const createdAt = created && !Number.isNaN(Date.parse(created)) ? new Date(created).toISOString() : null;
  return {
    width: (swap ? v?.height : v?.width) ?? 0,
    height: (swap ? v?.width : v?.height) ?? 0,
    durationMs: Math.round(Number(info.format?.duration ?? 0) * 1000),
    createdAt,
  };
}

interface MediaRow {
  id: string;
  household_id: string;
  kind: MediaKind;
  original_key: string;
  original_name: string;
  mime: string;
  captured_at: string;
  favorite: number;
  source: string;
}

/** Idempotent: safe to run again after a crash or a failed attempt. */
export async function processMedia(ctx: Ctx, mediaId: string): Promise<void> {
  const row = ctx.db.prepare("SELECT id, household_id, kind, original_key, original_name, mime, captured_at, favorite, source FROM media WHERE id = ? AND deleted_at IS NULL").get(mediaId) as MediaRow | undefined;
  if (!row) return;
  const settings = getSettings(ctx, row.household_id);
  const base = `h/${row.household_id}`;
  try {
    if (row.kind === "video") {
      await processVideo(ctx, row, base);
    } else {
      await processPhoto(ctx, row, base, settings.household.timezone, settings.privacy.keepLocation);
    }
  } catch (err) {
    ctx.db.prepare("UPDATE media SET status = 'error', error = ? WHERE id = ?").run(`This file could not be read (${errorMessage(err).slice(0, 180)}).`, mediaId);
    throw err;
  }
}

async function processPhoto(ctx: Ctx, row: MediaRow, base: string, timezone: string, keepLocation: boolean): Promise<void> {
  const original = await ctx.storage.get(row.original_key);
  const exif = await readExif(original, timezone, keepLocation);

  let masterKey: string | null = null;
  let source = original;
  if (isHeic(row.original_name, row.mime, original.subarray(0, 16))) {
    source = await decodeHeic(original);
    masterKey = `${base}/master/${row.id}.jpg`;
    await ctx.storage.put(masterKey, source);
  }

  // .rotate() with no argument applies the EXIF orientation, so everything downstream is upright.
  const upright = sharp(source, { failOn: "error" }).rotate();
  const meta = await upright.clone().toBuffer({ resolveWithObject: true }).then((r) => r.info);
  const width = meta.width;
  const height = meta.height;

  // Derivatives are re-encoded without any metadata: no GPS, no device serials, no faces regions.
  const display = await sharp(source).rotate().resize(1800, 1800, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 84, mozjpeg: true }).toBuffer();
  const thumb = await sharp(display).resize(640, 640, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 78, mozjpeg: true }).toBuffer();
  const displayKey = `${base}/display/${row.id}.jpg`;
  const thumbKey = `${base}/thumb/${row.id}.jpg`;
  await ctx.storage.put(displayKey, display);
  await ctx.storage.put(thumbKey, thumb);

  const metrics = await measure(thumb, width, height);
  const phash = await differenceHash(thumb);
  const capturedAt = exif.capturedAt ?? row.captured_at;
  const exifJson = JSON.stringify({ camera: exif.camera, lens: exif.lens, ...(exif.location ? { location: exif.location } : {}), hadCaptureDate: !!exif.capturedAt });

  ctx.db
    .prepare(
      `UPDATE media SET status = 'ready', error = NULL, width = ?, height = ?, master_key = ?, display_key = ?, thumb_key = ?,
       phash = ?, metrics_json = ?, exif_json = ?, captured_at = ? WHERE id = ?`,
    )
    .run(width, height, masterKey, displayKey, thumbKey, phash, JSON.stringify(metrics), exifJson, capturedAt, row.id);

  linkDuplicates(ctx, row.household_id, row.id);
}

async function processVideo(ctx: Ctx, row: MediaRow, base: string): Promise<void> {
  if (!(await hasFfmpeg())) {
    ctx.db.prepare("UPDATE media SET status = 'ready', error = NULL WHERE id = ?").run(row.id);
    return;
  }
  const file = ctx.storage.path(row.original_key);
  const info = await probeVideo(file);
  const tmp = path.join(os.tmpdir(), `afterglow-poster-${row.id}.jpg`);
  let displayKey: string | null = null;
  let thumbKey: string | null = null;
  try {
    const at = Math.min(1, info.durationMs / 2000).toFixed(2);
    await run("ffmpeg", ["-y", "-v", "error", "-ss", at, "-i", file, "-frames:v", "1", "-q:v", "3", tmp]);
    const poster = await fsp.readFile(tmp);
    const display = await sharp(poster).resize(1920, 1920, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 84 }).toBuffer();
    const thumb = await sharp(display).resize(640, 640, { fit: "inside" }).jpeg({ quality: 78 }).toBuffer();
    displayKey = `${base}/display/${row.id}.jpg`;
    thumbKey = `${base}/thumb/${row.id}.jpg`;
    await ctx.storage.put(displayKey, display);
    await ctx.storage.put(thumbKey, thumb);
  } finally {
    await fsp.rm(tmp, { force: true });
  }
  ctx.db
    .prepare("UPDATE media SET status = 'ready', error = NULL, width = ?, height = ?, duration_ms = ?, display_key = ?, thumb_key = ?, captured_at = ? WHERE id = ?")
    .run(info.width, info.height, info.durationMs, displayKey, thumbKey, info.createdAt ?? row.captured_at, row.id);
}

const NEAR_DUPLICATE_BITS = 6; // of 64
const BURST_BITS = 12;
const BURST_WINDOW_MS = 8_000;
const SAME_SCENE_WINDOW_MS = 2 * 3600e3;

/**
 * Groups near-identical photographs (bursts, re-saved copies, the same shot sent by two
 * family members). The sharpest — or a favourite — represents the group; the rest are
 * kept in the archive but stay out of the way.
 */
export function linkDuplicates(ctx: Ctx, householdId: string, mediaId: string): void {
  type Row = { id: string; phash: string; captured_at: string; duplicate_of: string | null; favorite: number; metrics_json: string | null };
  const me = ctx.db.prepare("SELECT id, phash, captured_at, duplicate_of, favorite, metrics_json FROM media WHERE id = ?").get(mediaId) as Row | undefined;
  if (!me?.phash) return;
  const t = Date.parse(me.captured_at);
  const others = ctx.db
    .prepare(
      `SELECT id, phash, captured_at, duplicate_of, favorite, metrics_json FROM media
       WHERE household_id = ? AND id != ? AND kind = 'photo' AND status = 'ready' AND deleted_at IS NULL AND phash IS NOT NULL
         AND captured_at BETWEEN ? AND ?`,
    )
    .all(householdId, mediaId, new Date(t - SAME_SCENE_WINDOW_MS).toISOString(), new Date(t + SAME_SCENE_WINDOW_MS).toISOString()) as Row[];
  let match: Row | null = null;
  let best = 65;
  for (const o of others) {
    const d = hammingDistance(me.phash, o.phash);
    const gap = Math.abs(Date.parse(o.captured_at) - t);
    const limit = gap <= BURST_WINDOW_MS ? BURST_BITS : NEAR_DUPLICATE_BITS;
    if (d <= limit && d < best) {
      best = d;
      match = o;
    }
  }
  if (!match) return;
  const rootId = match.duplicate_of ?? match.id;
  const group = ctx.db.prepare("SELECT id, phash, captured_at, duplicate_of, favorite, metrics_json FROM media WHERE (id = ? OR duplicate_of = ?) AND deleted_at IS NULL").all(rootId, rootId) as Row[];
  group.push(me);
  const quality = (r: Row) => (r.favorite ? 10 : 0) + ((JSON.parse(r.metrics_json ?? "{}") as { sharpness?: number }).sharpness ?? 0);
  const winner = group.reduce((a, b) => (quality(b) > quality(a) ? b : a));
  const update = ctx.db.prepare("UPDATE media SET duplicate_of = ? WHERE id = ?");
  ctx.db.transaction(() => {
    for (const r of group) update.run(r.id === winner.id ? null : winner.id, r.id);
  })();
}

export { now };
