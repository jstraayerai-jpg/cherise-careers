/**
 * The HTTP surface, driven the way the web app drives it: sign-in, settings, recipients,
 * the weekly flow, and the parent's rights over their own data.
 */
import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { getSettings, updateSettings } from "../src/settings.ts";
import { addPhoto, analysis, drain, household, hoursAgo, http, image, makeCtx, mediaRow, orderRows, person, preparedWeek, sessionCookie, type Requester, type T } from "./helpers.ts";

const OWNER = { email: "parent@example.com", name: "Ana Parent", password: "a long passphrase 42", householdName: "The Test Family", childName: "Noah", childBirthDate: "2026-02-17" };

async function signedUp(t: T): Promise<{ me: Requester; hh: string; client: Awaited<ReturnType<typeof http>> }> {
  const client = await http(t);
  const me = client.as();
  const res = await me.post("/api/auth/setup", OWNER);
  expect(res.status).toBe(200);
  const hh = (t.ctx.db.prepare("SELECT household_id FROM users").get() as { household_id: string }).household_id;
  return { me, hh, client };
}

describe("signing in", () => {
  it("sets up the owner, signs out, and signs back in", async () => {
    const t = makeCtx();
    const client = await http(t);
    const me = client.as();

    expect((await me.get("/api/auth/state")).json).toMatchObject({ hasOwner: false, authenticated: false });
    const setup = await me.post("/api/auth/setup", OWNER);
    expect(setup.status).toBe(200);
    const cookieHeader = String(setup.headers["set-cookie"]);
    expect(cookieHeader).toMatch(/HttpOnly/i);
    expect(cookieHeader).toMatch(/SameSite=Lax/i);
    expect(cookieHeader).toMatch(/Path=\//);

    const profile = await me.get("/api/me");
    expect(profile.status).toBe(200);
    expect(profile.json).toMatchObject({ user: { name: "Ana Parent" }, household: { name: "The Test Family", isDemo: false }, subject: { name: "Noah", birthDate: "2026-02-17" } });
    expect((await me.get("/api/auth/state")).json).toMatchObject({ hasOwner: true, authenticated: true });

    const oldCookie = me.cookie!;
    expect((await me.post("/api/auth/logout")).status).toBe(200);
    expect((await me.get("/api/me")).status).toBe(401);
    // the session is gone on the server, not merely forgotten by the browser
    expect((await client.as(oldCookie).get("/api/me")).status).toBe(401);

    expect((await me.post("/api/auth/login", { email: "PARENT@example.com ", password: OWNER.password })).status).toBe(200);
    expect((await me.get("/api/me")).status).toBe(200);
  });

  it("stores the passphrase and the session only as hashes", async () => {
    const t = makeCtx();
    const { me } = await signedUp(t);
    const db = JSON.stringify([t.ctx.db.prepare("SELECT * FROM users").all(), t.ctx.db.prepare("SELECT * FROM sessions").all()]);
    expect(db).not.toContain(OWNER.password);
    expect(db).not.toContain(me.cookie!.split("=")[1]);
  });

  it("refuses a weak passphrase or a bad email, and creates nothing", async () => {
    const t = makeCtx();
    const me = (await http(t)).as();
    const weak = await me.post("/api/auth/setup", { ...OWNER, password: "short" });
    expect(weak.status).toBe(400);
    expect(weak.json.error.message).toMatch(/at least 10 characters/);
    expect((await me.post("/api/auth/setup", { ...OWNER, email: "not-an-email" })).status).toBe(400);
    expect(t.ctx.db.prepare("SELECT COUNT(*) AS n FROM users").get()).toEqual({ n: 0 });
    expect(t.ctx.db.prepare("SELECT COUNT(*) AS n FROM households").get()).toEqual({ n: 0 });
    expect(me.cookie).toBeNull();
  });

  it("refuses a second owner", async () => {
    const t = makeCtx();
    await signedUp(t);
    const intruder = (await http(t)).as();
    const res = await intruder.post("/api/auth/setup", { ...OWNER, email: "intruder@example.com", name: "Intruder" });
    expect(res.status).toBe(409);
    expect(intruder.cookie).toBeNull();
    expect(t.ctx.db.prepare("SELECT COUNT(*) AS n FROM users").get()).toEqual({ n: 1 });
  });

  it("gives the same answer for a wrong passphrase and an unknown email", async () => {
    const t = makeCtx();
    const { client } = await signedUp(t);
    const anon = client.as();
    const wrong = await anon.post("/api/auth/login", { email: OWNER.email, password: "not the passphrase" });
    const unknown = await anon.post("/api/auth/login", { email: "nobody@example.com", password: "not the passphrase" });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(unknown.json).toEqual(wrong.json);
    expect(anon.cookie).toBeNull();
  });

  it("slows down someone guessing the passphrase", async () => {
    const t = makeCtx();
    const { client } = await signedUp(t);
    const anon = client.as();
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) statuses.push((await anon.post("/api/auth/login", { email: OWNER.email, password: `guess number ${i}` })).status);
    expect(statuses.slice(0, 8).every((s) => s === 401)).toBe(true);
    expect(statuses.slice(8).every((s) => s === 429)).toBe(true);
    // and the lockout holds even for the right passphrase, so guessing cannot continue behind it
    const locked = await anon.post("/api/auth/login", { email: OWNER.email, password: OWNER.password });
    expect(locked.status).toBe(429);
    expect(locked.json.error.message).toMatch(/Too many attempts/);
  });
});

describe("requests from another site", () => {
  it("refuses a state-changing request carrying the session cookie from a foreign origin", async () => {
    const t = makeCtx();
    const { me, hh } = await signedUp(t);
    const id = await addPhoto(t, hh, { seed: 1 });

    const forged = await me.patch(`/api/media/${id}`, { sharing: "private" });
    expect(forged.status).toBe(200); // sanity: same request without an Origin header works
    await me.patch(`/api/media/${id}`, { sharing: "eligible" });

    for (const origin of ["https://evil.example", "http://localhost:9999", "https://localhost.evil.example", "http://evil.example:8787"]) {
      const res = await me.post("/api/media/bulk", { ids: [id], delete: true }, { origin });
      expect(res.status, origin).toBe(403);
      const del = await me.del("/api/data", { confirm: "delete everything" }, { origin });
      expect(del.status, origin).toBe(403);
    }
    expect(mediaRow(t, id).deleted_at).toBeNull();
  });

  it("refuses an opaque or malformed origin with a clean 403, not a server error", async () => {
    const t = makeCtx();
    const { me, hh } = await signedUp(t);
    const id = await addPhoto(t, hh, { seed: 2 });
    // Browsers send the literal string "null" from sandboxed frames, data: pages and some redirects.
    for (const origin of ["null", "not a url at all"]) {
      const res = await me.del(`/api/media/${id}`, undefined, { origin });
      expect(mediaRow(t, id).deleted_at, origin).toBeNull(); // refused either way…
      expect(res.status, origin).toBe(403); // …but as a refusal, not an internal error
    }
  });

  it("accepts the app's own origins", async () => {
    const t = makeCtx();
    const { me, hh } = await signedUp(t);
    const id = await addPhoto(t, hh, { seed: 3 });
    expect((await me.patch(`/api/media/${id}`, { favorite: true }, )).status).toBe(200);
    const sameHost = await me.post("/api/media/bulk", { ids: [id], patch: { favorite: false } }, { origin: "http://localhost:8787" });
    expect(sameHost.status).toBe(200);
    const devServer = await me.post("/api/media/bulk", { ids: [id], patch: { favorite: true } }, { origin: "http://localhost:5173" }); // the configured base URL
    expect(devServer.status).toBe(200);
  });
});

describe("how the API answers", () => {
  it("marks every response as private and never cacheable or indexable", async () => {
    const t = makeCtx();
    const { me } = await signedUp(t);
    const res = await me.get("/api/overview");
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBe("DENY");
    expect(String(res.headers["x-robots-tag"])).toMatch(/noindex/);
    expect(res.headers["referrer-policy"]).toBe("no-referrer");
  });

  it("answers an unknown endpoint and a malformed body with a clear client error, not a crash", async () => {
    const t = makeCtx();
    const { me, client } = await signedUp(t);
    const missing = await me.get("/api/no/such/thing");
    expect(missing.status).toBe(404);
    expect(missing.json.error.code).toBe("not_found");

    const broken = await client.app.inject({ method: "PATCH", url: "/api/settings", payload: "{not json", headers: { "content-type": "application/json", cookie: me.cookie!, host: "localhost:8787" } });
    expect(broken.statusCode).toBe(400);
    expect(JSON.parse(broken.payload).error.message).toBeTruthy();

    const wrongShape = await me.post("/api/recipients", "just a string");
    expect(wrongShape.status).toBe(400);
  });

  it("does not expose internals when something unexpected goes wrong", async () => {
    const t = makeCtx();
    const { me, hh } = await signedUp(t);
    const id = await addPhoto(t, hh, { seed: 4 });
    t.ctx.db.exec("DROP TABLE media_blocks"); // an impossible state, to provoke an internal error
    const res = await me.get(`/api/media/${id}`);
    expect(res.status).toBe(500);
    expect(res.json.error.code).toBe("internal");
    expect(JSON.stringify(res.json)).not.toMatch(/media_blocks|SQLITE|no such table|at .*\.ts/);
  });

  it("is alive without signing in, and says nothing else", async () => {
    const t = makeCtx();
    const res = await (await http(t)).as().get("/api/health");
    expect(res.status).toBe(200);
    expect(Object.keys(res.json).sort()).toEqual(["name", "ok", "time"]);
  });
});

describe("settings", () => {
  it("saves what is valid and reads it back", async () => {
    const t = makeCtx();
    const { me, hh } = await signedUp(t);
    const res = await me.patch("/api/settings", { household: { name: "Os Silva", timezone: "Europe/Copenhagen" }, schedule: { weekday: 6, hour: 7, minute: 30 }, automation: { monthlyBudgetCents: 2500, budgetCurrency: "EUR" }, display: { currency: "DKK" } });
    expect(res.status).toBe(200);
    const saved = (await me.get("/api/settings")).json.settings;
    expect(saved.household).toEqual({ name: "Os Silva", timezone: "Europe/Copenhagen" });
    expect(saved.schedule).toEqual({ weekday: 6, hour: 7, minute: 30 });
    expect(saved.automation).toMatchObject({ monthlyBudgetCents: 2500, autoSend: false, paused: false });
    expect(getSettings(t.ctx, hh).display.currency).toBe("DKK");
    expect((await me.get("/api/me")).json.household.name).toBe("Os Silva");
  });

  it("rejects an unknown time zone, an impossible schedule, a plain-http webhook and an unknown printer", async () => {
    const t = makeCtx();
    const { me, hh } = await signedUp(t);
    const before = JSON.stringify(getSettings(t.ctx, hh));
    const tz = await me.patch("/api/settings", { household: { timezone: "Mars/Olympus_Mons" } });
    expect(tz.status).toBe(400);
    expect(tz.json.error.message).toMatch(/time zone/i);
    expect((await me.patch("/api/settings", { schedule: { weekday: 9 } })).status).toBe(400);
    expect((await me.patch("/api/settings", { schedule: { hour: 24 } })).status).toBe(400);
    const hook = await me.patch("/api/settings", { notifications: { webhookUrl: "http://insecure.example/hook" } });
    expect(hook.status).toBe(400);
    expect(hook.json.error.message).toMatch(/https/);
    expect((await me.patch("/api/settings", { notifications: { slackWebhookUrl: "not a url" } })).status).toBe(400);
    expect((await me.patch("/api/settings", { fulfillment: { routing: { US: "some-other-printer" } } })).status).toBe(400);
    expect((await me.patch("/api/settings", { automation: { monthlyBudgetCents: -5 } })).status).toBe(400);
    expect(JSON.stringify(getSettings(t.ctx, hh))).toBe(before);
  });

  it("will not turn on automatic sending before parental consent", async () => {
    const t = makeCtx();
    const { me, hh } = await signedUp(t);
    const refused = await me.patch("/api/settings", { automation: { autoSend: true } });
    expect(refused.status).toBe(400);
    expect(refused.json.error.message).toMatch(/consent/i);
    expect(getSettings(t.ctx, hh).automation.autoSend).toBe(false);

    expect((await me.post("/api/settings/consent", { granted: true })).status).toBe(200);
    expect((await me.patch("/api/settings", { automation: { autoSend: true } })).status).toBe(200);
    expect(getSettings(t.ctx, hh).automation.autoSend).toBe(true);
  });

  it("records who gave consent and when — and withdrawing it really withdraws it, and switches automatic sending off", async () => {
    const t = makeCtx();
    const { me, hh } = await signedUp(t);
    const granted = await me.post("/api/settings/consent", { granted: true });
    expect(granted.json.settings.consent.parentalConsentBy).toBe("Ana Parent");
    expect(Date.parse(granted.json.settings.consent.parentalConsentAt)).toBeGreaterThan(Date.now() - 5000);
    await me.patch("/api/settings", { automation: { autoSend: true } });

    const withdrawn = await me.post("/api/settings/consent", { granted: false });
    expect(withdrawn.status).toBe(200);
    expect(getSettings(t.ctx, hh).consent).toEqual({ parentalConsentAt: null, parentalConsentBy: null });
    expect(getSettings(t.ctx, hh).automation.autoSend).toBe(false);
    expect((await me.get("/api/settings")).json.settings.consent.parentalConsentAt).toBeNull();
  });

  it("consent cannot be slipped in through the general settings endpoint", async () => {
    const t = makeCtx();
    const { me, hh } = await signedUp(t);
    await me.patch("/api/settings", { consent: { parentalConsentAt: "2020-01-01T00:00:00.000Z", parentalConsentBy: "nobody" }, automation: { paused: true } });
    expect(getSettings(t.ctx, hh).consent.parentalConsentAt).toBeNull();
    expect(getSettings(t.ctx, hh).automation.paused).toBe(false);
  });

  it("a webhook address can be set, comes back masked, and can be removed again", async () => {
    const t = makeCtx();
    const { me, hh } = await signedUp(t);
    const url = "https://hooks.example.test/services/not-a-real-hook/abcdefghijklmnopqrstuvwx";
    expect((await me.patch("/api/settings", { notifications: { slackWebhookUrl: url } })).status).toBe(200);
    expect(getSettings(t.ctx, hh).notifications.slackWebhookUrl).toBe(url);
    expect(JSON.stringify((await me.get("/api/settings")).json)).not.toContain("abcdefghijklmnopqrstuvwx");

    expect((await me.patch("/api/settings", { notifications: { slackWebhookUrl: null } })).status).toBe(200);
    expect(getSettings(t.ctx, hh).notifications.slackWebhookUrl).toBeNull();
  });

  it("the child's name and birthday can be changed", async () => {
    const t = makeCtx();
    const { me } = await signedUp(t);
    expect((await me.put("/api/subject", { name: "Noah Emil", birthDate: "2026-02-18" })).status).toBe(200);
    expect((await me.get("/api/me")).json.subject).toMatchObject({ name: "Noah Emil", birthDate: "2026-02-18" });
    expect((await me.put("/api/subject", { name: "", birthDate: null })).status).toBe(400);
    expect((await me.put("/api/subject", { name: "Noah", birthDate: "18/02/2026" })).status).toBe(400);
  });
});

describe("recipients", () => {
  const carol = { name: "Grandma Carol", addressee: "Carol Bennett", relationship: "Grandmother", address: { line1: "1425 Seagrape Lane", city: "Sarasota", region: "FL", postalCode: "34236", country: "us" }, language: "en", frequency: "weekly", tone: "warm" };

  it("adds, lists, pauses and updates a recipient", async () => {
    const t = makeCtx();
    const { me } = await signedUp(t);
    const created = await me.post("/api/recipients", carol);
    expect(created.status).toBe(200);
    expect(created.json.recipient).toMatchObject({ name: "Grandma Carol", status: "active", format: "auto", address: { country: "US" } });
    const id = created.json.recipient.id;

    const paused = await me.patch(`/api/recipients/${id}`, { status: "paused" });
    expect(paused.json.recipient).toMatchObject({ status: "paused", name: "Grandma Carol", address: { postalCode: "34236" } });
    const moved = await me.patch(`/api/recipients/${id}`, { address: { line1: "9 Palm Court", postalCode: "34237" } });
    expect(moved.json.recipient.address).toMatchObject({ line1: "9 Palm Court", city: "Sarasota", region: "FL", postalCode: "34237", country: "US" });

    const list = (await me.get("/api/recipients")).json.recipients;
    expect(list).toHaveLength(1);
    expect(list[0].stats).toMatchObject({ sent: 0, lastSentAt: null });
  });

  it("explains exactly what is wrong with an address", async () => {
    const t = makeCtx();
    const { me } = await signedUp(t);
    const post = (over: object, address: object = {}) => me.post("/api/recipients", { ...carol, ...over, address: { ...carol.address, ...address } });

    expect((await post({}, { postalCode: "3423" })).json.error.message).toMatch(/ZIP codes look like/);
    expect((await post({}, { region: "" })).json.error.message).toMatch(/two-letter state/);
    expect((await post({}, { country: "DK", postalCode: "80000", region: undefined })).json.error.message).toMatch(/Danish postal codes have four digits/);
    expect((await post({}, { country: "PT", postalCode: "1200", region: undefined })).json.error.message).toMatch(/Portuguese postal codes look like/);
    expect((await post({}, { line1: "" })).json.error.message).toMatch(/Street address is missing/);
    expect((await post({}, { country: "USA" })).status).toBe(400);
    expect((await post({ name: "  " })).json.error.message).toMatch(/Give this person a name/);
    expect((await post({ language: "fr" })).status).toBe(400);
    expect((await post({ frequency: "daily" })).status).toBe(400);
    expect((await post({ digitalEmail: "not-an-email" })).json.error.message).toMatch(/email/i);
    for (const res of [await post({}, { postalCode: "3423" })]) expect(res.status).toBe(400);
    expect(t.ctx.db.prepare("SELECT COUNT(*) AS n FROM recipients").get()).toEqual({ n: 0 });
  });

  it("an edit that would make the address undeliverable is refused and the old address is kept", async () => {
    const t = makeCtx();
    const { me } = await signedUp(t);
    const id = (await me.post("/api/recipients", carol)).json.recipient.id;
    const res = await me.patch(`/api/recipients/${id}`, { address: { postalCode: "ABCDE" } });
    expect(res.status).toBe(400);
    expect((await me.get("/api/recipients")).json.recipients[0].address.postalCode).toBe("34236");
  });

  it("removing someone who has received cards keeps the cards but forgets the address", async () => {
    const t = makeCtx();
    const hh = household(t);
    const grandma = person(t, hh);
    const edition = await preparedWeek(t, hh);
    const me = (await http(t)).as(sessionCookie(t, hh));
    await me.post(`/api/editions/${edition.id}/approve`, {});
    await drain(t);

    expect((await me.del(`/api/recipients/${grandma.id}`)).status).toBe(200);
    expect((await me.get("/api/recipients")).json.recipients).toEqual([]);
    const row = t.ctx.db.prepare("SELECT address_json, deleted_at FROM recipients WHERE id = ?").get(grandma.id) as { address_json: string; deleted_at: string };
    expect(row.deleted_at).toBeTruthy();
    expect(row.address_json).not.toMatch(/Seagrape|34236/);
    // the card is still in the timeline, and the order history survives
    expect((await me.get("/api/orders")).json.orders).toHaveLength(1);
    const timeline = JSON.stringify((await me.get("/api/timeline")).json);
    expect(timeline).toContain(edition.postcards[0].id);
    // and nothing further is prepared for them
    expect((await me.get(`/api/editions/${edition.id}`)).status).toBe(200);
  });

  it("removing someone with no history removes them entirely", async () => {
    const t = makeCtx();
    const { me } = await signedUp(t);
    const id = (await me.post("/api/recipients", carol)).json.recipient.id;
    expect((await me.del(`/api/recipients/${id}`)).status).toBe(200);
    expect(t.ctx.db.prepare("SELECT COUNT(*) AS n FROM recipients").get()).toEqual({ n: 0 });
  });
});

describe("uploading by hand", () => {
  it("stores new photographs privately by default, reports duplicates and rejects, and prepares them in the background", async () => {
    const t = makeCtx();
    const { me, hh } = await signedUp(t);
    const a = await image(11);
    const b = await image(12);

    const res = await me.upload("/api/media/upload", [
      { filename: "IMG_0011.jpg", contentType: "image/jpeg", data: a },
      { filename: "IMG_0012.jpg", contentType: "image/jpeg", data: b },
      { filename: "IMG_0011 copy.jpg", contentType: "image/jpeg", data: a },
      { filename: "shopping-list.txt", contentType: "text/plain", data: Buffer.from("milk, nappies") },
    ]);
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ stored: 2, duplicates: 1, rejected: 1 });
    expect(res.json.results.map((r: { outcome: string }) => r.outcome)).toEqual(["stored", "stored", "duplicate", "rejected"]);

    let list = (await me.get("/api/media")).json;
    expect(list.total).toBe(2);
    expect(list.items.every((m: { status: string; sharing: string; source: string; contributor: string }) => m.status === "processing" && m.sharing === "private" && m.source === "upload" && m.contributor === "Ana Parent")).toBe(true);
    expect(list.counts).toMatchObject({ total: 2, processing: 2, private: 2, eligible: 0 });

    await drain(t);
    list = (await me.get("/api/media")).json;
    expect(list.items.every((m: { status: string; width: number }) => m.status === "ready" && m.width === 1200)).toBe(true);
    expect((await me.get(`/api/media/${list.items[0].id}/file/display`)).status).toBe(200);
    void hh;
  });

  it("marks them shareable when the parent says these may go on postcards", async () => {
    const t = makeCtx();
    const { me } = await signedUp(t);
    const res = await me.upload("/api/media/upload?sharing=eligible", [{ filename: "a.jpg", contentType: "image/jpeg", data: await image(13) }]);
    expect(res.json.stored).toBe(1);
    expect(mediaRow(t, res.json.results[0].id).sharing).toBe("eligible");
  });

  it("refuses a request that is not an upload", async () => {
    const t = makeCtx();
    const { me } = await signedUp(t);
    const res = await me.post("/api/media/upload", { file: "nope" });
    expect(res.status).toBe(400);
    expect(res.json.error.message).toMatch(/multipart/);
  });

  it("filters and searches the archive", async () => {
    const t = makeCtx();
    const { me, hh } = await signedUp(t);
    const beach = await addPhoto(t, hh, { seed: 14, note: "First time at the sea", favorite: true, at: hoursAgo(30) });
    const garden = await addPhoto(t, hh, { seed: 15, sharing: "private", at: hoursAgo(60) });
    t.ctx.db.prepare("INSERT INTO media_analysis (media_id, cache_key, provider, model, result_json, created_at) VALUES (?, 'fake:v1', 'fake', 'm', ?, ?)").run(garden, JSON.stringify(analysis({ description: "A baby beside a watering can.", tags: ["garden", "watering"] })), new Date().toISOString());

    const ids = async (q: string) => ((await me.get(`/api/media?${q}`)).json.items as { id: string }[]).map((m) => m.id);
    expect(await ids("")).toEqual([beach, garden]); // newest first
    expect(await ids("sharing=eligible")).toEqual([beach]);
    expect(await ids("sharing=private")).toEqual([garden]);
    expect(await ids("favorite=1")).toEqual([beach]);
    expect(await ids("q=sea")).toEqual([beach]);
    expect(await ids("q=WATERING")).toEqual([garden]);
    expect(await ids("q=nothing-matches-this")).toEqual([]);
    expect(await ids("q=%25")).toEqual([beach, garden]); // a stray % is not a wildcard that breaks the search
    expect(await ids(`from=${encodeURIComponent(hoursAgo(40).toISOString())}`)).toEqual([beach]);
  });
});

describe("the weekly flow over HTTP", () => {
  it("prepares the week on request, shows it for review, approves it and reports the order", async () => {
    const t = makeCtx();
    const hh = household(t);
    person(t, hh);
    await addPhoto(t, hh, { seed: 21, at: hoursAgo(20) });
    const me = (await http(t)).as(sessionCookie(t, hh));

    expect((await me.get("/api/editions/current")).json).toEqual({ edition: null, candidates: [] });
    const run = await me.post("/api/editions/run", {});
    expect(run.status).toBe(200);
    await drain(t);
    expect((await me.get(`/api/jobs/${run.json.jobId}`)).json.job.status).toBe("succeeded");

    const current = (await me.get("/api/editions/current")).json;
    expect(current.edition.status).toBe("ready");
    expect(current.edition.postcards).toHaveLength(1);
    expect(current.candidates.map((m: { id: string }) => m.id)).toContain(current.edition.postcards[0].design.photos[0].mediaId);
    const overview = (await me.get("/api/overview")).json;
    expect(overview.stage).toBe("Approve");
    expect(overview.edition.id).toBe(current.edition.id);

    const noted = await me.patch(`/api/editions/${current.edition.id}`, { weekNote: "  He clapped for the first time.  " });
    expect(noted.json.edition.weekNote).toBe("He clapped for the first time.");

    const card = current.edition.postcards[0];
    const edited = await me.put(`/api/postcards/${card.id}/design`, { ...card.design, text: { ...card.design.text, message: "Typed by a parent." }, palette: "sage" });
    expect(edited.status).toBe(200);
    expect(edited.json.postcard).toMatchObject({ messageSource: "edited", design: { palette: "sage" } });
    const tooLong = await me.put(`/api/postcards/${card.id}/design`, { ...card.design, text: { ...card.design.text, message: "x".repeat(701) } });
    expect(tooLong.status).toBe(400);
    expect(tooLong.json.error.message).toMatch(/too long for a postcard/);

    const approved = await me.post(`/api/editions/${current.edition.id}/approve`, {});
    expect(approved.json).toMatchObject({ approved: 1, problems: [] });
    await drain(t);
    const orders = (await me.get("/api/orders")).json.orders;
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({ mode: "simulated", status: "submitted", recipientName: "Grandma" });
    expect(orders[0].providerOrderId).toMatch(/^SIM-/);

    // an approved-and-sent card can no longer be edited or reopened
    expect((await me.put(`/api/postcards/${card.id}/design`, card.design)).status).toBe(409);
    expect((await me.post(`/api/postcards/${card.id}/status`, { status: "draft" })).status).toBe(409);
    expect((await me.get("/api/overview")).json.counts.postcards).toBe(1);
  });

  it("will not prepare a week while everything is paused, and the pause is one request", async () => {
    const t = makeCtx();
    const hh = household(t);
    person(t, hh);
    const me = (await http(t)).as(sessionCookie(t, hh));
    expect((await me.post("/api/automation/pause", { paused: true })).json).toMatchObject({ paused: true });
    expect(getSettings(t.ctx, hh).automation.paused).toBe(true);
    const run = await me.post("/api/editions/run", {});
    expect(run.status).toBe(409);
    expect(run.json.error.message).toMatch(/paused/i);
    expect((await me.get("/api/overview")).json.attention.map((a: { title: string }) => a.title)).toContain("Everything is paused");
    expect((await me.post("/api/automation/pause", { paused: false })).json).toMatchObject({ paused: false });
    expect((await me.post("/api/editions/run", {})).status).toBe(200);
  });

  it("resuming releases a card that was approved during the pause", async () => {
    const t = makeCtx();
    const hh = household(t);
    person(t, hh);
    const edition = await preparedWeek(t, hh);
    const me = (await http(t)).as(sessionCookie(t, hh));
    await me.post("/api/automation/pause", { paused: true });
    const approved = await me.post(`/api/editions/${edition.id}/approve`, {});
    expect(approved.json.problems[0].message).toMatch(/paused/i);
    await drain(t);
    expect(orderRows(t)[0].status).toBe("needs_attention");

    const resumed = await me.post("/api/automation/pause", { paused: false });
    expect(resumed.json.released).toBe(1);
    await drain(t);
    expect(orderRows(t)).toHaveLength(1);
    expect(orderRows(t)[0].status).toBe("submitted");
  });

  it("tells the parent on the home screen what needs them", async () => {
    const t = makeCtx();
    const hh = household(t);
    const me = (await http(t)).as(sessionCookie(t, hh));
    const held = await addPhoto(t, hh, { seed: 22 });
    t.ctx.db.prepare("UPDATE media SET sharing = 'held', held_reason = 'Held for you to check: it looks like bath time.' WHERE id = ?").run(held);
    const overview = (await me.get("/api/overview")).json;
    const titles = overview.attention.map((a: { title: string }) => a.title);
    expect(titles).toContain("1 photograph on hold");
    expect(titles).toContain("Add someone to send to");
    expect(overview.counts).toMatchObject({ memories: 1, held: 1, eligible: 0, recipients: 0 });
    expect(overview.ai).toMatchObject({ connected: false, provider: "local" });
  });

  it("keeps simulated money apart from real money in the cost summary", async () => {
    const t = makeCtx();
    const hh = household(t);
    person(t, hh);
    const edition = await preparedWeek(t, hh);
    const me = (await http(t)).as(sessionCookie(t, hh));
    await me.post(`/api/editions/${edition.id}/approve`, {});
    await drain(t);
    const costs = (await me.get("/api/costs")).json;
    expect(costs.thisMonth.print).toBe(0);
    expect(costs.thisMonth.postage).toBe(0);
    expect(costs.thisMonth.simulated).toBeGreaterThan(0);
    expect(costs.budget.spentCents).toBe(0);
    expect(costs.recipients[0]).toMatchObject({ name: "Grandma", simulated: true, basis: "simulated", sentLive: 0 });
    expect(costs.recipients[0].perYear).toBe(52);
    expect(costs.recipients[0].annual).toBeCloseTo(costs.recipients[0].perCard * 52, 6);
  });
});

describe("milestones are only ever what a parent confirmed", () => {
  it("offers the AI's guess as a question; yes records it, no stops it being asked again", async () => {
    const t = makeCtx();
    const hh = household(t);
    const me = (await http(t)).as(sessionCookie(t, hh));
    const steps = await addPhoto(t, hh, { seed: 31, at: hoursAgo(30) });
    const food = await addPhoto(t, hh, { seed: 32, at: hoursAgo(50) });
    const insert = t.ctx.db.prepare("INSERT INTO media_analysis (media_id, cache_key, provider, model, result_json, created_at) VALUES (?, 'fake:v1', 'fake', 'm', ?, ?)");
    insert.run(steps, JSON.stringify(analysis({ possibleMilestone: "First steps?" })), new Date().toISOString());
    insert.run(food, JSON.stringify(analysis({ possibleMilestone: "First taste of solid food?" })), new Date().toISOString());

    let state = (await me.get("/api/milestones")).json;
    expect(state.milestones).toEqual([]);
    expect(state.suggestions.map((s: { question: string }) => s.question).sort()).toEqual(["First steps?", "First taste of solid food?"]);
    // an unanswered question is not a milestone anywhere the family might read it
    expect(JSON.stringify((await me.get("/api/timeline")).json.months.map((m: { milestones: unknown[] }) => m.milestones))).not.toMatch(/First steps/);

    const day = hoursAgo(30).toISOString().slice(0, 10);
    expect((await me.post("/api/milestones", { title: "First steps", date: day, mediaId: steps, source: "suggested" })).status).toBe(200);
    expect((await me.post("/api/milestones", { title: "First taste of solid food", date: day, mediaId: food, source: "suggested", confirmed: false })).status).toBe(200);

    state = (await me.get("/api/milestones")).json;
    expect(state.milestones.map((m: { title: string }) => m.title)).toEqual(["First steps"]);
    expect(state.suggestions).toEqual([]);
    const timeline = JSON.stringify((await me.get("/api/timeline")).json);
    expect(timeline).toMatch(/"title":"First steps"/);
    expect(timeline).not.toMatch(/"title":"First taste of solid food"/);
  });

  it("validates what the parent types", async () => {
    const t = makeCtx();
    const hh = household(t);
    const me = (await http(t)).as(sessionCookie(t, hh));
    expect((await me.post("/api/milestones", { title: "", date: "2026-11-20" })).json.error.message).toMatch(/name/);
    expect((await me.post("/api/milestones", { title: "Sat up", date: "20 Nov" })).json.error.message).toMatch(/date/i);
    const ok = await me.post("/api/milestones", { title: "Sat up", date: "2026-11-20" });
    expect(ok.status).toBe(200);
    expect((await me.del(`/api/milestones/${ok.json.id}`)).status).toBe(200);
    expect((await me.get("/api/milestones")).json.milestones).toEqual([]);
  });
});

describe("tokens for devices and assistants", () => {
  it("shows a new token exactly once and lists only a hint afterwards", async () => {
    const t = makeCtx();
    const { me } = await signedUp(t);
    const created = await me.post("/api/tokens", { name: "Dad's iPhone", kind: "ingest", contributor: "Dad" });
    expect(created.status).toBe(200);
    expect(created.json.token).toMatch(/^agl_ingest_/);
    const listed = (await me.get("/api/tokens")).json.tokens;
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ name: "Dad's iPhone", kind: "ingest", contributor: "Dad", lastUsedAt: null });
    expect(JSON.stringify(listed)).not.toContain(created.json.token);

    expect((await me.post("/api/tokens", { name: "", kind: "ingest" })).status).toBe(400);
    expect((await me.post("/api/tokens", { name: "x", kind: "root" })).status).toBe(400);
    expect((await me.del(`/api/tokens/${created.json.id}`)).status).toBe(200);
    expect((await me.get("/api/tokens")).json.tokens).toEqual([]);
  });
});

describe("the parent's rights over their own data", () => {
  it("exports everything as a zip: a readable index, the original files, the cards — and no secrets", async () => {
    const t = makeCtx();
    const { me, hh } = await signedUp(t);
    await me.post("/api/recipients", { name: "Grandma", address: { line1: "1425 Seagrape Lane", city: "Sarasota", region: "FL", postalCode: "34236", country: "US" } });
    const original = await image(41);
    const id = await addPhoto(t, hh, { buffer: original, note: "A note to keep", at: hoursAgo(20) });
    const token = (await me.post("/api/tokens", { name: "Mac", kind: "ingest" })).json.token as string;
    updateSettings(t.ctx, hh, { notifications: { slackWebhookUrl: "https://hooks.slack.com/services/T0/B0/THE-WEBHOOK-SECRET" } });
    await me.post("/api/editions/run", {});
    await drain(t);
    const edition = (await me.get("/api/editions/current")).json.edition;
    await me.post(`/api/editions/${edition.id}/approve`, {});
    await drain(t);

    const res = await me.get("/api/data/export");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe("application/zip");
    expect(String(res.headers["content-disposition"])).toMatch(/attachment; filename="afterglow-export-\d{4}-\d{2}-\d{2}\.zip"/);

    const files = unzipSync(new Uint8Array(res.raw));
    const names = Object.keys(files);
    expect(names).toContain("afterglow.json");
    const index = JSON.parse(Buffer.from(files["afterglow.json"]).toString("utf8"));
    expect(index.media.map((m: { id: string }) => m.id)).toEqual([id]);
    expect(index.media[0].note).toBe("A note to keep");
    expect(index.recipients).toHaveLength(1);
    expect(index.editions).toHaveLength(1);
    expect(index.postcards).toHaveLength(1);
    expect(index.orders).toHaveLength(1);
    expect(index.subjects[0].name).toBe("Noah");

    const originalEntry = names.find((n) => n.startsWith("originals/") && n.includes(id));
    expect(originalEntry).toBeTruthy();
    expect(Buffer.compare(Buffer.from(files[originalEntry!]), original)).toBe(0);
    const pdf = names.find((n) => n.startsWith("postcards/") && n.endsWith(".pdf"));
    expect(pdf).toBeTruthy();
    expect(Buffer.from(files[pdf!]).subarray(0, 5).toString()).toBe("%PDF-");

    const everything = Buffer.from(files["afterglow.json"]).toString("utf8");
    expect(everything).not.toContain(token);
    expect(everything).not.toContain("THE-WEBHOOK-SECRET");
    expect(everything).not.toMatch(/scrypt\$/);
    expect(everything).not.toMatch(/token_hash|password_hash/);
  });

  it("deletes everything only with the exact phrase, removes the files too, and leaves the account", async () => {
    const t = makeCtx();
    const { me, hh } = await signedUp(t);
    await me.post("/api/recipients", { name: "Grandma", address: { line1: "1425 Seagrape Lane", city: "Sarasota", region: "FL", postalCode: "34236", country: "US" } });
    await addPhoto(t, hh, { seed: 42, at: hoursAgo(20) });
    await me.post("/api/tokens", { name: "Mac", kind: "ingest" });
    await me.post("/api/editions/run", {});
    await drain(t);
    const edition = (await me.get("/api/editions/current")).json.edition;
    await me.post(`/api/editions/${edition.id}/approve`, {});
    await drain(t);
    expect(await t.ctx.storage.usage(`h/${hh}`)).toBeGreaterThan(10_000);

    for (const confirm of ["", "yes", "delete", "delete everything please"]) {
      const res = await me.del("/api/data", { confirm });
      expect(res.status, JSON.stringify(confirm)).toBe(400);
    }
    expect(t.ctx.db.prepare("SELECT COUNT(*) AS n FROM media").get()).toEqual({ n: 1 });

    const done = await me.del("/api/data", { confirm: " Delete Everything " });
    expect(done.status).toBe(200);
    for (const table of ["media", "media_analysis", "recipients", "editions", "postcards", "postcard_media", "orders", "milestones", "api_tokens", "cost_events", "notices", "jobs"]) {
      expect(t.ctx.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get(), table).toEqual({ n: 0 });
    }
    expect(await t.ctx.storage.usage(`h/${hh}`)).toBe(0);

    // the account remains, usable, and the deletion itself is on record
    expect((await me.get("/api/me")).status).toBe(200);
    expect((await me.get("/api/overview")).json.counts.memories).toBe(0);
    expect(t.ctx.db.prepare("SELECT action FROM audit_log WHERE household_id = ? ORDER BY at DESC LIMIT 1").get(hh)).toEqual({ action: "data.deleted" });
  });

  it("deleting one family's data leaves another's untouched", async () => {
    const t = makeCtx();
    const mine = household(t, { name: "Mine" });
    const theirs = household(t, { name: "Theirs" });
    await addPhoto(t, mine, { seed: 43 });
    const kept = await addPhoto(t, theirs, { seed: 44 });
    const me = (await http(t)).as(sessionCookie(t, mine));
    expect((await me.del("/api/data", { confirm: "delete everything" })).status).toBe(200);
    expect(mediaRow(t, kept)).toMatchObject({ household_id: theirs, deleted_at: null });
    expect(await t.ctx.storage.exists(String(mediaRow(t, kept).original_key))).toBe(true);
  });
});
