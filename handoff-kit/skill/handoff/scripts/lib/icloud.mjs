// iCloud Drive delivery: one privacy-gated ZIP per finished handoff in
// iCloud Drive/AI Handoffs/<Project>/, so it is on the iPhone. The package itself stays in
// the project. Runs on a Mac with iCloud Drive; everywhere else it reports "skipped".
// No third-party dependencies: a small ZIP writer/reader on node:zlib.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  HOME, exists, expandHome, globalConfig, isMac, loadConfig, outputRoot, projectIdentity, readJSON, writeJSON,
} from './core.mjs';
import { scrub } from './finalize.mjs';

const DEFAULTS = { folder: 'AI Handoffs', maxFileMB: 20, maxTotalMB: 100, maxEntries: 400, waitSec: 20 };
const MB = 1024 * 1024;

// ---------- where ----------
export function icloudSettings(cfg = {}) {
  const g = globalConfig().icloud;
  const p = cfg.icloud;
  if (g === false || p === false) return null;
  return { ...DEFAULTS, ...(typeof g === 'object' ? g : {}), ...(typeof p === 'object' ? p : {}) };
}
// The user's iCloud Drive folder, or null. HANDOFF_ICLOUD_ROOT overrides it (tests, unusual setups).
export function icloudDrive() {
  if (process.env.HANDOFF_ICLOUD_ROOT) return path.resolve(expandHome(process.env.HANDOFF_ICLOUD_ROOT));
  const dir = path.join(HOME, 'Library', 'Mobile Documents', 'com~apple~CloudDocs');
  return isMac && exists(dir) ? dir : null;
}
const clean = (s, max) => String(s || '').normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').replace(/^[.\s]+|[.\s]+$/g, '').slice(0, max).trim();
export const folderName = (project) => clean(project, 60) || 'Project';
const token = (s, max) => clean(s, max).replace(/[^\p{L}\p{N}.]+/gu, '-').replace(/^-+|-+$/g, '');
export const zipName = ({ project, milestone, date }) =>
  `${[token(project, 40) || 'Project', token(milestone, 60), date].filter(Boolean).join('_')}.zip`;
export function localDate(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
const human = (n) => (n >= MB ? `${(n / MB).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
function sha256File(file) {
  const h = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(4 * MB);
    for (let n; (n = fs.readSync(fd, buf, 0, buf.length, null)) > 0;) h.update(buf.subarray(0, n));
  } finally { fs.closeSync(fd); }
  return h.digest('hex');
}

// ---------- ZIP (deflate, UTF-8 names, no ZIP64: handoffs are small by rule) ----------
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
const crc32 = (buf) => { let c = ~0; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (~c) >>> 0; };
function dosTime(d) {
  return [(d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()];
}
export function zipBuffer(files) {
  const parts = []; const central = []; let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8');
    const deflated = zlib.deflateRawSync(f.data, { level: 9 });
    const store = deflated.length >= f.data.length;
    const body = store ? f.data : deflated;
    const [time, date] = dosTime(f.mtime || new Date());
    const head = Buffer.alloc(26);
    head.writeUInt16LE(20, 0); head.writeUInt16LE(0x0800, 2); head.writeUInt16LE(store ? 0 : 8, 4);
    head.writeUInt16LE(time, 6); head.writeUInt16LE(date, 8); head.writeUInt32LE(crc32(f.data), 10);
    head.writeUInt32LE(body.length, 14); head.writeUInt32LE(f.data.length, 18); head.writeUInt16LE(name.length, 22);
    const sig = Buffer.alloc(4); sig.writeUInt32LE(0x04034b50);
    parts.push(sig, head, name, body);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(0x0314, 4); head.copy(c, 6); c.writeUInt32LE((0o100644 << 16) >>> 0, 38); c.writeUInt32LE(offset, 42);
    central.push(c, name);
    offset += 30 + name.length + body.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, end]);
}
// Entries of a ZIP file: [{ name, size, encrypted, read() }]. Throws on anything it cannot inspect.
export function readZip(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const total = fs.fstatSync(fd).size;
    const at = (len, pos) => { const b = Buffer.alloc(len); fs.readSync(fd, b, 0, len, pos); return b; };
    const tail = at(Math.min(total, 65557), Math.max(0, total - 65557));
    const e = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    if (e < 0) throw new Error('not a ZIP file');
    const count = tail.readUInt16LE(e + 10); const cdSize = tail.readUInt32LE(e + 12); const cdOff = tail.readUInt32LE(e + 16);
    if (count === 0xffff || cdOff === 0xffffffff) throw new Error('ZIP64 archive (too large for a handoff)');
    const cd = at(cdSize, cdOff);
    const entries = [];
    for (let p = 0, i = 0; i < count; i++) {
      if (cd.readUInt32LE(p) !== 0x02014b50) throw new Error('damaged ZIP directory');
      const flags = cd.readUInt16LE(p + 8); const method = cd.readUInt16LE(p + 10);
      const csize = cd.readUInt32LE(p + 20); const size = cd.readUInt32LE(p + 24);
      const n = cd.readUInt16LE(p + 28); const x = cd.readUInt16LE(p + 30); const k = cd.readUInt16LE(p + 32);
      const local = cd.readUInt32LE(p + 42);
      const name = cd.subarray(p + 46, p + 46 + n).toString('utf8');
      p += 46 + n + x + k;
      if (name.endsWith('/')) continue;
      entries.push({ name, size, encrypted: Boolean(flags & 1), read: () => {
        const rfd = fs.openSync(file, 'r');
        try {
          const lh = Buffer.alloc(30); fs.readSync(rfd, lh, 0, 30, local);
          const body = Buffer.alloc(csize); fs.readSync(rfd, body, 0, csize, local + 30 + lh.readUInt16LE(26) + lh.readUInt16LE(28));
          if (method === 0) return body;
          if (method === 8) return zlib.inflateRawSync(body);
          throw new Error(`unsupported compression in ${name}`);
        } finally { fs.closeSync(rfd); }
      } });
    }
    return entries;
  } finally { fs.closeSync(fd); }
}

// ---------- privacy gate: what may never go to iCloud ----------
const SECRET_FILE = /(^|\/)(\.env(\.[^/]*)?|\.npmrc|\.netrc|\.pypirc|\.htpasswd|id_(rsa|dsa|ecdsa|ed25519)[^/]*|[^/]*\.(pem|key|p12|pfx|keystore|jks|mobileprovision|kdbx)|credentials?[^/]*\.json|service[-_]?account[^/]*\.json|secrets?\.[^/]+)$/i;
const SECRET_OK = /\.(example|sample|template|dist)$/i;
const REPO_DIR = /(^|\/)(\.git|\.svn|\.hg|node_modules|\.venv|venv|__pycache__|\.next|\.aws|\.ssh|\.gnupg|DerivedData|Pods)\//;
const RAW_MEDIA = /\.(mp4|mov|m4v|avi|mkv|webm|mts|wav|aiff?|flac|mp3|m4a|heic|heif|dng|cr2|cr3|nef|arw|raf|orf|rw2|tiff?|psd|psb|ai|indd|sketch|fig|xcf|blend|fbx|obj|glb|gltf|usdz?|ply|las|laz|e57|splat|zip|tar|t?gz|bz2|7z|rar|dmg|iso|pkg|sqlite3?|db|bak)$/i;
const SOURCE = /\.(m?[jt]sx?|cjs|py|rb|go|rs|java|kt|swift|c|cc|cpp|h|hpp|cs|php|vue|svelte|sql|sh)$/i;
const TEXT = /\.(md|markdown|txt|json|jsonl|csv|tsv|html?|ya?ml|xml|log|toml|ini|geojson)$/i;

// entries: [{ name, size, encrypted?, read() }]. Blockers stop the copy; nothing overrides the
// secret, repository and raw-media rules. `reviewed` only waives name=value heuristics that a
// person or the model has looked at.
export function gate(entries, settings = DEFAULTS, { reviewed = false } = {}) {
  const blockers = []; const warnings = [];
  const list = (names) => `${names.slice(0, 4).join(', ')}${names.length > 4 ? ` (+${names.length - 4} more)` : ''}`;
  const pick = (test) => entries.filter(test).map((e) => e.name);
  const secretFiles = pick((e) => SECRET_FILE.test(e.name) && !SECRET_OK.test(e.name));
  if (secretFiles.length) blockers.push(`secret or credential files: ${list(secretFiles)}`);
  const repo = pick((e) => REPO_DIR.test(e.name));
  if (repo.length) blockers.push(`repository, dependency or key folders (${repo.length} files): ${list(repo)}`);
  const media = pick((e) => RAW_MEDIA.test(e.name) && !REPO_DIR.test(e.name));
  if (media.length) blockers.push(`raw media, source assets or nested archives: ${list(media)}`);
  const big = entries.filter((e) => e.size > settings.maxFileMB * MB).map((e) => `${e.name} (${human(e.size)})`);
  if (big.length) blockers.push(`files over ${settings.maxFileMB} MB: ${list(big)}`);
  const total = entries.reduce((n, e) => n + e.size, 0);
  if (total > settings.maxTotalMB * MB) blockers.push(`${human(total)} unpacked, over the ${settings.maxTotalMB} MB limit for a handoff`);
  if (entries.length > settings.maxEntries) blockers.push(`${entries.length} files, over the ${settings.maxEntries}-file limit (this looks like a project, not a handoff)`);
  const src = pick((e) => SOURCE.test(e.name));
  if (src.length > 40) blockers.push(`${src.length} source files (this looks like a codebase, not a handoff)`);
  const locked = pick((e) => e.encrypted);
  if (locked.length) blockers.push(`encrypted entries cannot be reviewed: ${list(locked)}`);
  if (!blockers.length) {
    for (const e of entries.filter((x) => TEXT.test(x.name) && x.size <= 2 * MB)) {
      const { found, soft } = scrub(e.read().toString('utf8'), []);
      const hard = found.filter((f) => !soft.includes(f));
      if (hard.length) blockers.push(`secrets in ${e.name}: ${[...new Set(hard)].join(', ')}`);
      else if (soft.length && !reviewed) blockers.push(`possible secrets in ${e.name}: ${[...new Set(soft)].join(', ')} (remove them, or pass --privacy-reviewed after checking they are not secrets)`);
    }
    const odd = pick((e) => !/(^|\/)(__MACOSX\/|\.DS_Store$)/.test(e.name) && !TEXT.test(e.name) && !/\.(png|jpe?g|webp|gif|svg|pdf)$/i.test(e.name) && !SOURCE.test(e.name));
    if (odd.length) warnings.push(`unusual file types included (check they belong): ${list(odd)}`);
  }
  return { blockers, warnings, total };
}

// ---------- copy, verify, sync status ----------
// Is the file uploaded to iCloud? Asks macOS (NSURL ubiquity keys via osascript). Anything
// other than a clear yes is reported as not confirmed.
const JXA = `ObjC.import('Foundation');
function run(argv) {
  var url = $.NSURL.fileURLWithPath(argv[0]), out = {};
  ['NSURLIsUbiquitousItemKey', 'NSURLUbiquitousItemIsUploadedKey', 'NSURLUbiquitousItemIsUploadingKey'].forEach(function (k) {
    try { var ref = Ref(); out[k] = url.getResourceValueForKeyError(ref, k, null) && ref[0] != null ? Boolean(ObjC.unwrap(ref[0])) : null; }
    catch (e) { out[k] = null; }
  });
  return JSON.stringify(out);
}`;
export function syncStatus(file, waitSec = 0) {
  if (!isMac) return { state: 'unknown', text: 'not checked: this is not a Mac' };
  const deadline = Date.now() + waitSec * 1000;
  for (;;) {
    const r = spawnSync('osascript', ['-l', 'JavaScript', '-e', JXA, file], { encoding: 'utf8', timeout: 15000 });
    let v = null;
    try { v = JSON.parse(r.stdout.trim()); } catch { /* unknown */ }
    if (!v) return { state: 'unknown', text: 'macOS did not report a sync status' };
    if (v.NSURLIsUbiquitousItemKey === false) return { state: 'not-icloud', text: 'macOS says this file is not in an iCloud-managed folder' };
    if (v.NSURLUbiquitousItemIsUploadedKey === true) return { state: 'uploaded', text: 'macOS reports the file as uploaded to iCloud' };
    if (Date.now() >= deadline) return { state: 'pending', text: v.NSURLUbiquitousItemIsUploadingKey ? 'still uploading' : 'upload not started or not reported yet' };
    spawnSync('sleep', ['2']);
  }
}

function place({ drive, settings, project, milestone, date, sourceSha, replace }) {
  const dir = path.join(drive, settings.folder, folderName(project));
  fs.mkdirSync(dir, { recursive: true });
  let dest = path.join(dir, zipName({ project, milestone, date }));
  if (exists(dest) && dest !== replace) {
    if (sha256File(dest) === sourceSha) return { dest, already: true };
    const t = new Date();
    dest = dest.replace(/\.zip$/, `_${String(t.getHours()).padStart(2, '0')}${String(t.getMinutes()).padStart(2, '0')}.zip`);
  }
  return { dest, already: false };
}
function verified(dest, sourceSha, bytes) {
  const ok = exists(dest) && fs.statSync(dest).size === bytes && sha256File(dest) === sourceSha;
  if (!ok) { try { fs.unlinkSync(dest); } catch { /* ignore */ } }
  return ok;
}
function report({ dest, bytes, count, already, drive, waitSec }) {
  const rel = path.relative(drive, dest).split(path.sep).slice(0, -1).join(' → ');
  const sync = syncStatus(dest, waitSec);
  return {
    dest, bytes, sync,
    lines: [
      `iCloud copy: ${dest}`,
      `  On the iPhone: Files → iCloud Drive → ${rel} · ${human(bytes)}${count ? ` · ${count} files` : ''} · ${already ? 'identical copy already there' : 'copied'}, verified on this Mac (size and SHA-256 match)`,
      sync.state === 'uploaded'
        ? `  iCloud sync: confirmed — ${sync.text}.`
        : `  iCloud sync: NOT confirmed (${sync.text}). Do not say it has synced. Re-check: handoff icloud --check "${dest}"`,
    ],
  };
}

// The shareable part of a package folder: documents and screenshots, never _evidence/ or dotfiles.
function packageFiles(pkgDir) {
  const out = [];
  const walk = (dir, rel) => {
    for (const d of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (d.name.startsWith('.') || d.name.startsWith('_') || d.isSymbolicLink()) continue;
      const abs = path.join(dir, d.name); const r = rel ? `${rel}/${d.name}` : d.name;
      if (d.isDirectory()) walk(abs, r);
      else if (d.isFile()) { const st = fs.statSync(abs); out.push({ name: r, size: st.size, mtime: st.mtime, read: () => fs.readFileSync(abs) }); }
    }
  };
  walk(pkgDir, '');
  return out;
}

// Called by finalize (and `icloud` with no file): ZIP the package and put it in iCloud Drive.
// Returns { lines, dest?, skipped?, blocked? } and never throws: a handoff must not fail on delivery.
export function publishPackage({ root, pkgDir, cfg = loadConfig(root), identity = projectIdentity(root, cfg), milestone, reviewed = false, waitSec }) {
  try {
    const settings = icloudSettings(cfg);
    if (!settings) return { skipped: true, lines: ['iCloud copy: off (icloud: false in the handoff settings).'] };
    const drive = icloudDrive();
    if (!drive) return { skipped: true, lines: ['iCloud copy: skipped — no iCloud Drive folder on this machine.'] };
    const files = packageFiles(pkgDir);
    const g = gate(files, settings, { reviewed });
    if (g.blockers.length) return { blocked: true, lines: ['iCloud copy: NOT made — the package did not pass the privacy and size check:', ...g.blockers.map((b) => `  - ${b}`)] };
    const zip = zipBuffer(files.map((f) => ({ name: f.name, data: f.read(), mtime: f.mtime })));
    const sourceSha = sha256(zip);
    const localPath = path.join(root, '.handoff', 'state.local.json');
    const local = readJSON(localPath, {}) || {};
    const id = path.basename(pkgDir);
    const replace = local.icloud?.pkgId === id ? local.icloud.file : null; // re-finalizing replaces its own ZIP
    const date = (id.match(/^\d{4}-\d{2}-\d{2}/) || [localDate()])[0];
    const { dest, already } = place({ drive, settings, project: identity.name, milestone, date, sourceSha, replace });
    if (replace && replace !== dest) { try { fs.unlinkSync(replace); } catch { /* ignore */ } }
    if (!already) fs.writeFileSync(dest, zip);
    if (!verified(dest, sourceSha, zip.length)) return { blocked: true, lines: [`iCloud copy: FAILED verification at ${dest} (removed). The package is intact at ${pkgDir}.`] };
    if (readZip(dest).length !== files.length) return { blocked: true, lines: [`iCloud copy: the ZIP at ${dest} does not list all ${files.length} files.`] };
    writeJSON(localPath, { ...local, icloud: { pkgId: id, file: dest, sha256: sourceSha, bytes: zip.length, at: new Date().toISOString() } });
    const r = report({ dest, bytes: zip.length, count: files.length, already, drive, waitSec: waitSec ?? settings.waitSec });
    return { ...r, lines: [...r.lines, ...g.warnings.map((w) => `  Check: ${w}`)] };
  } catch (e) {
    return { blocked: true, lines: [`iCloud copy: failed (${e.message}). The package is intact at ${pkgDir}.`] };
  }
}

// Find an existing ZIP by words in its path (folder or file name): Spotlight on a Mac, or a
// bounded walk of --in <dir>.
function findZips(words, inDir, drive, settings) {
  const want = words.toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (p) => /\.zip$/i.test(p) && want.every((w) => p.toLowerCase().includes(w));
  let found = [];
  if (inDir) {
    const walk = (dir, depth) => {
      let ds = [];
      try { ds = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const d of ds) {
        if (d.name === 'node_modules' || d.name === '.git' || d.name === '.Trash') continue;
        const abs = path.join(dir, d.name);
        if (d.isDirectory() && depth < 8) walk(abs, depth + 1); else if (d.isFile() && hit(abs)) found.push(abs);
      }
    };
    walk(path.resolve(expandHome(inDir)), 0);
  } else if (isMac) {
    const r = spawnSync('mdfind', ['kMDItemFSName == "*.zip"c'], { encoding: 'utf8', maxBuffer: 64 * MB });
    found = (r.stdout || '').split('\n').filter((p) => p && hit(p) && !p.includes('/.Trash/'));
  } else throw new Error('--find needs --in <folder> on this machine (Spotlight search is macOS only).');
  const mine = drive ? path.join(drive, settings.folder) + path.sep : null;
  return found.filter((p) => !mine || !p.startsWith(mine)).sort();
}

// `handoff icloud [file.zip] [--find "words" [--in DIR]] [--project N] [--milestone M] [--date D] [--check [file]]`
export function icloudCommand(project, args) {
  const { root } = project;
  const cfg = loadConfig(root);
  const settings = icloudSettings(cfg) || DEFAULTS;
  const drive = icloudDrive();
  const local = readJSON(path.join(root, '.handoff', 'state.local.json'), {}) || {};

  if (args.check) {
    const file = typeof args.check === 'string' ? path.resolve(expandHome(args.check)) : local.icloud?.file;
    if (!file || !exists(file)) throw new Error('No iCloud copy to check. Pass the file: handoff icloud --check "<file>"');
    const s = syncStatus(file, typeof args.wait === 'string' ? +args.wait : 0);
    console.log(`${file}\n${human(fs.statSync(file).size)} · on this Mac: present\niCloud sync: ${s.state === 'uploaded' ? `confirmed — ${s.text}` : `NOT confirmed (${s.text})`}`);
    return;
  }
  if (!drive) throw new Error('No iCloud Drive folder on this machine (expected ~/Library/Mobile Documents/com~apple~CloudDocs on a Mac with iCloud Drive turned on).');

  // A flag written before the file swallows it as its value (--privacy-reviewed x.zip): take it back.
  const stray = ['privacy-reviewed'].map((k) => args[k]).find((v) => typeof v === 'string' && /\.zip$/i.test(v));
  let src = args._[1] || stray ? path.resolve(expandHome(args._[1] || stray)) : null;
  if (!src && typeof args.find === 'string') {
    const hits = findZips(args.find, typeof args.in === 'string' ? args.in : null, drive, settings);
    if (!hits.length) throw new Error(`No ZIP with "${args.find}" in its path was found${args.in ? ` under ${args.in}` : ' by Spotlight (an external drive may be unplugged or not indexed; pass the file path instead)'}.`);
    if (hits.length > 1) throw new Error(`Several ZIPs match "${args.find}". Pass one as the file:\n${hits.map((h) => `  ${h}`).join('\n')}`);
    src = hits[0];
    console.log(`Found: ${src}`);
  }

  if (!src) { // latest finalized package of this project
    let pkgDir = typeof args.pkg === 'string' ? path.resolve(args.pkg) : local.lastPackage;
    if (!pkgDir || !exists(pkgDir)) {
      const base = path.join(outputRoot(root, cfg), projectIdentity(root, cfg).slug);
      const dirs = exists(base) ? fs.readdirSync(base).filter((d) => exists(path.join(base, d, 'HANDOFF.md'))).sort() : [];
      if (!dirs.length) throw new Error('No finalized handoff here. Pass a ZIP: handoff icloud <file.zip> --project "Name" --milestone "What"');
      pkgDir = path.join(base, dirs[dirs.length - 1]);
    }
    const r = publishPackage({ root, pkgDir, cfg, milestone: typeof args.milestone === 'string' ? args.milestone : (local.milestone || ''), reviewed: Boolean(args['privacy-reviewed']), waitSec: typeof args.wait === 'string' ? +args.wait : undefined });
    console.log(r.lines.join('\n'));
    if (r.blocked) process.exitCode = 1;
    return;
  }

  // An existing ZIP: inspect, copy, verify. The original is only read.
  if (!exists(src) || !/\.zip$/i.test(src)) throw new Error(`Not a ZIP file: ${src}`);
  const name = typeof args.project === 'string' ? args.project : (project.initialized ? projectIdentity(root, cfg).name : null);
  if (!name) throw new Error('Say which project this belongs to: --project "Name"');
  const g = gate(readZip(src), settings, { reviewed: Boolean(args['privacy-reviewed']) });
  if (g.blockers.length) {
    console.log(['iCloud copy: NOT made — the ZIP did not pass the privacy and size check:', ...g.blockers.map((b) => `  - ${b}`), `Original untouched: ${src}`].join('\n'));
    process.exitCode = 1;
    return;
  }
  const st = fs.statSync(src);
  const sourceSha = sha256File(src);
  const milestone = typeof args.milestone === 'string' ? args.milestone : path.basename(src, path.extname(src));
  const date = typeof args.date === 'string' ? args.date : localDate(st.mtime);
  const { dest, already } = place({ drive, settings, project: name, milestone, date, sourceSha, replace: null });
  if (!already) fs.copyFileSync(src, dest);
  if (!verified(dest, sourceSha, st.size)) throw new Error(`The copy at ${dest} did not match the original and was removed. Original untouched: ${src}`);
  const r = report({ dest, bytes: st.size, count: readZip(dest).length, already, drive, waitSec: typeof args.wait === 'string' ? +args.wait : settings.waitSec });
  console.log([...r.lines, ...g.warnings.map((w) => `  Check: ${w}`), `Original untouched: ${src}`].join('\n'));
}
