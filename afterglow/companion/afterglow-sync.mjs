#!/usr/bin/env node
/**
 * afterglow-sync — send the photographs in a folder to your Afterglow.
 *
 * Zero dependencies; needs Node 20 or newer. Works on macOS and Linux.
 *
 *   node afterglow-sync.mjs --dir "~/Pictures/Afterglow Export" --url https://afterglow.example --token agl_ingest_…
 *
 * What it does, every run:
 *   1. walks the folder and finds photographs and videos (anything else is ignored);
 *   2. fingerprints new or changed files (SHA-256) — unchanged files are remembered and skipped;
 *   3. asks the server which fingerprints it already has, and uploads only the rest,
 *      one file per request, a Live Photo's still before its video;
 *   4. remembers what happened, so the next run is quick.
 *
 * What it never does: delete, move or change a file. It only reads the folder.
 * If the server cannot be reached nothing is lost — the next run catches up.
 *
 * Settings come from flags, then environment variables, then ~/.config/afterglow/config.json:
 *   --dir <folder>        AFTERGLOW_DIR       folder to sync (searched recursively)
 *   --url <https://…>     AFTERGLOW_URL       where your Afterglow lives
 *   --token <agl_…>       AFTERGLOW_TOKEN     an ingest token from Settings → Connect your photographs
 *   --contributor <name>  AFTERGLOW_CONTRIBUTOR  who these come from (shown in the inbox)
 *   --watch               keep running: sync when the folder changes, and every --interval minutes
 *   --interval <minutes>  with --watch; default 15
 *   --dry-run             show what would be uploaded; upload nothing, remember nothing
 *   --rescan              forget what this computer remembers and check every file with the server again
 *   --no-check            skip the "what do you already have?" question and let the server sort out duplicates
 *   --concurrency <n>     uploads at once; default 3
 *   --state <file>        where to remember what was sent (default: next to the config file)
 *   --config <file>       a different config file
 *   --save-config         write --url/--token/--dir/--contributor to the config file (private to you) and exit
 *   --allow-insecure      permit plain http:// to a host that is not this computer
 *   --quiet               only speak when something was uploaded or went wrong
 *   --help
 *
 * Exit codes: 0 fine · 1 some files could not be uploaded · 2 server unreachable ·
 *             3 token refused · 64 bad usage.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";

const VERSION = "1.0.0";
const PHOTO = new Set(["jpg", "jpeg", "png", "webp", "heic", "heif", "tif", "tiff", "avif", "gif"]);
const VIDEO = new Set(["mov", "mp4", "m4v", "avi", "3gp"]);
const MIME = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic", heif: "image/heif",
  tif: "image/tiff", tiff: "image/tiff", avif: "image/avif", gif: "image/gif",
  mov: "video/quicktime", mp4: "video/mp4", m4v: "video/x-m4v", avi: "video/x-msvideo", "3gp": "video/3gpp",
};
const EXIT = { ok: 0, failed: 1, unreachable: 2, auth: 3, usage: 64 };

class Fatal extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

// ───────────────────────────── settings ─────────────────────────────

function parseArgs(argv) {
  const flags = {};
  const takesValue = new Set(["dir", "url", "token", "contributor", "interval", "concurrency", "state", "config"]);
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("--")) throw new Fatal(`Unexpected argument: ${arg} (try --help)`, EXIT.usage);
    const [name, inline] = arg.slice(2).split(/=(.*)/s);
    const key = name.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    if (takesValue.has(name)) {
      const value = inline ?? argv[++i];
      if (value === undefined || value.startsWith("--")) throw new Fatal(`--${name} needs a value`, EXIT.usage);
      flags[key] = value;
    } else if (["watch", "dry-run", "rescan", "no-check", "save-config", "allow-insecure", "quiet", "help", "version"].includes(name)) {
      flags[key] = true;
    } else {
      throw new Fatal(`Unknown option --${name} (try --help)`, EXIT.usage);
    }
  }
  return flags;
}

const expandHome = (p) => (p && (p === "~" || p.startsWith("~/")) ? path.join(os.homedir(), p.slice(1)) : p);

function configDir() {
  return process.env.XDG_CONFIG_HOME ? path.join(process.env.XDG_CONFIG_HOME, "afterglow") : path.join(os.homedir(), ".config", "afterglow");
}

async function readConfigFile(file) {
  let text;
  try {
    text = await fsp.readFile(file, "utf8");
  } catch (err) {
    if (err.code === "ENOENT") return {};
    throw new Fatal(`Could not read ${file}: ${err.message}`, EXIT.usage);
  }
  if (process.platform !== "win32") {
    const mode = (await fsp.stat(file)).mode & 0o777;
    if (mode & 0o077) warn(`${file} can be read by other users of this computer (mode ${mode.toString(8)}). It holds your token — run: chmod 600 "${file}"`);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Fatal(`${file} is not valid JSON.`, EXIT.usage);
  }
}

async function loadSettings(flags) {
  const configFile = path.resolve(expandHome(flags.config ?? path.join(configDir(), "config.json")));
  const file = await readConfigFile(configFile);
  const pick = (flag, env, key) => flags[flag] ?? process.env[env] ?? file[key];
  const url = String(pick("url", "AFTERGLOW_URL", "url") ?? "").trim().replace(/\/+$/, "");
  const token = String(pick("token", "AFTERGLOW_TOKEN", "token") ?? "").trim();
  const dirRaw = pick("dir", "AFTERGLOW_DIR", "dir");
  const contributor = pick("contributor", "AFTERGLOW_CONTRIBUTOR", "contributor") ?? null;
  const settings = {
    configFile,
    url,
    token,
    dir: dirRaw ? path.resolve(expandHome(String(dirRaw))) : "",
    contributor: contributor ? String(contributor).slice(0, 40) : null,
    watch: !!flags.watch,
    dryRun: !!flags.dryRun,
    rescan: !!flags.rescan,
    check: !flags.noCheck,
    quiet: !!flags.quiet,
    allowInsecure: !!flags.allowInsecure,
    intervalMin: Math.max(1, Number(flags.interval ?? 15) || 15),
    concurrency: Math.min(8, Math.max(1, Number(flags.concurrency ?? 3) || 3)),
    statePath: flags.state ? path.resolve(expandHome(flags.state)) : null,
  };
  return settings;
}

function validate(settings) {
  if (!settings.url) throw new Fatal("Where is your Afterglow? Pass --url https://… (or set AFTERGLOW_URL).", EXIT.usage);
  let parsed;
  try {
    parsed = new URL(settings.url);
  } catch {
    throw new Fatal(`${settings.url} is not a web address.`, EXIT.usage);
  }
  if (!/^https?:$/.test(parsed.protocol)) throw new Fatal("The address must start with https://", EXIT.usage);
  const local = ["localhost", "127.0.0.1", "[::1]", "::1"].includes(parsed.hostname);
  if (parsed.protocol === "http:" && !local && !settings.allowInsecure) {
    throw new Fatal(`${settings.url} is not encrypted: your token and photographs would travel in the clear. Use https://, or pass --allow-insecure if this is a private network you trust.`, EXIT.usage);
  }
  if (!settings.token) throw new Fatal("An ingest token is needed. Create one in Afterglow → Settings → Connect your photographs, then pass --token (or set AFTERGLOW_TOKEN).", EXIT.usage);
  if (!settings.token.startsWith("agl_")) throw new Fatal("That does not look like an Afterglow token (they start with agl_).", EXIT.usage);
  if (!settings.dir) throw new Fatal("Which folder? Pass --dir <folder> (or set AFTERGLOW_DIR).", EXIT.usage);
  if (!settings.statePath) {
    const id = crypto.createHash("sha256").update(`${settings.url}\n${settings.dir}`).digest("hex").slice(0, 12);
    settings.statePath = path.join(path.dirname(settings.configFile), `sync-state-${id}.json`);
  }
}

async function saveConfig(settings) {
  const body = { url: settings.url, token: settings.token, ...(settings.dir ? { dir: settings.dir } : {}), ...(settings.contributor ? { contributor: settings.contributor } : {}) };
  await fsp.mkdir(path.dirname(settings.configFile), { recursive: true, mode: 0o700 });
  await fsp.writeFile(settings.configFile, `${JSON.stringify(body, null, 2)}\n`, { mode: 0o600 });
  await fsp.chmod(settings.configFile, 0o600);
  console.log(`Saved to ${settings.configFile} (readable only by you).`);
}

// ───────────────────────────── talking ─────────────────────────────

let QUIET = false;
const stamp = () => new Date().toISOString().replace("T", " ").slice(0, 19);
const say = (line) => {
  if (!QUIET) console.log(`${stamp()}  ${line}`);
};
const warn = (line) => console.error(`${stamp()}  ${line}`);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const mb = (bytes) => (bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ───────────────────────────── the server ─────────────────────────────

class Server {
  constructor(settings) {
    this.base = `${settings.url}/api`;
    this.headers = { authorization: `Bearer ${settings.token}`, "x-afterglow-source": "companion", "user-agent": `afterglow-sync/${VERSION}` };
  }

  /** One request, retried with backoff when the trouble is likely to pass. */
  async request(pathname, { method = "GET", body, json, timeoutMs = 30_000, attempts = 5 } = {}) {
    let lastError;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      let res;
      try {
        // A streamed body can only be sent once, so it is rebuilt for every attempt.
        const prepared = typeof body === "function" ? await body() : null;
        res = await fetch(`${this.base}${pathname}`, {
          method,
          headers: json !== undefined ? { ...this.headers, "content-type": "application/json" } : { ...this.headers, ...(prepared?.headers ?? {}) },
          body: json !== undefined ? JSON.stringify(json) : prepared?.body,
          // "error" matters for uploads: when redirects may be followed, fetch keeps a second copy
          // of a streamed body in memory in case it has to send it again — the whole video.
          ...(prepared ? { duplex: "half", redirect: "error" } : { redirect: "manual" }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (err) {
        lastError = new Fatal(`Afterglow could not be reached (${describe(err)}).`, EXIT.unreachable);
        if (attempt < attempts) await sleep(backoff(attempt));
        continue;
      }
      if (res.status >= 300 && res.status < 400) {
        const to = res.headers.get("location");
        throw new Fatal(`Afterglow is not at this address any more${to ? ` — it points to ${new URL(to, this.base).origin}` : ""}. Set --url to the address you open in the browser (the token is never sent along a redirect).`, EXIT.usage);
      }
      if (res.status === 401) {
        await res.arrayBuffer().catch(() => {});
        throw new Fatal("Afterglow did not accept this token. It may have been revoked, or copied incompletely. Create a new one in Settings → Connect your photographs and update your configuration.", EXIT.auth);
      }
      if (res.status === 429 || res.status >= 500) {
        const text = await res.text().catch(() => "");
        lastError = new Fatal(`Afterglow answered ${res.status}${message(text) ? `: ${message(text)}` : ""}.`, EXIT.unreachable);
        if (attempt < attempts) await sleep(Math.max(backoff(attempt), retryAfter(res)));
        continue;
      }
      const text = await res.text();
      let data = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        /* not JSON */
      }
      return { status: res.status, ok: res.ok, data, text };
    }
    throw lastError;
  }

  async ping() {
    const res = await this.request("/ingest/ping", { attempts: 3 });
    if (res.status === 404) throw new Fatal(`${this.base} does not look like an Afterglow server (no ingest endpoint).`, EXIT.unreachable);
    if (!res.ok) throw new Fatal(`Afterglow answered ${res.status}: ${message(res.text) || "unexpected response"}.`, EXIT.unreachable);
    return res.data;
  }

  /** Which of these fingerprints does the server already hold (including ones the parent deleted)? */
  async known(hashes) {
    const out = new Set();
    for (let i = 0; i < hashes.length; i += 500) {
      const res = await this.request("/ingest/check", { method: "POST", json: { sha256: hashes.slice(i, i + 500) } });
      if (res.status === 404) return null; // an older server: let it de-duplicate on upload instead
      if (!res.ok) throw new Fatal(`Afterglow answered ${res.status} to the duplicate check: ${message(res.text)}.`, EXIT.unreachable);
      for (const h of res.data?.known ?? []) out.add(h);
    }
    return out;
  }

  async upload(file, fields) {
    // The multipart body is written by hand and streamed straight from disk, so a long video
    // never has to fit in memory. (FormData + Blob buffers the whole file — measured.)
    const body = async () => {
      const boundary = `----afterglow-${crypto.randomBytes(16).toString("hex")}`;
      const clean = (s) => String(s).replace(/[\r\n]+/g, " ").replace(/"/g, "%22");
      let head = "";
      for (const [k, v] of Object.entries(fields)) {
        if (v != null && v !== "") head += `--${boundary}\r\nContent-Disposition: form-data; name="${clean(k)}"\r\n\r\n${String(v).replace(/[\r\n]+/g, " ")}\r\n`;
      }
      head += `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${clean(path.basename(file.abs))}"\r\nContent-Type: ${MIME[file.ext] ?? "application/octet-stream"}\r\n\r\n`;
      const tail = `\r\n--${boundary}--\r\n`;
      const size = (await fsp.stat(file.abs)).size;
      async function* parts() {
        yield Buffer.from(head);
        yield* fs.createReadStream(file.abs, { highWaterMark: 1 << 20 });
        yield Buffer.from(tail);
      }
      return {
        body: Readable.toWeb(Readable.from(parts(), { objectMode: false })),
        headers: { "content-type": `multipart/form-data; boundary=${boundary}`, "content-length": String(Buffer.byteLength(head) + size + Buffer.byteLength(tail)) },
      };
    };
    // Allow slow home uplinks: two minutes plus a second per 50 KB.
    const timeoutMs = Math.min(3 * 3600_000, 120_000 + Math.ceil(file.size / 50_000) * 1000);
    return this.request("/ingest", { method: "POST", body, timeoutMs, attempts: 4 });
  }
}

const backoff = (attempt) => Math.min(60_000, 1000 * 3 ** (attempt - 1)) * (0.75 + Math.random() * 0.5) * (process.env.AFTERGLOW_SYNC_FAST_RETRY ? 0.02 : 1);
const retryAfter = (res) => {
  const s = Number(res.headers.get("retry-after"));
  return Number.isFinite(s) && s > 0 ? Math.min(120_000, s * 1000) : 0;
};
function message(text) {
  try {
    return JSON.parse(text)?.error?.message ?? "";
  } catch {
    return String(text ?? "").slice(0, 160);
  }
}
function describe(err) {
  const cause = err?.cause;
  if (err?.name === "TimeoutError" || err?.name === "AbortError") return "it did not answer in time";
  if (/redirect/i.test(`${cause?.message ?? ""} ${err?.message ?? ""}`)) return "it redirected the upload — set --url to the final https:// address";
  if (cause?.code === "ECONNREFUSED") return "connection refused — is it running?";
  if (cause?.code === "ENOTFOUND" || cause?.code === "EAI_AGAIN") return "that address could not be found — are you online?";
  if (cause?.code) return cause.code;
  return err?.message ?? "network error";
}

// ───────────────────────────── the folder ─────────────────────────────

async function walk(root) {
  const found = [];
  const skipped = { other: 0, empty: 0, hidden: 0 };
  const visit = async (dir) => {
    let entries;
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch (err) {
      if (dir === root) throw new Fatal(`The folder ${root} cannot be read (${err.code ?? err.message}).`, EXIT.usage);
      warn(`Skipping ${dir}: ${err.code ?? err.message}`);
      return;
    }
    for (const entry of entries) {
      // Dot-files include our own partial downloads and macOS's .DS_Store.
      if (entry.name.startsWith(".")) {
        skipped.hidden++;
        continue;
      }
      const abs = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        await visit(abs);
        continue;
      }
      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).slice(1).toLowerCase();
      if (!PHOTO.has(ext) && !VIDEO.has(ext)) {
        skipped.other++;
        continue;
      }
      let stat;
      try {
        stat = await fsp.stat(abs);
      } catch {
        continue; // vanished between listing and looking
      }
      if (stat.size === 0) {
        skipped.empty++;
        continue;
      }
      found.push({ abs, rel: path.relative(root, abs).split(path.sep).join("/"), ext, kind: VIDEO.has(ext) ? "video" : "photo", size: stat.size, mtimeMs: Math.round(stat.mtimeMs) });
    }
  };
  await visit(root);
  found.sort((a, b) => a.mtimeMs - b.mtimeMs || a.rel.localeCompare(b.rel));
  return { found, skipped };
}

/** A file modified a moment ago may still be arriving. Give it a second and see whether it holds still. */
async function settled(files) {
  const fresh = files.filter((f) => Date.now() - f.mtimeMs < 2500);
  if (fresh.length === 0) return { ready: files, moving: [] };
  await sleep(1200);
  const moving = new Set();
  for (const f of fresh) {
    try {
      const s = await fsp.stat(f.abs);
      if (s.size !== f.size || Math.round(s.mtimeMs) !== f.mtimeMs) moving.add(f);
    } catch {
      moving.add(f);
    }
  }
  return { ready: files.filter((f) => !moving.has(f)), moving: [...moving] };
}

function hashFile(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha256");
    fs.createReadStream(file)
      .on("data", (chunk) => hash.update(chunk))
      .on("error", reject)
      .on("end", () => resolve(hash.digest("hex")));
  });
}

// ───────────────────────────── memory ─────────────────────────────

async function loadState(settings) {
  const empty = { version: 1, url: settings.url, files: {}, live: {} };
  try {
    const state = JSON.parse(await fsp.readFile(settings.statePath, "utf8"));
    if (state?.version !== 1 || state.url !== settings.url || !state.files) return empty;
    state.live ??= {};
    // The server files a Live Photo's video inside its still, so it cannot tell us later that it
    // already has that clip. We keep those fingerprints even across --rescan, or the clip would
    // come back as a stray video.
    return settings.rescan ? { ...empty, live: state.live } : state;
  } catch {
    return empty;
  }
}

async function saveState(settings, state) {
  if (settings.dryRun) return;
  await fsp.mkdir(path.dirname(settings.statePath), { recursive: true, mode: 0o700 });
  const tmp = `${settings.statePath}.${process.pid}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify(state), { mode: 0o600 });
  await fsp.rename(tmp, settings.statePath);
}

/** Only one sync per folder at a time (a scheduled run can overlap a --watch). */
async function lock(settings) {
  if (settings.dryRun) return () => {};
  const file = `${settings.statePath}.lock`;
  await fsp.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  for (let i = 0; i < 2; i++) {
    try {
      const handle = await fsp.open(file, "wx", 0o600);
      await handle.writeFile(String(process.pid));
      await handle.close();
      return () => {
        try {
          fs.rmSync(file, { force: true });
        } catch {
          /* nothing to clean */
        }
      };
    } catch (err) {
      if (err.code !== "EEXIST") throw err;
      const pid = Number(await fsp.readFile(file, "utf8").catch(() => "0"));
      let alive = false;
      try {
        alive = pid > 0 && (process.kill(pid, 0), true);
      } catch (e) {
        alive = e.code === "EPERM";
      }
      if (alive) return null;
      await fsp.rm(file, { force: true }); // left behind by a run that was interrupted
    }
  }
  return null;
}

// ───────────────────────────── one sync ─────────────────────────────

const DONE = new Set(["uploaded", "known", "deleted_on_server", "rejected"]);
const stemOf = (rel) => rel.slice(0, rel.length - path.extname(rel).length).toLowerCase();

async function syncOnce(settings, server) {
  const started = Date.now();
  const summary = { found: 0, already: 0, uploaded: 0, failed: 0, ignored: 0, deletedOnServer: 0, waiting: 0, wouldUpload: 0 };
  const { found, skipped } = await walk(settings.dir);
  summary.found = found.length;
  summary.ignored = skipped.other + skipped.empty;
  if (skipped.empty) say(`${plural(skipped.empty, "empty file")} ignored.`);
  if (skipped.other) say(`${plural(skipped.other, "file")} ignored (not a photograph or video).`);

  const { ready, moving } = await settled(found);
  summary.waiting = moving.length;
  for (const f of moving) say(`${f.rel} is still being written — next time.`);

  const state = await loadState(settings);
  const present = new Set(found.map((f) => f.rel));
  for (const rel of Object.keys(state.files)) if (!present.has(rel)) delete state.files[rel]; // forget files that left the folder

  // 1. What is new or changed since last time?
  const pending = [];
  for (const f of ready) {
    const seen = state.files[f.rel];
    if (seen && seen.size === f.size && seen.mtimeMs === f.mtimeMs && DONE.has(seen.status)) {
      if (seen.status === "rejected") summary.ignored++;
      else summary.already++;
      continue;
    }
    pending.push(f);
  }
  if (pending.length === 0) return finish(settings, state, summary, started);

  // 2. Fingerprint them.
  for (const f of pending) {
    const seen = state.files[f.rel];
    f.sha256 = seen && seen.size === f.size && seen.mtimeMs === f.mtimeMs && seen.sha256 ? seen.sha256 : await hashFile(f.abs);
    state.files[f.rel] = { size: f.size, mtimeMs: f.mtimeMs, sha256: f.sha256, status: "pending" };
  }

  // 3. Ask the server what it already holds. Identical bytes under two names are sent once.
  const mark = (f, status, extra = {}) => (state.files[f.rel] = { size: f.size, mtimeMs: f.mtimeMs, sha256: f.sha256, status, at: new Date().toISOString(), ...extra });
  let toSend = pending.filter((f) => {
    if (!state.live[f.sha256]) return true;
    mark(f, "uploaded", { live: true });
    summary.already++;
    return false;
  });
  if (settings.check && toSend.length) {
    const asked = toSend;
    const known = await server.known([...new Set(asked.map((f) => f.sha256))]);
    if (known) {
      toSend = [];
      for (const f of asked) {
        if (known.has(f.sha256)) {
          mark(f, "known");
          summary.already++;
        } else toSend.push(f);
      }
    }
  }
  const firstByHash = new Map();
  const twins = [];
  toSend = toSend.filter((f) => {
    const first = firstByHash.get(f.sha256);
    if (first) {
      say(`${f.rel} is the same picture as ${first.rel}; it is sent once.`);
      twins.push(f);
      return false;
    }
    firstByHash.set(f.sha256, f);
    return true;
  });

  if (settings.dryRun) {
    for (const f of toSend) say(`would upload ${f.rel} (${mb(f.size)})`);
    summary.wouldUpload = toSend.length;
    summary.already += twins.length;
    return finish(settings, state, summary, started);
  }

  // 4. Upload. A Live Photo is a still and a short video with the same name: the still goes first
  //    so the server can attach the video to it instead of filing a separate clip.
  const groups = new Map();
  for (const f of toSend) {
    const key = stemOf(f.rel);
    groups.set(key, [...(groups.get(key) ?? []), f]);
  }
  const units = [...groups.values()].map((g) => g.sort((a, b) => (a.kind === b.kind ? a.rel.localeCompare(b.rel) : a.kind === "photo" ? -1 : 1)));
  let fatal = null;
  let unsaved = 0;

  const sendOne = async (f) => {
    const res = await server.upload(f, { captured_at: new Date(f.mtimeMs).toISOString(), source_ref: f.rel, contributor: settings.contributor });
    const result = res.data?.results?.[0];
    if (res.ok && result) {
      switch (result.outcome) {
        case "stored":
          mark(f, "uploaded", { id: result.id });
          summary.uploaded++;
          say(`uploaded ${f.rel} (${mb(f.size)})`);
          break;
        case "attached_live":
          mark(f, "uploaded", { id: result.id, live: true });
          state.live[f.sha256] = new Date().toISOString();
          summary.uploaded++;
          say(`uploaded ${f.rel} — kept as the moving half of a Live Photo`);
          break;
        case "duplicate":
          mark(f, "known", { id: result.id });
          summary.already++;
          break;
        case "previously_deleted":
          mark(f, "deleted_on_server", { id: result.id });
          summary.deletedOnServer++;
          say(`${f.rel}: you deleted this one in Afterglow before, so it was left out.`);
          break;
        default:
          mark(f, "rejected", { reason: result.message });
          summary.failed++;
          warn(`${f.rel}: ${result.message}`);
      }
      return;
    }
    // 4xx: the server will say the same thing next time, so remember it until the file changes.
    const why = message(res.text) || `the server answered ${res.status}`;
    if (res.status === 413 || res.status === 400 || res.status === 403) mark(f, "rejected", { reason: why });
    summary.failed++;
    warn(`${f.rel}: not uploaded — ${why}`);
  };

  let next = 0;
  const worker = async () => {
    while (!fatal && next < units.length) {
      const unit = units[next++];
      for (const f of unit) {
        if (fatal) return;
        try {
          await sendOne(f);
        } catch (err) {
          if (err instanceof Fatal && (err.code === EXIT.auth || err.code === EXIT.unreachable)) {
            fatal = err; // no point trying the rest; they stay pending for the next run
            return;
          }
          summary.failed++;
          warn(`${f.rel}: not uploaded — ${describe(err)}`);
        }
        if (++unsaved >= 20) {
          unsaved = 0;
          await saveState(settings, state); // a long first sync survives being interrupted
        }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(settings.concurrency, units.length) }, worker));

  // Same bytes under another name: whatever happened to the first copy applies to its twins.
  for (const t of twins) {
    const first = state.files[firstByHash.get(t.sha256).rel];
    if (first && DONE.has(first.status)) {
      mark(t, first.status === "uploaded" ? "known" : first.status, first.id ? { id: first.id } : {});
      if (first.status !== "rejected") summary.already++;
    }
  }

  await saveState(settings, state);
  if (fatal) {
    report(settings, summary, started);
    throw fatal;
  }
  return finish(settings, state, summary, started);
}

async function finish(settings, state, summary, started) {
  await saveState(settings, state);
  report(settings, summary, started);
  return summary;
}

function report(settings, s, started) {
  const parts = [`${s.found} found`, `${s.already} already there`, settings.dryRun ? `${s.wouldUpload} would be uploaded` : `${s.uploaded} uploaded`, `${s.failed} failed`];
  if (s.deletedOnServer) parts.push(`${s.deletedOnServer} deleted in Afterglow`);
  if (s.waiting) parts.push(`${s.waiting} still arriving`);
  if (s.ignored) parts.push(`${s.ignored} ignored`);
  const line = `Afterglow sync: ${parts.join(" · ")} (${((Date.now() - started) / 1000).toFixed(1)} s)`;
  if (s.failed) warn(line);
  else if (!QUIET || s.uploaded || s.deletedOnServer) console.log(`${stamp()}  ${line}`);
}

// ───────────────────────────── running ─────────────────────────────

async function watch(settings, server) {
  let running = false;
  let again = false;
  let timer = null;
  const run = async (why) => {
    if (running) return void (again = true);
    running = true;
    try {
      do {
        again = false;
        say(`Checking the folder (${why}).`);
        await syncOnce(settings, server);
      } while (again);
    } catch (err) {
      if (err instanceof Fatal && err.code === EXIT.auth) throw err; // nothing will work until the token is replaced
      warn(`${err.message} Will try again.`);
    } finally {
      running = false;
    }
  };
  const stop = new Promise((resolve) => {
    for (const sig of ["SIGINT", "SIGTERM"]) process.once(sig, resolve);
  });
  let watcher = null;
  try {
    watcher = fs.watch(settings.dir, { recursive: true }, (_event, name) => {
      if (name && path.basename(String(name)).startsWith(".")) return;
      clearTimeout(timer);
      timer = setTimeout(() => run("something changed").catch(fail), 3000);
    });
    watcher.on("error", (err) => warn(`Folder watching stopped (${err.message}); relying on the ${settings.intervalMin}-minute check.`));
  } catch (err) {
    warn(`This system cannot watch the folder for changes (${err.message}); checking every ${plural(settings.intervalMin, "minute")} instead.`);
  }
  const fail = (err) => {
    console.error(`${stamp()}  ${err.message}`);
    process.exit(err.code ?? EXIT.failed);
  };
  const every = setInterval(() => run("regular check").catch(fail), settings.intervalMin * 60_000);
  await run("starting");
  say(`Watching ${settings.dir}. Press Ctrl-C to stop.`);
  await stop;
  clearInterval(every);
  clearTimeout(timer);
  watcher?.close();
  say("Stopped.");
}

async function main() {
  const flags = parseArgs(process.argv.slice(2));
  if (flags.version) return void console.log(VERSION);
  if (flags.help) {
    const source = await fsp.readFile(new URL(import.meta.url), "utf8");
    return void console.log(source.slice(source.indexOf("/**") + 3, source.indexOf("*/")).replace(/^ \* ?/gm, "").trim());
  }
  if (Number(process.versions.node.split(".")[0]) < 20) throw new Fatal(`Node 20 or newer is needed (this is ${process.versions.node}).`, EXIT.usage);

  const settings = await loadSettings(flags);
  QUIET = settings.quiet;
  if (flags.saveConfig) {
    if (!settings.url || !settings.token) throw new Fatal("--save-config needs --url and --token.", EXIT.usage);
    validate({ ...settings, dir: settings.dir || "." });
    return saveConfig(settings);
  }
  validate(settings);
  const stat = await fsp.stat(settings.dir).catch(() => null);
  if (!stat?.isDirectory()) throw new Fatal(`${settings.dir} is not a folder.`, EXIT.usage);

  const unlock = await lock(settings);
  if (!unlock) return void say("Another sync of this folder is already running; leaving it to finish.");
  process.on("exit", unlock);
  for (const sig of ["SIGINT", "SIGTERM"]) if (!settings.watch) process.once(sig, () => process.exit(130));

  const server = new Server(settings);
  const hello = await server.ping();
  say(`Connected to ${hello?.household ? `“${hello.household}”` : "Afterglow"} at ${settings.url}${settings.dryRun ? " (dry run: nothing will be uploaded)" : ""}.`);

  if (settings.watch) return watch(settings, server);
  const summary = await syncOnce(settings, server);
  if (summary.failed) process.exitCode = EXIT.failed;
}

main().catch((err) => {
  if (err instanceof Fatal) {
    console.error(`${stamp()}  ${err.message}${err.code === EXIT.unreachable ? " Nothing is lost: whatever was not sent stays in the folder and the next run will catch up." : ""}`);
    process.exit(err.code);
  }
  console.error(err);
  process.exit(EXIT.failed);
});
