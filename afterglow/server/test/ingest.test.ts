/**
 * Getting photographs in. A sync must be safe to repeat forever: never a second copy,
 * never a deleted photograph coming back, never location data leaking into anything
 * that leaves the archive.
 */
import exifr from "exifr";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { buildFrontPlan } from "../../shared/postcard/render.ts";
import { getSpec } from "../../shared/postcard/specs.ts";
import { hasFfmpeg, processMedia } from "../src/media/process.ts";
import { deleteMedia, getMedia, listMedia, mediaFile, updateMedia } from "../src/media/repo.ts";
import { rasterize } from "../src/postcards/raster.ts";
import { updateSettings } from "../src/settings.ts";
import { addPhoto, household, hoursAgo, image, ingestBuffer, makeCtx, mediaRow, type T } from "./helpers.ts";

const FIXTURES = path.join(import.meta.dirname, "fixtures");
const rowCount = (t: T) => (t.ctx.db.prepare("SELECT COUNT(*) AS n FROM media").get() as { n: number }).n;

describe("the same photograph twice", () => {
  it("is stored once, and the second import points at the first", async () => {
    const t = makeCtx();
    const hh = household(t);
    const bytes = await image(7);

    const first = await ingestBuffer(t, hh, bytes, { name: "IMG_0007.jpg", mime: "image/jpeg" });
    const again = await ingestBuffer(t, hh, bytes, { name: "IMG_0007 (1).jpg", mime: "image/jpeg", source: "companion" });

    expect(first.outcome).toBe("stored");
    expect(again.outcome).toBe("duplicate");
    expect(again.id).toBe(first.id);
    expect(rowCount(t)).toBe(1);
  });

  it("is a separate photograph in a different household", async () => {
    const t = makeCtx();
    const a = household(t, { name: "A" });
    const b = household(t, { name: "B" });
    const bytes = await image(8);
    expect((await ingestBuffer(t, a, bytes, { name: "x.jpg", mime: "image/jpeg" })).outcome).toBe("stored");
    expect((await ingestBuffer(t, b, bytes, { name: "x.jpg", mime: "image/jpeg" })).outcome).toBe("stored");
    expect(rowCount(t)).toBe(2);
  });

  it("removes the temporary upload whether it was kept or not", async () => {
    const t = makeCtx();
    const hh = household(t);
    const bytes = await image(9);
    await ingestBuffer(t, hh, bytes, { name: "a.jpg", mime: "image/jpeg" });
    await ingestBuffer(t, hh, bytes, { name: "a.jpg", mime: "image/jpeg" });
    await ingestBuffer(t, hh, Buffer.from("hello"), { name: "notes.txt", mime: "text/plain" });
    expect(await fsp.readdir(path.join(t.dir, "incoming"))).toEqual([]);
  });
});

describe("a deleted photograph stays deleted", () => {
  it("removes every stored file and refuses to import the same bytes again", async () => {
    const t = makeCtx();
    const hh = household(t);
    const bytes = await image(11, { exif: { IFD0: { Make: "Apple" } } });
    const id = await addPhoto(t, hh, { buffer: bytes, note: "private words" });
    const before = mediaRow(t, id);
    const keys = [before.original_key, before.display_key, before.thumb_key].filter(Boolean) as string[];
    expect(keys).toHaveLength(3);
    for (const key of keys) expect(await t.ctx.storage.exists(key)).toBe(true);

    await deleteMedia(t.ctx, hh, id);

    for (const key of keys) expect(await t.ctx.storage.exists(key)).toBe(false);
    expect(listMedia(t.ctx, hh, { includeDuplicates: true }).total).toBe(0);
    expect(() => getMedia(t.ctx, hh, id)).toThrow();
    // Nothing about its content survives except the hash that keeps it out.
    const tomb = mediaRow(t, id);
    expect(tomb.deleted_at).toBeTruthy();
    expect(tomb.note).toBeNull();
    expect(tomb.exif_json).toBeNull();
    expect(tomb.metrics_json).toBeNull();
    expect(tomb.original_name).not.toContain("IMG");

    const again = await ingestBuffer(t, hh, bytes, { name: "IMG_0011.jpg", mime: "image/jpeg", source: "companion" });
    expect(again.outcome).toBe("previously_deleted");
    expect(listMedia(t.ctx, hh, { includeDuplicates: true }).total).toBe(0);
    expect(rowCount(t)).toBe(1);
    expect(await t.ctx.storage.usage(`h/${hh}`)).toBe(0);
  });

  it("also removes the analysis written about it", async () => {
    const t = makeCtx();
    const hh = household(t);
    const id = await addPhoto(t, hh, { seed: 12 });
    t.ctx.db.prepare("INSERT INTO media_analysis (media_id, cache_key, provider, model, result_json, created_at) VALUES (?, 'x', 'fake', 'm', '{\"description\":\"a baby\"}', ?)").run(id, new Date().toISOString());
    await deleteMedia(t.ctx, hh, id);
    expect(t.ctx.db.prepare("SELECT COUNT(*) AS n FROM media_analysis WHERE media_id = ?").get(id)).toEqual({ n: 0 });
  });
});

describe("files that are not photographs", () => {
  it("rejects a document and an empty file without creating anything", async () => {
    const t = makeCtx();
    const hh = household(t);
    const doc = await ingestBuffer(t, hh, Buffer.from("%PDF-1.4 …"), { name: "boarding-pass.pdf", mime: "application/pdf" });
    const empty = await ingestBuffer(t, hh, Buffer.alloc(0), { name: "IMG_0000.jpg", mime: "image/jpeg" });
    expect(doc.outcome).toBe("rejected");
    expect(doc.message).toContain("boarding-pass.pdf");
    expect(empty.outcome).toBe("rejected");
    expect(rowCount(t)).toBe(0);
  });

  it("marks a corrupt image as unreadable with a message, rather than leaving it 'processing' forever", async () => {
    const t = makeCtx();
    const hh = household(t);
    const result = await ingestBuffer(t, hh, Buffer.from("this is not really a jpeg at all, just text pretending"), { name: "IMG_0666.jpg", mime: "image/jpeg" });
    expect(result.outcome).toBe("stored");
    await expect(processMedia(t.ctx, result.id!)).rejects.toThrow();
    const row = mediaRow(t, result.id!);
    expect(row.status).toBe("error");
    expect(String(row.error)).toMatch(/could not be read/i);
    // It is in the archive (so it can be retried or removed) but can never be picked for a card.
    expect(listMedia(t.ctx, hh, { status: "ready" }).total).toBe(0);
  });
});

describe("HEIC from an iPhone", () => {
  it("decodes a real HEVC still, keeps the original bytes, and makes JPEG derivatives", async () => {
    const t = makeCtx();
    const hh = household(t);
    const heic = await fsp.readFile(path.join(FIXTURES, "tiny.heic"));
    // sanity: this really is an ISO-BMFF HEIF container, not a renamed JPEG
    expect(heic.toString("latin1", 4, 8)).toBe("ftyp");

    const result = await ingestBuffer(t, hh, heic, { name: "IMG_4021.HEIC", mime: "application/octet-stream", at: hoursAgo(2) });
    expect(result.outcome).toBe("stored");
    await processMedia(t.ctx, result.id!);

    const row = mediaRow(t, result.id!);
    expect(row.status).toBe("ready");
    expect([row.width, row.height]).toEqual([96, 64]);
    expect(Buffer.compare(await t.ctx.storage.get(String(row.original_key)), heic)).toBe(0);
    for (const key of [row.master_key, row.display_key, row.thumb_key]) {
      const meta = await sharp(await t.ctx.storage.get(String(key))).metadata();
      expect(meta.format).toBe("jpeg");
      expect([meta.width, meta.height]).toEqual([96, 64]);
    }
    // the picture survived: the fixture has a blue square top-left on a terracotta ground
    const { data } = await sharp(await t.ctx.storage.get(String(row.display_key))).raw().toBuffer({ resolveWithObject: true });
    const px = (x: number, y: number) => [data[(y * 96 + x) * 3], data[(y * 96 + x) * 3 + 1], data[(y * 96 + x) * 3 + 2]];
    const [r1, , b1] = px(24, 24);
    const [r2, , b2] = px(46, 58);
    expect(b1).toBeGreaterThan(r1 + 40); // blue square
    expect(r2).toBeGreaterThan(b2 + 40); // terracotta ground
    // the print pipeline reads the decoded master, not the HEIC
    expect(mediaFile(t.ctx, hh, result.id!, "print").key).toBe(row.master_key);
  });
});

describe("Live Photos", () => {
  const still = () => image(21, { width: 640, height: 480 });
  const clip = () => fsp.readFile(path.join(FIXTURES, "tiny.mov"));

  it("still first, then its .MOV: one memory with a moving half", async () => {
    const t = makeCtx();
    const hh = household(t);
    const photo = await ingestBuffer(t, hh, await still(), { name: "IMG_5001.JPG", mime: "image/jpeg" });
    const mov = await ingestBuffer(t, hh, await clip(), { name: "IMG_5001.MOV", mime: "video/quicktime" });

    expect(mov.outcome).toBe("attached_live");
    expect(mov.id).toBe(photo.id);
    await processMedia(t.ctx, photo.id!);
    const all = listMedia(t.ctx, hh, { includeDuplicates: true });
    expect(all.total).toBe(1);
    expect(all.items[0]).toMatchObject({ id: photo.id, kind: "photo", isLive: true });
    const live = mediaFile(t.ctx, hh, photo.id!, "live");
    expect(Buffer.compare(await t.ctx.storage.get(live.key), await clip())).toBe(0);
  });

  it(".MOV first, then its still: still one memory", async () => {
    const t = makeCtx();
    const hh = household(t);
    const mov = await ingestBuffer(t, hh, await clip(), { name: "IMG_5002.MOV", mime: "video/quicktime" });
    expect(mov.outcome).toBe("stored");
    await processMedia(t.ctx, mov.id!);
    const photo = await ingestBuffer(t, hh, await still(), { name: "IMG_5002.JPG", mime: "image/jpeg" });
    await processMedia(t.ctx, photo.id!);

    const all = listMedia(t.ctx, hh, { includeDuplicates: true });
    expect(all.total).toBe(1);
    expect(all.items[0]).toMatchObject({ id: photo.id, kind: "photo", isLive: true });
    const live = mediaFile(t.ctx, hh, photo.id!, "live");
    expect(Buffer.compare(await t.ctx.storage.get(live.key), await clip())).toBe(0);
    // and syncing the clip again does not bring a stray video back
    expect((await ingestBuffer(t, hh, await clip(), { name: "IMG_5002.MOV", mime: "video/quicktime" })).outcome).not.toBe("stored");
    expect(listMedia(t.ctx, hh, { includeDuplicates: true }).total).toBe(1);
  });

  it("a clip with a different name is its own video, and videos never become shareable", async () => {
    const t = makeCtx();
    const hh = household(t);
    await ingestBuffer(t, hh, await still(), { name: "IMG_5003.JPG", mime: "image/jpeg" });
    const mov = await ingestBuffer(t, hh, await clip(), { name: "IMG_6000.MOV", mime: "video/quicktime", sharing: "eligible", source: "companion" });
    expect(mov.outcome).toBe("stored");
    await processMedia(t.ctx, mov.id!);
    const video = getMedia(t.ctx, hh, mov.id!);
    expect(video.kind).toBe("video");
    expect(video.sharing).toBe("private");
    expect(() => updateMedia(t.ctx, hh, mov.id!, { sharing: "eligible" })).toThrow(/Videos stay in the private archive/);
    if (await hasFfmpeg()) {
      expect(video.durationMs).toBeGreaterThan(900);
      expect(video.durationMs).toBeLessThan(1600);
      expect([video.width, video.height]).toEqual([64, 48]);
      // a poster frame exists for the grid
      expect((await sharp(await t.ctx.storage.get(mediaFile(t.ctx, hh, mov.id!, "thumb").key)).metadata()).format).toBe("jpeg");
    }
  });
});

describe("when a photograph was taken", () => {
  const taken = async (t: T, hh: string, exif: Record<string, Record<string, string>> | undefined, seed: number) => {
    const id = await addPhoto(t, hh, { seed, exif, at: "2020-01-01T00:00:00Z" });
    return String(mediaRow(t, id).captured_at);
  };

  it("reads a capture time without an offset as local time in the household's zone (summer)", async () => {
    const t = makeCtx();
    const hh = household(t); // Europe/Lisbon: UTC+1 in July
    expect(await taken(t, hh, { IFD2: { DateTimeOriginal: "2026:07:15 14:30:00" } }, 31)).toBe("2026-07-15T13:30:00.000Z");
  });

  it("reads a winter capture time without an offset as Lisbon winter time", async () => {
    const t = makeCtx();
    const hh = household(t); // UTC+0 in January
    expect(await taken(t, hh, { IFD2: { DateTimeOriginal: "2026:01:15 09:05:00" } }, 32)).toBe("2026-01-15T09:05:00.000Z");
  });

  it("trusts the camera's own offset when it recorded one (a photo taken on a trip)", async () => {
    const t = makeCtx();
    const hh = household(t);
    expect(await taken(t, hh, { IFD2: { DateTimeOriginal: "2026:07:15 14:30:00", OffsetTimeOriginal: "+02:00" } }, 33)).toBe("2026-07-15T12:30:00.000Z");
    expect(await taken(t, hh, { IFD2: { DateTimeOriginal: "2026:07:15 14:30:00", OffsetTimeOriginal: "-04:00" } }, 34)).toBe("2026-07-15T18:30:00.000Z");
  });

  it("uses the household's own zone, whatever it is", async () => {
    const t = makeCtx();
    const hh = household(t, { settings: { household: { timezone: "America/New_York" } } });
    expect(await taken(t, hh, { IFD2: { DateTimeOriginal: "2026:07:15 14:30:00" } }, 35)).toBe("2026-07-15T18:30:00.000Z");
  });

  it("falls back to the time the sender supplied when the file carries none", async () => {
    const t = makeCtx();
    const hh = household(t);
    expect(await taken(t, hh, undefined, 36)).toBe("2020-01-01T00:00:00.000Z");
  });

  it("stores the photograph upright when the camera recorded a rotation", async () => {
    const t = makeCtx();
    const hh = household(t);
    const sideways = await image(37, { width: 800, height: 600, orientation: 6 });
    expect((await sharp(sideways).metadata()).orientation).toBe(6); // the fixture really is rotated
    const id = await addPhoto(t, hh, { buffer: sideways });
    const media = getMedia(t.ctx, hh, id);
    expect([media.width, media.height]).toEqual([600, 800]);
    const display = await sharp(await t.ctx.storage.get(mediaFile(t.ctx, hh, id, "display").key)).metadata();
    expect([display.width, display.height]).toEqual([600, 800]);
    expect(display.orientation ?? 1).toBe(1);
  });
});

describe("location and device data", () => {
  const GPS = {
    IFD0: { Make: "Apple", Model: "iPhone 17 Pro", Software: "27.2" },
    IFD2: { DateTimeOriginal: "2026:11:20 10:00:00", LensModel: "iPhone 17 Pro back camera 6.86mm f/1.78" },
    IFD3: { GPSLatitudeRef: "N", GPSLatitude: "38/1 43/1 0/1", GPSLongitudeRef: "W", GPSLongitude: "9/1 8/1 0/1" },
  };
  const leaks = async (buf: Buffer) => {
    const tags = (await exifr.parse(buf, { gps: true, reviveValues: false }).catch(() => null)) ?? {};
    return { hasGps: "latitude" in tags || "GPSLatitude" in tags, make: tags.Make, model: tags.Model, lens: tags.LensModel, date: tags.DateTimeOriginal };
  };

  it("the test photograph really does carry GPS (so the checks below mean something)", async () => {
    const original = await image(41, { exif: GPS });
    expect(await leaks(original)).toMatchObject({ hasGps: true, make: "Apple" });
  });

  it("is absent from the screen-size derivatives and from the print file", async () => {
    const t = makeCtx();
    const hh = household(t);
    const id = await addPhoto(t, hh, { seed: 41, exif: GPS, width: 2000, height: 1500 });

    for (const variant of ["thumb", "display"] as const) {
      const buf = await t.ctx.storage.get(mediaFile(t.ctx, hh, id, variant).key);
      expect(await leaks(buf)).toEqual({ hasGps: false, make: undefined, model: undefined, lens: undefined, date: undefined });
    }

    const media = getMedia(t.ctx, hh, id);
    const plan = buildFrontPlan(
      {
        templateId: "full",
        orientation: "landscape",
        palette: "ivory",
        voice: "serif",
        language: "en",
        photos: [{ mediaId: id, width: media.width, height: media.height, focus: { x: 0.5, y: 0.5 }, zoom: 1 }],
        text: { title: "Noah", kicker: "Week 47", caption: "", dateline: "", greeting: "", message: "", signoff: "" },
        seriesNumber: 1,
      },
      getSpec("lob-4x6"),
      t.ctx.fonts,
    );
    const print = await rasterize(t.ctx, hh, plan, { forPrint: true });
    expect(await leaks(print)).toEqual({ hasGps: false, make: undefined, model: undefined, lens: undefined, date: undefined });
  });

  it("is not stored in the database unless the parent asked to keep locations", async () => {
    const t = makeCtx();
    const hh = household(t);
    const id = await addPhoto(t, hh, { seed: 42, exif: GPS });
    const stored = JSON.parse(String(mediaRow(t, id).exif_json));
    expect(stored.location).toBeUndefined();
    expect(JSON.stringify(stored)).not.toMatch(/38\.7|9\.13/);
    expect(stored.camera).toBe("Apple iPhone 17 Pro");
  });

  it("is stored (privately, rounded) when the parent turns locations on — and still never in a derivative", async () => {
    const t = makeCtx();
    const hh = household(t);
    updateSettings(t.ctx, hh, { privacy: { keepLocation: true } });
    const id = await addPhoto(t, hh, { seed: 43, exif: GPS });
    const stored = JSON.parse(String(mediaRow(t, id).exif_json));
    expect(stored.location.lat).toBeCloseTo(38.7167, 3);
    expect(stored.location.lon).toBeCloseTo(-9.1333, 3);
    expect((await leaks(await t.ctx.storage.get(mediaFile(t.ctx, hh, id, "display").key))).hasGps).toBe(false);
  });

  it("keeps the original exactly as it arrived, in private storage only readable by the process owner", async () => {
    const t = makeCtx();
    const hh = household(t);
    const bytes = await image(44, { exif: GPS });
    const id = await addPhoto(t, hh, { buffer: bytes });
    const key = String(mediaRow(t, id).original_key);
    expect(Buffer.compare(await t.ctx.storage.get(key), bytes)).toBe(0);
    expect(fs.statSync(t.ctx.storage.path(key)).mode & 0o077).toBe(0);
  });
});

describe("near-duplicates and bursts", () => {
  const visible = (t: T, hh: string) => listMedia(t.ctx, hh).items;

  it("groups a burst taken seconds apart behind one representative", async () => {
    const t = makeCtx();
    const hh = household(t);
    const at = hoursAgo(5).getTime();
    const a = await addPhoto(t, hh, { seed: 51, at: new Date(at) });
    const b = await addPhoto(t, hh, { seed: 51, brightness: 1.03, at: new Date(at + 2500) });
    const c = await addPhoto(t, hh, { seed: 51, brightness: 0.97, at: new Date(at + 5000) });

    const shown = visible(t, hh);
    expect(shown).toHaveLength(1);
    expect(shown[0].duplicateCount).toBe(2);
    expect([a, b, c]).toContain(shown[0].id);
    // the others are still in the archive, just set aside
    expect(listMedia(t.ctx, hh, { includeDuplicates: true }).total).toBe(3);
    expect(listMedia(t.ctx, hh, { duplicatesOf: shown[0].id }).total).toBe(3);
  });

  it("lets the sharpest frame represent the group, whichever arrived first", async () => {
    const t = makeCtx();
    const hh = household(t);
    const at = hoursAgo(6).getTime();
    const soft = await addPhoto(t, hh, { seed: 52, blur: 2.2, at: new Date(at) });
    const sharpOne = await addPhoto(t, hh, { seed: 52, at: new Date(at + 2000) });
    const softAgain = await addPhoto(t, hh, { seed: 52, blur: 3, at: new Date(at + 4000) });

    expect(getMedia(t.ctx, hh, sharpOne).metrics!.sharpness).toBeGreaterThan(getMedia(t.ctx, hh, soft).metrics!.sharpness);
    const shown = visible(t, hh);
    expect(shown.map((m) => m.id)).toEqual([sharpOne]);
    expect(mediaRow(t, soft).duplicate_of).toBe(sharpOne);
    expect(mediaRow(t, softAgain).duplicate_of).toBe(sharpOne);
  });

  it("lets a favourite represent the group even when it is softer", async () => {
    const t = makeCtx();
    const hh = household(t);
    const at = hoursAgo(7).getTime();
    const sharpOne = await addPhoto(t, hh, { seed: 53, at: new Date(at) });
    const loved = await addPhoto(t, hh, { seed: 53, blur: 2.2, favorite: true, at: new Date(at + 3000) });
    expect(visible(t, hh).map((m) => m.id)).toEqual([loved]);
    expect(mediaRow(t, sharpOne).duplicate_of).toBe(loved);
  });

  it("groups an identical re-saved copy even half an hour later", async () => {
    const t = makeCtx();
    const hh = household(t);
    const at = hoursAgo(8).getTime();
    const original = await image(54);
    const resaved = await sharp(original).jpeg({ quality: 70 }).toBuffer(); // the same picture sent on by a second parent
    await addPhoto(t, hh, { buffer: original, at: new Date(at) });
    await addPhoto(t, hh, { buffer: resaved, at: new Date(at + 30 * 60_000), name: "from-mum.jpg" });
    expect(visible(t, hh)).toHaveLength(1);
  });

  it("does not group different pictures, even taken two seconds apart", async () => {
    const t = makeCtx();
    const hh = household(t);
    const at = hoursAgo(9).getTime();
    await addPhoto(t, hh, { seed: 55, at: new Date(at) });
    await addPhoto(t, hh, { seed: 56, at: new Date(at + 2000) });
    await addPhoto(t, hh, { seed: 57, at: new Date(at + 4000) });
    expect(visible(t, hh)).toHaveLength(3);
    expect(visible(t, hh).every((m) => m.duplicateCount === 0)).toBe(true);
  });

  it("frees the others when the representative is deleted", async () => {
    const t = makeCtx();
    const hh = household(t);
    const at = hoursAgo(10).getTime();
    const a = await addPhoto(t, hh, { seed: 58, at: new Date(at) });
    const b = await addPhoto(t, hh, { seed: 58, brightness: 1.03, at: new Date(at + 2000) });
    const rep = visible(t, hh)[0].id;
    await deleteMedia(t.ctx, hh, rep);
    const left = visible(t, hh);
    expect(left).toHaveLength(1);
    expect(left[0].id).toBe(rep === a ? b : a);
  });
});

describe("where a photograph came from decides whether it may be shared", () => {
  it("keeps a hand upload private and treats the Afterglow album (companion, Shortcut) as shareable", async () => {
    const t = makeCtx();
    const hh = household(t);
    const upload = await ingestBuffer(t, hh, await image(61), { name: "a.jpg", mime: "image/jpeg", source: "upload" });
    const companion = await ingestBuffer(t, hh, await image(62), { name: "b.jpg", mime: "image/jpeg", source: "companion" });
    const shortcut = await ingestBuffer(t, hh, await image(63), { name: "c.jpg", mime: "image/jpeg", source: "shortcut" });
    const api = await ingestBuffer(t, hh, await image(64), { name: "d.jpg", mime: "image/jpeg", source: "api" });
    expect(mediaRow(t, upload.id!).sharing).toBe("private");
    expect(mediaRow(t, companion.id!).sharing).toBe("eligible");
    expect(mediaRow(t, shortcut.id!).sharing).toBe("eligible");
    expect(mediaRow(t, api.id!).sharing).toBe("private");
  });

  it("honours the parent's own default for a source", async () => {
    const t = makeCtx();
    const hh = household(t);
    updateSettings(t.ctx, hh, { privacy: { defaultSharing: { companion: "private" } } });
    const r = await ingestBuffer(t, hh, await image(65), { name: "e.jpg", mime: "image/jpeg", source: "companion" });
    expect(mediaRow(t, r.id!).sharing).toBe("private");
  });
});
