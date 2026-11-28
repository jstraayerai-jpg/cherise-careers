/**
 * Small safety properties: private storage that cannot be walked out of, a simulator
 * that can never be mistaken for a printer, and byte-range serving for video on iPhone.
 */
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "../src/util.ts";
import { SimulatedAdapter } from "../src/fulfillment/simulated.ts";
import { getSpec } from "../../shared/postcard/specs.ts";
import { addPhoto, household, http, ingestBuffer, makeCtx, mediaRow, sessionCookie } from "./helpers.ts";
import { processMedia } from "../src/media/process.ts";

describe("private storage", () => {
  it("round-trips bytes, reports size and usage, and forgets what is removed", async () => {
    const t = makeCtx();
    const s = t.ctx.storage;
    await s.put("h/hh_1/original/a.jpg", Buffer.from("AAAA"));
    await s.put("h/hh_1/thumb/a.jpg", Buffer.from("BB"));
    await s.put("h/hh_2/original/b.jpg", Buffer.from("CCCCCCCC"));
    expect((await s.get("h/hh_1/original/a.jpg")).toString()).toBe("AAAA");
    expect(await s.size("h/hh_1/thumb/a.jpg")).toBe(2);
    expect(await s.usage("h/hh_1")).toBe(6);
    expect(await s.usage("h/hh_2")).toBe(8);
    expect(await s.usage("h/nobody")).toBe(0);

    await s.remove("h/hh_1/thumb/a.jpg");
    expect(await s.exists("h/hh_1/thumb/a.jpg")).toBe(false);
    await s.remove("h/hh_1/thumb/a.jpg"); // removing twice is not an error
    await s.removePrefix("h/hh_1");
    expect(await s.usage("h/hh_1")).toBe(0);
    expect(await s.exists("h/hh_2/original/b.jpg")).toBe(true); // the neighbour is untouched
  });

  it("cannot be made to read, write or delete outside its own directory", async () => {
    const t = makeCtx();
    const s = t.ctx.storage;
    const outside = path.join(t.dir, "outside.txt");
    await fsp.writeFile(outside, "do not touch");

    // (refusing may be a synchronous throw or a rejection; either way nothing happens)
    const refused = (action: () => Promise<unknown>) => expect((async () => action())()).rejects.toThrow();
    for (const key of ["../outside.txt", "h/../../outside.txt", "h/hh_1/../../../outside.txt", "/etc/passwd", "h/hh_1/../../../../../../etc/passwd"]) {
      expect(() => s.path(key), key).toThrow();
      await refused(() => s.get(key));
      await refused(() => s.put(key, Buffer.from("x")));
      await refused(() => s.remove(key));
      await refused(() => s.size(key));
      expect(() => s.stream(key), key).toThrow();
    }
    for (const prefix of ["", ".", "..", "h/..", "../", "h/hh_1/../.."]) {
      await refused(() => s.removePrefix(prefix));
    }
    expect(await fsp.readFile(outside, "utf8")).toBe("do not touch");
  });

  it("writes files readable only by the server's own user, and leaves no half-written temp files", async () => {
    const t = makeCtx();
    await t.ctx.storage.put("h/hh_1/original/a.jpg", Buffer.alloc(100_000, 7));
    const full = t.ctx.storage.path("h/hh_1/original/a.jpg");
    expect(fs.statSync(full).mode & 0o077).toBe(0);
    expect(await fsp.readdir(path.dirname(full))).toEqual(["a.jpg"]);
    // the data directory itself is not world-readable either
    expect(fs.statSync(t.dir).mode & 0o077).toBe(0);
  });
});

describe("passphrases", () => {
  it("verifies the right passphrase, rejects others, and never stores it in the clear", () => {
    const stored = hashPassword("correct horse battery staple");
    expect(stored).not.toContain("correct horse");
    expect(stored).toMatch(/^scrypt\$/);
    expect(verifyPassword("correct horse battery staple", stored)).toBe(true);
    expect(verifyPassword("correct horse battery stapl", stored)).toBe(false);
    expect(verifyPassword("", stored)).toBe(false);
    // salted: the same passphrase never hashes the same way twice
    expect(hashPassword("correct horse battery staple")).not.toBe(stored);
  });

  it("rejects a malformed stored hash instead of throwing or accepting", () => {
    expect(verifyPassword("anything", "")).toBe(false);
    expect(verifyPassword("anything", "plaintext")).toBe(false);
    expect(verifyPassword("anything", "bcrypt$10$abc$def")).toBe(false);
  });
});

describe("the simulated printer can never be mistaken for a real one", () => {
  const sim = new SimulatedAdapter();
  const request = (key: string) => ({
    idempotencyKey: key,
    description: "x",
    to: { name: "Carol", address: { line1: "1 Main St", city: "Tampa", region: "FL", postalCode: "33601", country: "US" } },
    from: null,
    front: Buffer.from("f"),
    back: Buffer.from("b"),
    spec: getSpec("sim-a6"),
    metadata: {},
  });

  it("says it is simulated in its mode, its quotes and its order ids", async () => {
    expect(sim.mode()).toBe("simulated");
    for (const country of ["US", "DK", "PT", "JP"]) {
      const q = sim.quote(country);
      expect(q).toMatchObject({ mode: "simulated", basis: "simulated", provider: "simulated" });
      expect(q.note).toMatch(/Nothing is printed, mailed or charged/);
      expect(q.totalCents).toBe(q.printCents + q.postageCents);
      expect(q.totalCents).toBeGreaterThan(0);
    }
    const result = await sim.submit(request("k1"));
    expect(result.providerOrderId).toMatch(/^SIM-[A-Z0-9]+$/);
    expect(result.note).toMatch(/Simulated/);
    expect(result.expectedDelivery).toBeNull(); // it promises no delivery date
  });

  it("gives the same order for the same key and a different one for a different key", async () => {
    const a = await sim.submit(request("same-key"));
    const b = await sim.submit(request("same-key"));
    const c = await sim.submit(request("other-key"));
    expect(b.providerOrderId).toBe(a.providerOrderId);
    expect(c.providerOrderId).not.toBe(a.providerOrderId);
  });

  it("walks through its made-up delivery only as time passes, labelling every step as simulated", async () => {
    const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
    const order = ["submitted", "in_production", "mailed", "in_transit", "delivered"];
    let last = -1;
    for (const elapsed of [0, 5_000, 30_000, 90_000, 200_000, 600_000, 86_400_000]) {
      const s = await sim.status("SIM-X", ago(elapsed));
      expect(s.note).toMatch(/^Simulated/);
      const step = order.indexOf(s.status);
      expect(step).toBeGreaterThanOrEqual(last); // never goes backwards
      last = step;
    }
    expect((await sim.status("SIM-X", ago(0))).status).toBe("submitted");
    expect((await sim.status("SIM-X", ago(86_400_000))).status).toBe("delivered");
    expect((await sim.status("SIM-X", null)).status).toBe("submitted");
  });
});

describe("serving media to a phone", () => {
  it("answers byte-range requests, which iOS needs to play a video", async () => {
    const t = makeCtx();
    const hh = household(t);
    const clip = await fsp.readFile(path.join(import.meta.dirname, "fixtures", "tiny.mov"));
    const result = await ingestBuffer(t, hh, clip, { name: "IMG_7000.MOV", mime: "video/quicktime" });
    await processMedia(t.ctx, result.id!);
    const me = (await http(t)).as(sessionCookie(t, hh));
    const url = `/api/media/${result.id}/file/original`;

    const whole = await me.get(url);
    expect(whole.status).toBe(200);
    expect(whole.headers["accept-ranges"]).toBe("bytes");
    expect(Number(whole.headers["content-length"])).toBe(clip.length);
    expect(Buffer.compare(whole.raw, clip)).toBe(0);

    const head = await me.get(url, { range: "bytes=0-99" });
    expect(head.status).toBe(206);
    expect(head.headers["content-range"]).toBe(`bytes 0-99/${clip.length}`);
    expect(Buffer.compare(head.raw, clip.subarray(0, 100))).toBe(0);

    const tail = await me.get(url, { range: "bytes=1000-" });
    expect(tail.status).toBe(206);
    expect(tail.headers["content-range"]).toBe(`bytes 1000-${clip.length - 1}/${clip.length}`);
    expect(Buffer.compare(tail.raw, clip.subarray(1000))).toBe(0);

    const suffix = await me.get(url, { range: "bytes=-50" });
    expect(suffix.status).toBe(206);
    expect(Buffer.compare(suffix.raw, clip.subarray(clip.length - 50))).toBe(0);

    const beyond = await me.get(url, { range: `bytes=${clip.length + 10}-` });
    expect(beyond.status).toBe(416);
    expect(beyond.headers["content-range"]).toBe(`bytes */${clip.length}`);

    const clamped = await me.get(url, { range: `bytes=2000-999999` });
    expect(clamped.status).toBe(206);
    expect(clamped.headers["content-range"]).toBe(`bytes 2000-${clip.length - 1}/${clip.length}`);
  });

  it("offers the original as a download with a safe filename, and never a variant that does not exist", async () => {
    const t = makeCtx();
    const hh = household(t);
    const id = await addPhoto(t, hh, { seed: 5, name: 'we"ird name<>.jpg' });
    const me = (await http(t)).as(sessionCookie(t, hh));
    const res = await me.get(`/api/media/${id}/file/original`);
    expect(res.status).toBe(200);
    expect(String(res.headers["content-disposition"])).toMatch(/^attachment; filename="[\w.-]+"$/);
    expect((await me.get(`/api/media/${id}/file/secret`)).status).toBe(404);
    expect((await me.get(`/api/media/${id}/file/live`)).status).toBe(404); // not a Live Photo
    expect((await me.get(`/api/media/${id}/file/print`)).status).toBe(404); // print masters are internal
    // a photograph that is still being prepared has no thumbnail yet — say so, don't crash
    const pending = await addPhoto(t, hh, { seed: 6, unprocessed: true });
    expect((await me.get(`/api/media/${pending}/file/thumb`)).status).toBe(404);
    expect(mediaRow(t, pending).status).toBe("processing");
  });
});
