/**
 * Privacy gates. These photographs are of a child. The tests here check who — and
 * what — is allowed to see them: an external AI, a card, a token, another household.
 */
import exifr from "exifr";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { createApiToken, revokeApiToken } from "../src/auth.ts";
import { look } from "../src/curation/curate.ts";
import { deleteMedia, getMedia, updateMedia } from "../src/media/repo.ts";
import { approveEdition, replacePhoto, runWeekly } from "../src/pipeline.ts";
import { checkDesign, getEdition, getPostcard } from "../src/postcards/repo.ts";
import { updateSettings } from "../src/settings.ts";
import { addPhoto, DENMARK, drain, household, hoursAgo, http, image, makeCtx, mediaRow, orderRows, person, preparedWeek, sessionCookie, useFakeStory, useFakeVision, WEEK_AT, type T } from "./helpers.ts";

const GPS_EXIF = { IFD0: { Make: "Apple", Model: "iPhone 17 Pro" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "38/1 43/1 0/1", GPSLongitudeRef: "W", GPSLongitude: "9/1 8/1 0/1" } };

describe("what an external AI provider is given", () => {
  it("only photographs marked shareable — never private or held ones", async () => {
    const t = makeCtx();
    const hh = household(t);
    const vision = useFakeVision();
    const shareable = await addPhoto(t, hh, { seed: 1, sharing: "eligible" });
    const priv = await addPhoto(t, hh, { seed: 2, sharing: "private" });
    const held = await addPhoto(t, hh, { seed: 3, sharing: "eligible" });
    updateMedia(t.ctx, hh, held, { sharing: "held" });

    const result = await look(t.ctx, hh, [shareable, priv, held], vision);

    expect(vision.seen.map((p) => p.id)).toEqual([shareable]);
    expect(result).toMatchObject({ analysed: 1, skippedByConsent: 2 });
    // and nothing was recorded as analysed for the others
    expect(getMedia(t.ctx, hh, priv).analysis).toBeNull();
    expect(getMedia(t.ctx, hh, held).analysis).toBeNull();
  });

  it("nothing at all when the parent has chosen to send no photographs to an AI", async () => {
    const t = makeCtx();
    const hh = household(t, { settings: { ai: { scope: "none" } } });
    const vision = useFakeVision();
    const a = await addPhoto(t, hh, { seed: 4 });
    const b = await addPhoto(t, hh, { seed: 5 });

    const result = await look(t.ctx, hh, [a, b], vision);
    expect(vision.batches).toHaveLength(0);
    expect(result.skippedByConsent).toBe(2);

    // the weekly run respects it too, and still produces a card from what it can measure
    person(t, hh);
    const edition = await runWeekly(t.ctx, hh, { at: WEEK_AT });
    expect(vision.batches).toHaveLength(0);
    expect(edition.status).toBe("ready");
  });

  it("a small JPEG with no location or device data — never the original", async () => {
    const t = makeCtx();
    const hh = household(t);
    const vision = useFakeVision();
    const original = await image(6, { width: 3000, height: 2250, exif: GPS_EXIF });
    const id = await addPhoto(t, hh, { buffer: original });

    await look(t.ctx, hh, [id], vision);

    const sent = vision.seen[0].jpeg;
    const meta = await sharp(sent).metadata();
    expect(meta.format).toBe("jpeg");
    expect(Math.max(meta.width!, meta.height!)).toBeLessThanOrEqual(512);
    expect(sent.length).toBeLessThan(original.length / 4);
    const tags = (await exifr.parse(sent, { gps: true }).catch(() => null)) ?? {};
    expect(tags.latitude).toBeUndefined();
    expect(tags.GPSLatitude).toBeUndefined();
    expect(tags.Make).toBeUndefined();
  });

  it("honours a smaller thumbnail size chosen in settings", async () => {
    const t = makeCtx();
    const hh = household(t, { settings: { ai: { thumbnailPx: 256 } } });
    const vision = useFakeVision();
    const id = await addPhoto(t, hh, { seed: 7 });
    await look(t.ctx, hh, [id], vision);
    const meta = await sharp(vision.seen[0].jpeg).metadata();
    expect(Math.max(meta.width!, meta.height!)).toBeLessThanOrEqual(256);
  });

  it("the weekly run sends shareable photographs only, and not the set-aside frames of a burst", async () => {
    const t = makeCtx();
    const hh = household(t);
    person(t, hh);
    const vision = useFakeVision();
    const at = hoursAgo(20).getTime();
    const a = await addPhoto(t, hh, { seed: 8, at: new Date(at) });
    await addPhoto(t, hh, { seed: 8, blur: 2.2, at: new Date(at + 2000) }); // burst frame, set aside
    const b = await addPhoto(t, hh, { seed: 9, at: hoursAgo(40) });
    await addPhoto(t, hh, { seed: 10, sharing: "private", at: hoursAgo(41) });

    await runWeekly(t.ctx, hh, { at: WEEK_AT });

    expect(new Set(vision.seen.map((p) => p.id))).toEqual(new Set([a, b]));
  });
});

describe("a photograph an AI flags (or refuses to look at) waits for a human", () => {
  async function flagged(t: T, hh: string) {
    const vision = useFakeVision();
    useFakeStory();
    person(t, hh);
    const bath = await addPhoto(t, hh, { seed: 11, at: hoursAgo(20), favorite: true, note: "Bath night" });
    const garden = await addPhoto(t, hh, { seed: 12, at: hoursAgo(30) });
    const refused = await addPhoto(t, hh, { seed: 13, at: hoursAgo(40), favorite: true });
    vision.script.set(bath, { sensitive: ["bath"], scores: { emotion: 10, story: 10, quality: 9, interaction: 9 } });
    vision.decline.add(refused);
    const edition = await runWeekly(t.ctx, hh, { at: WEEK_AT });
    return { vision, bath, garden, refused, edition };
  }

  it("is held with a reason, kept off the card, and counted for the parent", async () => {
    const t = makeCtx();
    const hh = household(t);
    const { bath, garden, refused, edition } = await flagged(t, hh);

    expect(getMedia(t.ctx, hh, bath)).toMatchObject({ sharing: "held" });
    expect(getMedia(t.ctx, hh, bath).heldReason).toMatch(/bath/i);
    expect(getMedia(t.ctx, hh, refused)).toMatchObject({ sharing: "held" });
    expect(getMedia(t.ctx, hh, refused).heldReason).toMatch(/declined/i);

    // The two strongest photographs by every other measure are both off the card.
    const onCard = edition.postcards[0].design.photos.map((p) => p.mediaId);
    expect(onCard).toEqual([garden]);
    expect(edition.curation?.held).toBe(2);
    expect(edition.curation?.ranked.map((r) => r.mediaId)).toEqual([garden]);
    expect(edition.curation?.notes.join(" ")).toMatch(/2 photographs are held/);
  });

  it("cannot be put on a card by hand while it is held", async () => {
    const t = makeCtx();
    const hh = household(t);
    const { bath, edition } = await flagged(t, hh);
    const card = edition.postcards[0];
    const media = getMedia(t.ctx, hh, bath);
    const withBath = { ...card.design, photos: [{ mediaId: bath, width: media.width, height: media.height, focus: { x: 0.5, y: 0.5 }, zoom: 1 }] };

    expect(() => checkDesign(t.ctx, hh, card.recipientId, withBath)).toThrow(/on hold/);
    expect(() => replacePhoto(t.ctx, hh, card.id, 0, bath)).toThrow(/on hold/);
    expect(getPostcard(t.ctx, hh, card.id).design.photos.map((p) => p.mediaId)).not.toContain(bath);
  });

  it("is never released by a later run — only by the parent, whose decision then sticks", async () => {
    const t = makeCtx();
    const hh = household(t);
    const { vision, bath } = await flagged(t, hh);

    await runWeekly(t.ctx, hh, { at: WEEK_AT, force: true });
    expect(getMedia(t.ctx, hh, bath).sharing).toBe("held");

    updateMedia(t.ctx, hh, bath, { sharing: "eligible" }); // the parent looked and said yes
    expect(getMedia(t.ctx, hh, bath).heldReason).toBeNull();
    const seenBefore = vision.seen.length;
    const edition = await runWeekly(t.ctx, hh, { at: WEEK_AT, force: true });
    expect(getMedia(t.ctx, hh, bath).sharing).toBe("eligible");
    expect(edition.postcards[0].design.photos.map((p) => p.mediaId)).toContain(bath);
    // the photograph the provider refused is not sent to it again and again
    expect(vision.seen.slice(seenBefore).map((p) => p.id)).not.toContain(bath);
  });
});

describe("what may go on a card", () => {
  it("refuses a private photograph, a video, a deleted one and one from another household", async () => {
    const t = makeCtx();
    const hh = household(t);
    const other = household(t, { name: "Other family" });
    const grandma = person(t, hh);
    const edition = await (async () => {
      await addPhoto(t, hh, { seed: 21, at: hoursAgo(10) });
      return runWeekly(t.ctx, hh, { at: WEEK_AT });
    })();
    const design = edition.postcards[0].design;
    const using = (mediaId: string) => ({ ...design, photos: [{ mediaId, width: 800, height: 600, focus: { x: 0.5, y: 0.5 }, zoom: 1 }] });

    const priv = await addPhoto(t, hh, { seed: 22, sharing: "private" });
    const theirs = await addPhoto(t, other, { seed: 23, sharing: "eligible" });
    const gone = await addPhoto(t, hh, { seed: 24 });
    await deleteMedia(t.ctx, hh, gone);

    expect(() => checkDesign(t.ctx, hh, grandma.id, using(priv))).toThrow(/private/);
    expect(() => checkDesign(t.ctx, hh, grandma.id, using(theirs))).toThrow(/no longer available/);
    expect(() => checkDesign(t.ctx, hh, grandma.id, using(gone))).toThrow(/no longer available/);
    expect(() => checkDesign(t.ctx, hh, grandma.id, using("med_does_not_exist"))).toThrow(/no longer available/);
  });

  it("takes the photograph's real size from the archive, not from the request", async () => {
    const t = makeCtx();
    const hh = household(t);
    const grandma = person(t, hh);
    const id = await addPhoto(t, hh, { seed: 25, width: 1000, height: 500, at: hoursAgo(10) });
    const edition = await runWeekly(t.ctx, hh, { at: WEEK_AT });
    const checked = checkDesign(t.ctx, hh, grandma.id, { ...edition.postcards[0].design, photos: [{ mediaId: id, width: 99999, height: 3, focus: { x: 7, y: -2 }, zoom: 50 }] });
    expect(checked.photos[0]).toMatchObject({ width: 1000, height: 500, zoom: 4 });
    expect(checked.photos[0].focus).toEqual({ x: 1, y: 0 });
  });

  it("stops at approval if a photograph was made private after the card was drafted", async () => {
    const t = makeCtx();
    const hh = household(t);
    person(t, hh);
    const edition = await preparedWeek(t, hh);
    const onCard = edition.postcards[0].design.photos[0].mediaId;

    updateMedia(t.ctx, hh, onCard, { sharing: "private" }); // second thoughts, after the draft was made

    const result = approveEdition(t.ctx, hh, edition.id, null, "parent");
    await drain(t);
    expect(result.approved).toBe(0);
    expect(result.problems).toHaveLength(1);
    expect(result.problems[0].message).toMatch(/private/);
    expect(orderRows(t)).toHaveLength(0);
    expect(getEdition(t.ctx, hh, edition.id).postcards[0].status).toBe("draft");
  });

  it("does not show one recipient a photograph the parent hid from them", async () => {
    const t = makeCtx();
    const hh = household(t);
    const vision = useFakeVision();
    useFakeStory();
    const grandma = person(t, hh);
    const farmor = person(t, hh, { name: "Farmor", addressee: "Inge Madsen", address: DENMARK, language: "da" });
    const best = await addPhoto(t, hh, { seed: 31, at: hoursAgo(20) });
    const other = await addPhoto(t, hh, { seed: 32, at: hoursAgo(44) });
    vision.script.set(best, { scores: { emotion: 10, story: 10, quality: 8, interaction: 9 }, tags: ["grandma", "visit"] });
    vision.script.set(other, { scores: { emotion: 6, story: 6, quality: 7, interaction: 5 }, tags: ["garden"] });
    updateMedia(t.ctx, hh, best, { blockedRecipientIds: [farmor.id] });

    const edition = await runWeekly(t.ctx, hh, { at: WEEK_AT });
    const cardFor = (id: string) => edition.postcards.find((c) => c.recipientId === id)!;

    expect(cardFor(grandma.id).design.photos.map((p) => p.mediaId)).toContain(best);
    expect(cardFor(farmor.id).design.photos.map((p) => p.mediaId)).toEqual([other]);
    // and it cannot be added to that person's card by hand either
    expect(() => replacePhoto(t.ctx, hh, cardFor(farmor.id).id, 0, best)).toThrow(/not to share that photograph with this person/);
  });

  it("will not delete a photograph out from under a card that is waiting for review", async () => {
    const t = makeCtx();
    const hh = household(t);
    person(t, hh);
    const edition = await preparedWeek(t, hh);
    const onCard = edition.postcards[0].design.photos[0].mediaId;
    await expect(deleteMedia(t.ctx, hh, onCard)).rejects.toThrow(/waiting for review/);
    expect(mediaRow(t, onCard).deleted_at).toBeNull();
  });
});

describe("nothing is readable without signing in", () => {
  it("answers 401 on every kind of route", async () => {
    const t = makeCtx();
    const hh = household(t);
    const id = await addPhoto(t, hh, { seed: 41 });
    const anon = (await http(t)).as();

    for (const url of ["/api/me", "/api/overview", "/api/media", `/api/media/${id}`, `/api/media/${id}/file/thumb`, `/api/media/${id}/file/original`, "/api/recipients", "/api/editions", "/api/editions/current", "/api/orders", "/api/timeline", "/api/milestones", "/api/costs", "/api/automation", "/api/settings", "/api/tokens", "/api/notices", "/api/data/export", "/api/ingest/ping", "/api/ingest/status"]) {
      expect((await anon.get(url)).status, url).toBe(401);
    }
    expect((await anon.post("/api/editions/run", {})).status).toBe(401);
    expect((await anon.patch(`/api/media/${id}`, { sharing: "eligible" })).status).toBe(401);
    expect((await anon.del(`/api/media/${id}`)).status).toBe(401);
    expect((await anon.del("/api/data", { confirm: "delete everything" })).status).toBe(401);
    expect((await anon.upload("/api/media/upload", [{ filename: "a.jpg", contentType: "image/jpeg", data: await image(42) }])).status).toBe(401);
    expect((await anon.upload("/api/ingest", [{ filename: "a.jpg", contentType: "image/jpeg", data: await image(42) }])).status).toBe(401);
    expect(mediaRow(t, id).sharing).toBe("eligible");
  });

  it("serves a photograph to its own household only through a session, marked private and unindexable", async () => {
    const t = makeCtx();
    const hh = household(t);
    const id = await addPhoto(t, hh, { seed: 43 });
    const client = await http(t);

    const ok = await client.as(sessionCookie(t, hh)).get(`/api/media/${id}/file/thumb`);
    expect(ok.status).toBe(200);
    expect(ok.headers["content-type"]).toBe("image/jpeg");
    expect(String(ok.headers["cache-control"])).toMatch(/private/);
    expect(String(ok.headers["cache-control"])).not.toMatch(/public/);
    expect(String(ok.headers["x-robots-tag"])).toMatch(/noindex/);
    expect((await sharp(ok.raw).metadata()).format).toBe("jpeg");

    expect((await client.as("afterglow_session=not-a-real-session").get(`/api/media/${id}/file/thumb`)).status).toBe(401);
  });

  it("an expired session is refused", async () => {
    const t = makeCtx();
    const hh = household(t);
    const cookie = sessionCookie(t, hh);
    const client = await http(t);
    expect((await client.as(cookie).get("/api/me")).status).toBe(200);
    t.ctx.db.prepare("UPDATE sessions SET expires_at = ?").run(new Date(Date.now() - 1000).toISOString());
    expect((await client.as(cookie).get("/api/me")).status).toBe(401);
  });

  it("refuses to hand out a guest session for the demonstration when that is switched off", async () => {
    const t = makeCtx({ demoGuest: false });
    household(t);
    const anon = (await http(t)).as();
    const res = await anon.post("/api/demo/enter");
    expect(res.status).toBe(403);
    expect(anon.cookie).toBeNull();
    expect(t.ctx.db.prepare("SELECT COUNT(*) AS n FROM sessions").get()).toEqual({ n: 0 });
    expect(t.ctx.db.prepare("SELECT COUNT(*) AS n FROM households WHERE is_demo = 1").get()).toEqual({ n: 0 });
    expect((await anon.get("/api/auth/state")).json).toMatchObject({ demoAvailable: false, authenticated: false });
  });
});

describe("an ingest token (the kind an iPhone Shortcut carries)", () => {
  it("can add photographs and nothing else", async () => {
    const t = makeCtx();
    const hh = household(t);
    const existing = await addPhoto(t, hh, { seed: 51 });
    const { token } = createApiToken(t.ctx, hh, "Dad's iPhone", "ingest", "Dad");
    const client = (await http(t)).as();
    const auth = { authorization: `Bearer ${token}` };

    expect((await client.get("/api/ingest/ping", auth)).json).toMatchObject({ ok: true, scope: "ingest" });
    const up = await client.upload("/api/ingest", [{ filename: "IMG_9001.jpg", contentType: "image/jpeg", data: await image(52) }], {}, { ...auth, "x-afterglow-source": "shortcut" });
    expect(up.status).toBe(200);
    expect(up.json).toMatchObject({ stored: 1, duplicates: 0, rejected: 0 });
    await drain(t);
    const added = mediaRow(t, up.json.results[0].id);
    expect(added).toMatchObject({ household_id: hh, source: "shortcut", contributor: "Dad", status: "ready", sharing: "eligible" });

    for (const url of ["/api/me", "/api/overview", "/api/media", `/api/media/${existing}`, `/api/media/${existing}/file/thumb`, `/api/media/${existing}/file/original`, "/api/recipients", "/api/settings", "/api/tokens", "/api/orders", "/api/timeline", "/api/data/export", "/api/ingest/status", "/api/editions/current"]) {
      expect((await client.get(url, auth)).status, url).toBe(403);
    }
    expect((await client.patch("/api/settings", { household: { name: "Hacked" } }, auth)).status).toBe(403);
    expect((await client.post("/api/tokens", { name: "more", kind: "api" }, auth)).status).toBe(403);
    expect((await client.del(`/api/media/${existing}`, undefined, auth)).status).toBe(403);
    expect((await client.del("/api/data", { confirm: "delete everything" }, auth)).status).toBe(403);
    expect((await client.post("/api/editions/run", {}, auth)).status).toBe(403);
    expect(mediaRow(t, existing).deleted_at).toBeNull();
  });

  it("lets a companion ask which files are already known, without revealing anything else", async () => {
    const t = makeCtx();
    const hh = household(t);
    const other = household(t, { name: "Other" });
    const mine = await addPhoto(t, hh, { seed: 53 });
    const theirs = await addPhoto(t, other, { seed: 54 });
    const { token } = createApiToken(t.ctx, hh, "Mac", "ingest");
    const client = (await http(t)).as();
    const res = await client.post("/api/ingest/check", { sha256: [mediaRow(t, mine).sha256, mediaRow(t, theirs).sha256, "0".repeat(64)] }, { authorization: `Bearer ${token}` });
    expect(res.status).toBe(200);
    expect(res.json.known).toEqual([mediaRow(t, mine).sha256]); // not the other household's
  });

  it("is stored only as a hash, and stops working the moment it is revoked", async () => {
    const t = makeCtx();
    const hh = household(t);
    const { id, token } = createApiToken(t.ctx, hh, "Mac", "ingest");
    const client = (await http(t)).as();
    expect(JSON.stringify(t.ctx.db.prepare("SELECT * FROM api_tokens").all())).not.toContain(token);
    expect((await client.get("/api/ingest/ping", { authorization: `Bearer ${token}` })).status).toBe(200);
    revokeApiToken(t.ctx, hh, id);
    expect((await client.get("/api/ingest/ping", { authorization: `Bearer ${token}` })).status).toBe(401);
    expect((await client.get("/api/ingest/ping", { authorization: "Bearer agl_ingest_made_up_token" })).status).toBe(401);
  });

  it("an assistant ('api') token can read and act, unlike an ingest token", async () => {
    const t = makeCtx();
    const hh = household(t);
    const { token } = createApiToken(t.ctx, hh, "Assistant", "api");
    const res = await (await http(t)).as().get("/api/overview", { authorization: `Bearer ${token}` });
    expect(res.status).toBe(200);
    expect(res.json.counts.memories).toBe(0);
  });

  it("the demonstration household does not accept photographs through the ingest endpoint", async () => {
    const t = makeCtx();
    const demo = household(t, { demo: true });
    const { token } = createApiToken(t.ctx, demo, "x", "ingest");
    const res = await (await http(t)).as().upload("/api/ingest", [{ filename: "a.jpg", contentType: "image/jpeg", data: await image(55) }], {}, { authorization: `Bearer ${token}` });
    expect(res.status).toBe(403);
    expect(t.ctx.db.prepare("SELECT COUNT(*) AS n FROM media").get()).toEqual({ n: 0 });
  });
});

describe("one household cannot reach another's", () => {
  async function twoFamilies() {
    const t = makeCtx();
    const mine = household(t, { name: "Mine" });
    const theirs = household(t, { name: "Theirs" });
    person(t, mine);
    const theirGrandma = person(t, theirs, { name: "Their grandma" });
    const myEdition = await preparedWeek(t, mine);
    // the other family has a full week, sent
    const theirPhoto = await addPhoto(t, theirs, { seed: 71, at: hoursAgo(12), note: "their private note" });
    const theirEdition = await runWeekly(t.ctx, theirs, { at: WEEK_AT });
    approveEdition(t.ctx, theirs, theirEdition.id, null, "them");
    await drain(t);
    const theirOrder = t.ctx.db.prepare("SELECT id FROM orders WHERE household_id = ?").get(theirs) as { id: string };
    const me = (await http(t)).as(sessionCookie(t, mine));
    return { t, mine, theirs, me, myEdition, theirPhoto, theirEdition, theirCard: theirEdition.postcards[0], theirOrder, theirGrandma };
  }

  it("by guessing ids: every read and write answers 404 and changes nothing", async () => {
    const { t, me, theirPhoto, theirEdition, theirCard, theirOrder, theirGrandma } = await twoFamilies();

    for (const url of [
      `/api/media/${theirPhoto}`,
      `/api/media/${theirPhoto}/file/thumb`,
      `/api/media/${theirPhoto}/file/display`,
      `/api/media/${theirPhoto}/file/original`,
      `/api/postcards/${theirCard.id}`,
      `/api/postcards/${theirCard.id}/export?kind=front`,
      `/api/postcards/${theirCard.id}/export?kind=pdf`,
      `/api/editions/${theirEdition.id}`,
      `/api/orders/${theirOrder.id}`,
    ]) {
      expect((await me.get(url)).status, url).toBe(404);
    }
    expect((await me.patch(`/api/media/${theirPhoto}`, { sharing: "private", note: "mine now" })).status).toBe(404);
    expect((await me.del(`/api/media/${theirPhoto}`)).status).toBe(404);
    expect((await me.post(`/api/media/${theirPhoto}/reprocess`)).status).toBe(404);
    expect((await me.put(`/api/postcards/${theirCard.id}/design`, theirCard.design)).status).toBe(404);
    expect((await me.post(`/api/postcards/${theirCard.id}/status`, { status: "skipped" })).status).toBe(404);
    expect((await me.post(`/api/editions/${theirEdition.id}/approve`, {})).status).toBe(404);
    expect((await me.post(`/api/editions/${theirEdition.id}/skip`)).status).toBe(404);
    expect((await me.patch(`/api/editions/${theirEdition.id}`, { weekNote: "x" })).status).toBe(404);
    expect((await me.post(`/api/orders/${theirOrder.id}/retry`, {})).status).toBe(404);
    expect((await me.post(`/api/orders/${theirOrder.id}/cancel`)).status).toBe(404);
    expect((await me.patch(`/api/recipients/${theirGrandma.id}`, { name: "Changed" })).status).toBe(404);
    expect((await me.del(`/api/recipients/${theirGrandma.id}`)).status).toBe(404);

    const row = mediaRow(t, theirPhoto);
    expect(row).toMatchObject({ sharing: "eligible", note: "their private note", deleted_at: null });
    expect(t.ctx.db.prepare("SELECT name FROM recipients WHERE id = ?").get(theirGrandma.id)).toEqual({ name: "Their grandma" });
    expect(t.ctx.db.prepare("SELECT status FROM orders WHERE id = ?").get(theirOrder.id)).toEqual({ status: "submitted" });
    expect(t.ctx.db.prepare("SELECT week_note FROM editions WHERE id = ?").get(theirEdition.id)).toEqual({ week_note: null });
  });

  it("by listing: none of the other family's rows appear anywhere", async () => {
    const { me, theirPhoto, theirCard, theirOrder, theirGrandma } = await twoFamilies();
    const dump = JSON.stringify([
      (await me.get("/api/media?duplicates=1")).json,
      (await me.get("/api/recipients")).json,
      (await me.get("/api/editions")).json,
      (await me.get("/api/editions/current")).json,
      (await me.get("/api/orders")).json,
      (await me.get("/api/timeline")).json,
      (await me.get("/api/overview")).json,
      (await me.get("/api/automation")).json,
      (await me.get("/api/costs")).json,
      (await me.get("/api/milestones")).json,
    ]);
    for (const secret of [theirPhoto, theirCard.id, theirOrder.id, theirGrandma.id, "their private note", "Their grandma"]) {
      expect(dump.includes(secret), secret).toBe(false);
    }
  });

  it("by smuggling: their photograph cannot be put on my card, tagged, blocked or bulk-edited", async () => {
    const { t, mine, me, myEdition, theirPhoto, theirGrandma } = await twoFamilies();
    const myCard = myEdition.postcards[0];

    expect((await me.post(`/api/postcards/${myCard.id}/replace-photo`, { slot: 0, mediaId: theirPhoto })).status).toBe(404);
    const smuggled = { ...myCard.design, photos: [{ mediaId: theirPhoto, width: 800, height: 600, focus: { x: 0.5, y: 0.5 }, zoom: 1 }] };
    expect((await me.put(`/api/postcards/${myCard.id}/design`, smuggled)).status).toBe(400);
    expect(getPostcard(t.ctx, mine, myCard.id).design.photos.map((p) => p.mediaId)).not.toContain(theirPhoto);

    expect((await me.post("/api/milestones", { title: "Stolen moment", date: "2026-11-20", mediaId: theirPhoto })).status).toBe(404);

    const bulk = await me.post("/api/media/bulk", { ids: [theirPhoto], patch: { sharing: "private" } });
    expect(bulk.json).toMatchObject({ done: 0 });
    const bulkDelete = await me.post("/api/media/bulk", { ids: [theirPhoto], delete: true });
    expect(bulkDelete.json).toMatchObject({ done: 0 });
    expect(mediaRow(t, theirPhoto)).toMatchObject({ sharing: "eligible", deleted_at: null });

    // a block naming someone else's recipient is simply not recorded
    const myPhoto = myCard.design.photos[0].mediaId;
    const patched = await me.patch(`/api/media/${myPhoto}`, { blockedRecipientIds: [theirGrandma.id] });
    expect(patched.status).toBe(200);
    expect(patched.json.media.blockedRecipientIds).toEqual([]);
  });

  it("their export contains only their own archive", async () => {
    const { me, theirPhoto } = await twoFamilies();
    const res = await me.get("/api/data/export");
    expect(res.status).toBe(200);
    expect(res.raw.includes(Buffer.from(theirPhoto))).toBe(false);
    expect(res.raw.includes(Buffer.from("their private note"))).toBe(false);
  });
});

describe("settings never leak secrets back to the browser", () => {
  it("masks stored webhook addresses", async () => {
    const t = makeCtx();
    const hh = household(t);
    updateSettings(t.ctx, hh, { notifications: { slackWebhookUrl: "https://hooks.slack.com/services/T000/B000/SECRETSECRETSECRET" } });
    const me = (await http(t)).as(sessionCookie(t, hh));
    const body = JSON.stringify([(await me.get("/api/settings")).json, (await me.get("/api/me")).json]);
    expect(body).not.toContain("SECRETSECRETSECRET");
  });
});
