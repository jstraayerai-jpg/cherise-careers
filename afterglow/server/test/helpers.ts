/**
 * Shared test kit. Every test gets its own instance in a fresh temporary directory,
 * a `fetch` that refuses any network call it was not told to expect, and fake AI
 * providers. Nothing here ever reaches a real service.
 */
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp, { type Sharp } from "sharp";
import { afterEach } from "vitest";
import type { FastifyInstance } from "fastify";
import type { Edition, MediaAnalysis, MediaSource, Recipient, Sharing } from "../../shared/types.ts";
import { runWeekly } from "../src/pipeline.ts";
import { buildApp } from "../src/api/app.ts";
import { createSession, SESSION_COOKIE } from "../src/auth.ts";
import type { Config } from "../src/config.ts";
import type { Ctx } from "../src/context.ts";
import { providerOverrides } from "../src/curation/curate.ts";
import type { Story, StoryInput, StoryProvider, Usage, VisionInput, VisionProvider, VisionResult } from "../src/curation/provider.ts";
import type { FulfillmentAdapter, StatusResult, SubmitRequest, SubmitResult } from "../src/fulfillment/adapter.ts";
import { ProviderError } from "../src/fulfillment/adapter.ts";
import { adapters } from "../src/fulfillment/registry.ts";
import { createContext } from "../src/index.ts";
import { drain as drainQueue } from "../src/jobs/queue.ts";
import { processMedia } from "../src/media/process.ts";
import { ingestFile, type IngestResult } from "../src/media/repo.ts";
import { createRecipient } from "../src/recipients.ts";
import { createHousehold, updateSettings } from "../src/settings.ts";
import { getSpec } from "../../shared/postcard/specs.ts";
import type { CostEstimate, OrderMode } from "../../shared/types.ts";

// ───────────────────────────── instance ─────────────────────────────

export interface FetchCall {
  url: string;
  host: string;
  path: string;
  method: string;
  headers: Headers;
  body: unknown;
}

export interface T {
  ctx: Ctx;
  dir: string;
  /** Every outbound request the instance attempted. */
  calls: FetchCall[];
  /** Answer requests to a host. Anything else throws, failing the test loudly. */
  respond(host: string, handler: (call: FetchCall) => Response | Promise<Response>): void;
}

const open: T[] = [];

export function makeCtx(overrides: Partial<Config> = {}): T {
  const dir = path.join(os.tmpdir(), `afterglow-test-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  const calls: FetchCall[] = [];
  const handlers = new Map<string, (call: FetchCall) => Response | Promise<Response>>();
  const stub: typeof fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const u = new URL(url);
    const call: FetchCall = { url, host: u.host, path: u.pathname, method: (init?.method ?? "GET").toUpperCase(), headers: new Headers(init?.headers), body: init?.body };
    calls.push(call);
    const handler = handlers.get(u.host);
    if (!handler) throw new Error(`Unexpected network call in a test: ${call.method} ${url}`);
    return handler(call);
  };
  const ctx = createContext(
    { dataDir: dir, env: "test", scheduler: false, anthropicApiKey: null, lobApiKey: null, allowLiveOrders: false, demoGuest: true, baseUrl: "http://localhost:5173", ...overrides },
    { fetch: stub, log: { info() {}, warn() {}, error() {} } },
  );
  const t: T = { ctx, dir, calls, respond: (host, handler) => void handlers.set(host, handler) };
  open.push(t);
  return t;
}

const apps: FastifyInstance[] = [];

afterEach(async () => {
  providerOverrides.vision = undefined;
  providerOverrides.story = undefined;
  for (const app of apps.splice(0)) await app.close();
  for (const t of open.splice(0)) {
    try {
      t.ctx.db.close();
    } catch {
      /* already closed by the test */
    }
    await fsp.rm(t.dir, { recursive: true, force: true });
  }
});

export const drain = (t: T) => drainQueue(t.ctx);

/** Make every queued job due now (retries are scheduled into the future by backoff). */
export function makeJobsDue(t: T): void {
  t.ctx.db.prepare("UPDATE jobs SET run_at = ? WHERE status = 'queued'").run(new Date(Date.now() - 1000).toISOString());
}

// ───────────────────────────── households and people ─────────────────────────────

export function household(t: T, opts: { name?: string; demo?: boolean; consent?: boolean; settings?: unknown; child?: string | null } = {}): string {
  const hh = createHousehold(t.ctx, opts.name ?? "Test family", !!opts.demo, opts.settings ?? {});
  if (opts.child !== null) {
    t.ctx.db.prepare("INSERT INTO subjects (id, household_id, name, birth_date, created_at) VALUES (?, ?, ?, '2026-02-17', ?)").run(`sub_${hh}`, hh, opts.child ?? "Noah", new Date().toISOString());
  }
  if (opts.consent) updateSettings(t.ctx, hh, { consent: { parentalConsentAt: new Date().toISOString(), parentalConsentBy: "Test parent" } });
  return hh;
}

export function person(t: T, hh: string, overrides: Record<string, unknown> = {}): Recipient {
  return createRecipient(t.ctx, hh, {
    name: "Grandma",
    addressee: "Carol Bennett",
    relationship: "Grandmother",
    address: { line1: "1425 Seagrape Lane", city: "Sarasota", region: "FL", postalCode: "34236", country: "US" },
    language: "en",
    frequency: "weekly",
    tone: "warm",
    ...overrides,
  });
}

export const DENMARK = { line1: "Birkevej 12", city: "Aarhus C", postalCode: "8000", country: "DK" };

// ───────────────────────────── photographs ─────────────────────────────

function rng(seed: number): () => number {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

export interface ImageOptions {
  width?: number;
  height?: number;
  /** Gaussian blur sigma: makes a soft photograph. */
  blur?: number;
  /** Brightness multiplier: a re-saved copy of the same picture. */
  brightness?: number;
  exif?: Parameters<Sharp["withExif"]>[0];
  /** EXIF orientation tag (6 = the phone was held upright; pixels are stored sideways). */
  orientation?: number;
  format?: "jpeg" | "png";
}

/**
 * A structured picture: a seeded patchwork of blocks and discs. Different seeds give
 * very different perceptual hashes; the same seed gives the same picture.
 */
export async function image(seed: number, opts: ImageOptions = {}): Promise<Buffer> {
  const w = opts.width ?? 1200;
  const h = opts.height ?? 900;
  const r = rng(seed);
  const cols = 6;
  const rows = 5;
  let cells = "";
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const v = Math.floor(r() * 256);
      const tint = Math.floor(r() * 60);
      cells += `<rect x="${(x * w) / cols}" y="${(y * h) / rows}" width="${w / cols + 1}" height="${h / rows + 1}" fill="rgb(${v},${Math.max(0, v - tint)},${Math.min(255, v + tint)})"/>`;
    }
  }
  for (let i = 0; i < 4; i++) {
    cells += `<circle cx="${r() * w}" cy="${r() * h}" r="${(0.05 + r() * 0.12) * w}" fill="rgb(${Math.floor(r() * 256)},${Math.floor(r() * 256)},${Math.floor(r() * 256)})"/>`;
  }
  // fine detail so a sharp picture measures as sharp
  for (let i = 0; i < 60; i++) cells += `<rect x="${r() * w}" y="${r() * h}" width="3" height="${20 + r() * 60}" fill="${r() > 0.5 ? "#000" : "#fff"}"/>`;
  let img = sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${cells}</svg>`));
  if (opts.blur) img = sharp(await img.png().toBuffer()).blur(opts.blur);
  if (opts.brightness) img = sharp(await img.png().toBuffer()).modulate({ brightness: opts.brightness });
  const out = opts.format === "png" ? img.png() : img.jpeg({ quality: 90 });
  if (opts.orientation) return out.withMetadata({ orientation: opts.orientation }).toBuffer();
  return (opts.exif ? out.withExif(opts.exif) : out).toBuffer();
}

export interface PhotoOptions extends ImageOptions {
  seed?: number;
  buffer?: Buffer;
  name?: string;
  mime?: string;
  /** When it was taken (used because generated images carry no EXIF date). */
  at?: string | Date;
  sharing?: Sharing;
  source?: MediaSource;
  note?: string;
  favorite?: boolean;
  /** Leave it in "processing" (as if the worker has not got to it yet). */
  unprocessed?: boolean;
}

let counter = 0;

export async function ingestBuffer(t: T, hh: string, buffer: Buffer, opts: { name: string; mime: string; source?: MediaSource; sharing?: Sharing; at?: string | Date }): Promise<IngestResult> {
  const tmp = path.join(t.dir, "incoming");
  await fsp.mkdir(tmp, { recursive: true });
  const file = path.join(tmp, `${++counter}-${opts.name}`);
  await fsp.writeFile(file, buffer);
  return ingestFile(t.ctx, hh, {
    filePath: file,
    filename: opts.name,
    mime: opts.mime,
    source: opts.source ?? "upload",
    sharing: opts.sharing,
    capturedAtHint: opts.at ? new Date(opts.at).toISOString() : null,
  });
}

/** Add one photograph the way the app does: ingest, then process. Returns the media id. */
export async function addPhoto(t: T, hh: string, opts: PhotoOptions = {}): Promise<string> {
  const seed = opts.seed ?? ++counter + 1000;
  const buffer = opts.buffer ?? (await image(seed, opts));
  const result = await ingestBuffer(t, hh, buffer, {
    name: opts.name ?? `IMG_${String(seed).padStart(4, "0")}.jpg`,
    mime: opts.mime ?? "image/jpeg",
    source: opts.source,
    sharing: opts.sharing ?? "eligible",
    at: opts.at ?? new Date(Date.now() - 3600e3),
  });
  if (result.outcome !== "stored" || !result.id) throw new Error(`test photo was not stored: ${result.outcome} — ${result.message}`);
  // A favourite is known before processing, as when the parent hearts it while it is still being prepared.
  if (opts.favorite) t.ctx.db.prepare("UPDATE media SET favorite = 1 WHERE id = ?").run(result.id);
  if (opts.note) t.ctx.db.prepare("UPDATE media SET note = ? WHERE id = ?").run(opts.note, result.id);
  if (!opts.unprocessed) await processMedia(t.ctx, result.id);
  return result.id;
}

export const hoursAgo = (h: number) => new Date(Date.now() - h * 3600e3);

/** One fixed "now" per test file, so two runs in a test can never straddle a week boundary. */
export const WEEK_AT = new Date().toISOString();

/** Two shareable photographs from this week and a prepared edition for whoever is a recipient. */
export async function preparedWeek(t: T, hh: string): Promise<Edition> {
  await addPhoto(t, hh, { seed: 1, at: hoursAgo(30), width: 800, height: 600 });
  await addPhoto(t, hh, { seed: 2, at: hoursAgo(52), width: 600, height: 800 });
  const edition = await runWeekly(t.ctx, hh, { at: WEEK_AT });
  if (edition.status !== "ready") throw new Error(`expected a prepared week, got "${edition.status}"`);
  return edition;
}

export const orderRows = (t: T) => t.ctx.db.prepare("SELECT * FROM orders ORDER BY created_at, id").all() as Record<string, any>[];

export function mediaRow(t: T, id: string): Record<string, unknown> {
  return t.ctx.db.prepare("SELECT * FROM media WHERE id = ?").get(id) as Record<string, unknown>;
}

// ───────────────────────────── fake AI ─────────────────────────────

export function analysis(overrides: Partial<MediaAnalysis> = {}): MediaAnalysis {
  return {
    provider: "fake",
    model: "fake-vision-1",
    description: "A baby sits on a striped blanket.",
    tags: ["baby", "blanket"],
    setting: "indoor",
    people: 1,
    expression: "calm",
    scores: { emotion: 5, story: 5, quality: 6, interaction: 5 },
    possibleMilestone: null,
    sensitive: [],
    focus: { x: 0.5, y: 0.4 },
    ...overrides,
  };
}

/** An "external" vision provider that records exactly what it was sent. */
export class FakeVision implements VisionProvider {
  id = "fake";
  model = "fake-vision-1";
  external = true;
  cacheKey = "fake:v1";
  batches: VisionInput[][] = [];
  script = new Map<string, Partial<MediaAnalysis>>();
  decline = new Set<string>();

  get seen(): VisionInput[] {
    return this.batches.flat();
  }

  async analyze(photos: VisionInput[]): Promise<VisionResult> {
    this.batches.push(photos);
    const analyses = new Map<string, MediaAnalysis>();
    const declined: string[] = [];
    for (const p of photos) {
      if (this.decline.has(p.id)) declined.push(p.id);
      else analyses.set(p.id, analysis(this.script.get(p.id)));
    }
    const usage: Usage = { inputTokens: 300 * photos.length, outputTokens: 120 * photos.length, costMicros: 2000 * photos.length };
    return { analyses, declined, usage };
  }
}

export class FakeStory implements StoryProvider {
  id = "fake";
  model = "fake-writer-1";
  calls: StoryInput[] = [];
  fail = false;

  async write(input: StoryInput): Promise<{ story: Story; usage: Usage }> {
    this.calls.push(input);
    if (this.fail) throw new Error("the writer is unavailable");
    const messages: Record<string, string> = {};
    for (const r of input.recipients) messages[r.id] = `WRITTEN for ${r.name} in ${r.language} about ${input.photos.length} photograph(s).`;
    return { story: { caption: { en: "A good week", da: "En god uge", pt: "Uma boa semana" }, messages }, usage: { inputTokens: 500, outputTokens: 200, costMicros: 6000 } };
  }
}

export function useFakeVision(): FakeVision {
  const v = new FakeVision();
  providerOverrides.vision = v;
  return v;
}

export function useFakeStory(): FakeStory {
  const s = new FakeStory();
  providerOverrides.story = s;
  return s;
}

// ───────────────────────────── a fake printer ─────────────────────────────

/**
 * A stand-in for a real print provider, so "live" and "test" order rules can be
 * exercised without a key or a network. It records every submission it receives.
 */
export class FakePrinter implements FulfillmentAdapter {
  id = "fakeprint";
  label = "Fake Printer";
  idempotent = true;
  currentMode: OrderMode = "test";
  submissions: SubmitRequest[] = [];
  /** Errors to throw on the next submissions, in order. */
  failures: Error[] = [];
  cancelled: string[] = [];
  cents = 200;

  mode() {
    return this.currentMode;
  }
  available() {
    return { ok: true, reason: null };
  }
  supports() {
    return { ok: true, reason: null };
  }
  specFor() {
    return getSpec("lob-4x6");
  }
  quote(): CostEstimate {
    return { provider: this.id, mode: this.currentMode, currency: "USD", printCents: this.cents, postageCents: 0, totalCents: this.cents, basis: "price-list", note: null, deliveryDays: [5, 9], printedIn: "Testland" };
  }
  async submit(req: SubmitRequest): Promise<SubmitResult> {
    this.submissions.push(req);
    const failure = this.failures.shift();
    if (failure) throw failure;
    return { providerOrderId: `fp_${this.submissions.length}`, status: "submitted", expectedDelivery: "2026-12-24" };
  }
  async status(): Promise<StatusResult> {
    return { status: "in_transit" };
  }
  async cancel(id: string): Promise<void> {
    this.cancelled.push(id);
  }
}

/** Install a fake printer on this instance and route the given countries to it. */
export function useFakePrinter(t: T, hh: string, countries: string[] = ["US"]): FakePrinter {
  const printer = new FakePrinter();
  adapters(t.ctx).push(printer);
  updateSettings(t.ctx, hh, { fulfillment: { routing: Object.fromEntries(countries.map((c) => [c, printer.id])) } });
  return printer;
}

export const retryable = (message = "the printer is briefly unavailable") => new ProviderError(message, true);
export const permanent = (message = "the artwork was rejected") => new ProviderError(message, false);

// ───────────────────────────── HTTP ─────────────────────────────

export interface HttpResult {
  status: number;
  json: any;
  headers: Record<string, string | string[] | number | undefined>;
  raw: Buffer;
}

export interface Client {
  app: FastifyInstance;
  /** A client with its own cookie jar, optionally already signed in to a household. */
  as(cookie?: string): Requester;
}

export interface Requester {
  cookie: string | null;
  get(url: string, headers?: Record<string, string>): Promise<HttpResult>;
  post(url: string, json?: unknown, headers?: Record<string, string>): Promise<HttpResult>;
  put(url: string, json?: unknown, headers?: Record<string, string>): Promise<HttpResult>;
  patch(url: string, json?: unknown, headers?: Record<string, string>): Promise<HttpResult>;
  del(url: string, json?: unknown, headers?: Record<string, string>): Promise<HttpResult>;
  upload(url: string, files: { filename: string; contentType: string; data: Buffer }[], fields?: Record<string, string>, headers?: Record<string, string>): Promise<HttpResult>;
}

export async function http(t: T): Promise<Client> {
  const app = await buildApp(t.ctx);
  await app.ready();
  apps.push(app);
  const as = (initial?: string): Requester => {
    const state = { cookie: initial ?? null } as { cookie: string | null };
    const send = async (method: string, url: string, payload?: Buffer | string, headers: Record<string, string> = {}): Promise<HttpResult> => {
      const res = await app.inject({ method: method as "GET", url, payload, headers: { host: "localhost:8787", ...(state.cookie ? { cookie: state.cookie } : {}), ...headers } });
      for (const c of res.cookies) {
        if (c.name === SESSION_COOKIE) state.cookie = c.value ? `${c.name}=${c.value}` : null;
      }
      let json: unknown = null;
      try {
        json = JSON.parse(res.payload);
      } catch {
        /* not JSON (a file, a zip) */
      }
      return { status: res.statusCode, json, headers: res.headers, raw: res.rawPayload };
    };
    const body = (method: string) => (url: string, json?: unknown, headers: Record<string, string> = {}) =>
      send(method, url, json === undefined ? undefined : JSON.stringify(json), json === undefined ? headers : { "content-type": "application/json", ...headers });
    return {
      get cookie() {
        return state.cookie;
      },
      get: (url, headers) => send("GET", url, undefined, headers),
      post: body("POST"),
      put: body("PUT"),
      patch: body("PATCH"),
      del: body("DELETE"),
      upload: (url, files, fields = {}, headers = {}) => {
        const boundary = `----afterglowtest${Math.random().toString(16).slice(2)}`;
        const parts: Buffer[] = [];
        for (const [k, v] of Object.entries(fields)) parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
        for (const f of files) {
          parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${f.filename}"\r\nContent-Type: ${f.contentType}\r\n\r\n`));
          parts.push(f.data, Buffer.from("\r\n"));
        }
        parts.push(Buffer.from(`--${boundary}--\r\n`));
        return send("POST", url, Buffer.concat(parts), { "content-type": `multipart/form-data; boundary=${boundary}`, ...headers });
      },
    };
  };
  return { app, as };
}

/** A signed-in browser session for a household (no password involved). */
export function sessionCookie(t: T, hh: string): string {
  return `${SESSION_COOKIE}=${createSession(t.ctx, { userId: null, householdId: hh })}`;
}
