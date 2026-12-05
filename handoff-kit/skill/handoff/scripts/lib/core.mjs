// Shared helpers: paths, config, git, state. No third-party dependencies.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const SCRIPTS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SKILL_DIR = path.resolve(SCRIPTS_DIR, '..');
export const isRemote = () => Boolean(process.env.CLAUDE_CODE_REMOTE);
export const isMac = process.platform === 'darwin';
export const HOME = os.homedir();
export const LOCAL_STATE_DIR = process.env.HANDOFF_STATE_DIR || path.join(HOME, '.claude', 'handoff-state');

export const LEVELS = {
  quick: { words: [100, 250], label: 'Quick' },
  standard: { words: [400, 800], label: 'Standard' },
  deep: { words: [1000, 2500], label: 'Deep' },
  visual: { words: [150, 600], label: 'Visual' },
};

// Paths that never count as meaningful change and never appear in evidence.
export const DEFAULT_IGNORE = [
  '**/.handoff/**',
  '**/node_modules/**',
  '**/package-lock.json',
  '**/pnpm-lock.yaml',
  '**/yarn.lock',
  '**/bun.lockb',
  '**/Cargo.lock',
  '**/poetry.lock',
  '**/dist/**',
  '**/build/**',
  '**/.next/**',
  '**/coverage/**',
  '**/*.min.js',
  '**/*.map',
  '**/__snapshots__/**',
  '**/test-results/**',
  '**/playwright-report/**',
];

// ---------- small utils ----------
export const exists = (p) => {
  try { fs.accessSync(p); return true; } catch { return false; }
};
export const readJSON = (p, fallback = null) => {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fallback; }
};
export const writeJSON = (p, data) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(data, null, 2) + '\n');
};
export const sha1 = (s) => crypto.createHash('sha1').update(s).digest('hex');
export const expandHome = (p) => (p && p.startsWith('~') ? path.join(HOME, p.slice(1)) : p);
export const slugify = (s) =>
  String(s || 'project')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'project';

export function stamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
}

export function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      let key, val;
      if (eq > -1) { key = a.slice(2, eq); val = a.slice(eq + 1); }
      else {
        key = a.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('--')) { val = next; i++; } else val = true;
      }
      if (key.startsWith('no-')) { args[key.slice(3)] = false; continue; }
      if (args[key] === undefined) args[key] = val;
      else args[key] = [].concat(args[key], val);
    } else args._.push(a);
  }
  return args;
}
export const asList = (v) => (v === undefined || v === true || v === false ? [] : [].concat(v));

// glob -> RegExp supporting **, *, ?
export function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        i++;
        if (glob[i + 1] === '/') { i++; re += '(?:.*/)?'; } else re += '.*';
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp('^' + re + '$');
}
export const matchesAny = (rel, globs) => globs.some((g) => globToRegExp(g).test(rel));

// ---------- git ----------
export function git(args, cwd, { allowFail = false, input, env } = {}) {
  const r = spawnSync(
    'git',
    ['-c', 'core.fsmonitor=', '-c', 'core.hooksPath=/dev/null', '-c', 'log.showSignature=false', ...args],
    { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, input, env: env ? { ...process.env, ...env } : undefined },
  );
  if (r.status !== 0) {
    if (allowFail) return null;
    throw new Error(`git ${args.join(' ')} failed: ${(r.stderr || '').trim()}`);
  }
  return r.stdout.replace(/\s+$/, '');
}
export const gitRootOf = (dir) => git(['rev-parse', '--show-toplevel'], dir, { allowFail: true });
export const objectExists = (sha, cwd) => Boolean(sha) && git(['cat-file', '-e', `${sha}^{commit}`], cwd, { allowFail: true }) !== null;
export const isAncestor = (sha, cwd) => objectExists(sha, cwd) && git(['merge-base', '--is-ancestor', sha, 'HEAD'], cwd, { allowFail: true }) !== null;

// ---------- project discovery ----------
// A project is the nearest folder with .handoff/config.json, searching up to the git root.
// If none is found above, a single initialized project directly below the start folder is used;
// otherwise the start folder itself (commands) or the git root (hooks, fallback = 'git').
export function findProject(start = process.cwd(), explicit, fallback = 'cwd') {
  if (explicit) {
    const root = path.resolve(explicit);
    return { root, gitRoot: gitRootOf(root), initialized: exists(path.join(root, '.handoff', 'config.json')) };
  }
  const gitRoot = gitRootOf(start);
  let dir = path.resolve(start);
  for (;;) {
    if (exists(path.join(dir, '.handoff', 'config.json'))) return { root: dir, gitRoot, initialized: true };
    if ((gitRoot && dir === gitRoot) || path.dirname(dir) === dir) break;
    dir = path.dirname(dir);
  }
  const base = fallback === 'git' ? gitRoot || path.resolve(start) : path.resolve(start);
  try {
    const below = fs.readdirSync(base, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('.') && d.name !== 'node_modules')
      .map((d) => path.join(base, d.name))
      .filter((d) => exists(path.join(d, '.handoff', 'config.json')));
    if (below.length === 1) return { root: below[0], gitRoot, initialized: true };
  } catch { /* ignore */ }
  return { root: base, gitRoot, initialized: false };
}

export const handoffDir = (root) => path.join(root, '.handoff');
export const loadConfig = (root) => readJSON(path.join(handoffDir(root), 'config.json'), {}) || {};
export const loadState = (root) => readJSON(path.join(handoffDir(root), 'state.json'), {}) || {};
export const saveState = (root, s) => writeJSON(path.join(handoffDir(root), 'state.json'), s);
export const globalConfig = () => readJSON(path.join(HOME, '.claude', 'handoff.json'), {}) || {};

export function projectIdentity(root, cfg = loadConfig(root)) {
  const pkg = readJSON(path.join(root, 'package.json'), {}) || {};
  const name = cfg.name || pkg.name || path.basename(root);
  return {
    name,
    slug: cfg.slug || slugify(name),
    purpose: cfg.purpose || pkg.description || '',
    audience: cfg.audience || '',
    version: cfg.version || pkg.version || '',
    previewUrl: cfg.previewUrl || '',
  };
}

export function outputRoot(root, cfg = loadConfig(root)) {
  if (process.env.HANDOFF_OUT) return path.resolve(expandHome(process.env.HANDOFF_OUT));
  if (cfg.output?.dir) return path.resolve(root, expandHome(cfg.output.dir));
  if (isRemote()) return path.join(handoffDir(root), 'out');
  const g = globalConfig();
  if (g.outputDir) return path.resolve(expandHome(g.outputDir));
  const icloud = path.join(HOME, 'Library', 'Mobile Documents', 'com~apple~CloudDocs');
  if (isMac && exists(icloud)) return path.join(icloud, 'Handoffs');
  return path.join(HOME, 'Handoffs');
}

// The package being assembled: pointer kept in .handoff/current.json (git-ignored).
export const currentPointerPath = (root) => path.join(handoffDir(root), 'current.json');
export function currentPackage(root, explicit) {
  if (explicit && explicit !== true) return path.resolve(explicit);
  const cur = readJSON(currentPointerPath(root));
  if (cur?.dir && exists(cur.dir)) return cur.dir;
  throw new Error('No handoff package in progress. Run `handoff.mjs collect` first (or pass --pkg <dir>).');
}

// Pathspec limited to the project folder, minus ignored paths.
export function pathspec(root, gitRoot, cfg = {}) {
  const rel = path.relative(gitRoot, root) || '.';
  const ignore = [...DEFAULT_IGNORE, ...asList(cfg.ignore)];
  return ['--', rel, ...ignore.map((g) => `:(exclude,glob)${g}`)];
}

// Tree of the working tree as it is now (tracked + untracked, respecting .gitignore, minus
// .handoff/), built in a temporary copy of the index: the real index and files are untouched.
export function worktreeTree(gitRoot) {
  const tmpIndex = path.join(os.tmpdir(), `handoff-index-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  try {
    const real = git(['rev-parse', '--git-path', 'index'], gitRoot, { allowFail: true });
    const realAbs = real && path.resolve(gitRoot, real);
    const env = { GIT_INDEX_FILE: tmpIndex };
    if (realAbs && exists(realAbs)) fs.copyFileSync(realAbs, tmpIndex);
    else if (git(['read-tree', 'HEAD'], gitRoot, { allowFail: true, env }) === null) return null;
    git(['add', '-A', '--', '.', ':(exclude,glob)**/.handoff/**'], gitRoot, { allowFail: true, env });
    return git(['write-tree'], gitRoot, { allowFail: true, env });
  } finally {
    try { fs.unlinkSync(tmpIndex); } catch { /* ignore */ }
  }
}

// Changes between `base` (commit or tree) and the working tree, committed or not.
export function diffSince(base, root, gitRoot, cfg = {}) {
  const spec = pathspec(root, gitRoot, cfg);
  const files = new Map();
  const now = worktreeTree(gitRoot);
  if (base && now) {
    const out = git(['diff', '--numstat', '-M', base, now, ...spec], gitRoot, { allowFail: true }) || '';
    for (const line of out.split('\n').filter(Boolean)) {
      const [a, d, ...rest] = line.split('\t');
      let file = rest.join('\t');
      if (file.includes(' => ')) file = file.replace(/\{?[^{}]* => ([^{}]*)\}?/, '$1').replace('//', '/');
      files.set(file, { file, added: a === '-' ? 0 : +a, deleted: d === '-' ? 0 : +d, binary: a === '-', status: 'modified' });
    }
    const st = git(['diff', '--name-status', '-M', base, now, ...spec], gitRoot, { allowFail: true }) || '';
    for (const line of st.split('\n').filter(Boolean)) {
      const parts = line.split('\t');
      const f = files.get(parts[parts.length - 1]);
      if (f) f.status = { A: 'added', D: 'deleted', R: 'renamed', M: 'modified' }[parts[0][0]] || 'modified';
    }
  }
  const list = [...files.values()];
  return {
    files: list,
    fileCount: list.length,
    lines: list.reduce((n, f) => n + f.added + f.deleted, 0),
    fingerprint: sha1(list.map((f) => `${f.file}:${f.added}:${f.deleted}`).sort().join('\n')),
    tree: now,
  };
}

export function defaultBranchRef(gitRoot) {
  const head = git(['symbolic-ref', '--quiet', 'refs/remotes/origin/HEAD'], gitRoot, { allowFail: true });
  if (head) return head.replace('refs/remotes/', '');
  for (const c of ['origin/main', 'origin/master', 'main', 'master']) {
    if (git(['rev-parse', '--verify', '--quiet', c], gitRoot, { allowFail: true })) return c;
  }
  return null;
}

// Where "changes since" starts. Returns { base, basis }.
export function resolveBase(root, gitRoot, { full = false, state = loadState(root) } = {}) {
  const last = state.lastHandoff;
  if (!full && last) {
    for (const sha of [last.snapshot, last.head]) {
      if (objectExists(sha, gitRoot)) return { base: sha, basis: `previous handoff ${last.id || ''} (${(last.at || '').slice(0, 16)})`.trim() };
    }
  }
  const sess = sessionBaseline();
  if (!full && sess?.head && isAncestor(sess.head, gitRoot)) return { base: sess.head, basis: 'start of this session' };
  const def = defaultBranchRef(gitRoot);
  if (def) {
    const mb = git(['merge-base', 'HEAD', def], gitRoot, { allowFail: true });
    const head = git(['rev-parse', 'HEAD'], gitRoot, { allowFail: true });
    if (mb && mb !== head) return { base: mb, basis: `branch point from ${def}` };
  }
  // Whole history: diff against the empty tree.
  const empty = git(['hash-object', '-t', 'tree', '/dev/null'], gitRoot, { allowFail: true });
  return { base: empty, basis: 'entire project history' };
}

// ---------- session baselines (machine-local, written by the SessionStart hook) ----------
export const sessionFile = (sid) => path.join(LOCAL_STATE_DIR, 'sessions', `${String(sid).replace(/[^\w.-]/g, '_')}.json`);
export function sessionBaseline(sid = process.env.CLAUDE_CODE_SESSION_ID || process.env.CLAUDE_SESSION_ID) {
  if (!sid) return null;
  return readJSON(sessionFile(sid));
}

// A commit object of the working tree as it is now (see worktreeTree). Null when it equals
// HEAD. The object stays local: it is never pushed.
export function snapshotWorktree(gitRoot) {
  const tree = worktreeTree(gitRoot);
  if (!tree || tree === git(['rev-parse', 'HEAD^{tree}'], gitRoot, { allowFail: true })) return null;
  const who = { GIT_AUTHOR_NAME: 'handoff', GIT_AUTHOR_EMAIL: 'handoff@localhost', GIT_COMMITTER_NAME: 'handoff', GIT_COMMITTER_EMAIL: 'handoff@localhost' };
  return git(['commit-tree', tree, '-p', 'HEAD', '-m', 'handoff snapshot'], gitRoot, { allowFail: true, env: who }) || null;
}

export function log(...a) { process.stderr.write(a.join(' ') + '\n'); }
