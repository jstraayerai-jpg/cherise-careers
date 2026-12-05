// `collect`: deterministic evidence for a handoff. Creates the package folder and writes
// _evidence/evidence.json + evidence.md. No model calls, no network.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  LEVELS, asList, currentPointerPath, diffSince, exists, git, globToRegExp, isRemote, loadConfig,
  loadState, outputRoot, projectIdentity, readJSON, resolveBase, stamp, writeJSON,
} from './core.mjs';
import { initProject } from './init.mjs';

const CATEGORY_RULES = [
  ['tests', /(^|\/)(__tests__|tests?|e2e|spec)\/|\.(test|spec)\.[a-z]+$/i],
  ['architecture', /(^|\/)(package\.json|tsconfig[^/]*\.json|vite\.config\.[a-z]+|next\.config\.[a-z]+|webpack[^/]*|docker[^/]*|Dockerfile|[^/]*\.toml|[^/]*\.ya?ml|requirements[^/]*\.txt|pyproject\.toml|go\.mod|Cargo\.toml|vercel\.json|netlify\.toml)$|(^|\/)(migrations?|schema|prisma)\//i],
  ['ui', /\.(tsx|jsx|vue|svelte|css|scss|sass|less|html|astro|glsl|frag|vert|wgsl)$/i],
  ['assets', /\.(png|jpe?g|gif|webp|avif|svg|ico|glb|gltf|fbx|obj|hdr|exr|ktx2|mp3|wav|ogg|mp4|webm|woff2?|ttf|otf)$/i],
  ['docs', /\.(md|mdx|txt|rst)$/i],
  ['data', /\.(json|csv|tsv|geojson|sql)$/i],
  ['logic', /\.(ts|js|mjs|cjs|py|go|rs|rb|java|kt|swift|c|cc|cpp|h|cs|php|sh)$/i],
];
export const categorize = (file) => (CATEGORY_RULES.find(([, re]) => re.test(file)) || ['other'])[0];

export function summarize(diff) {
  const cats = {};
  for (const f of diff.files) {
    const c = categorize(f.file);
    f.category = c;
    cats[c] ||= { files: 0, lines: 0 };
    cats[c].files++;
    cats[c].lines += f.added + f.deleted;
  }
  return cats;
}

function dependencyChanges(root, gitRoot, base) {
  const pkgPath = path.join(root, 'package.json');
  if (!exists(pkgPath)) return null;
  const rel = path.relative(gitRoot, pkgPath);
  const before = (() => {
    try { return JSON.parse(git(['show', `${base}:${rel}`], gitRoot, { allowFail: true }) || 'null'); } catch { return null; }
  })();
  const after = readJSON(pkgPath, {});
  if (!before) return null;
  const out = { added: [], removed: [], changed: [] };
  for (const key of ['dependencies', 'devDependencies', 'peerDependencies']) {
    const a = before[key] || {};
    const b = after[key] || {};
    for (const d of Object.keys(b)) {
      if (!(d in a)) out.added.push(`${d}@${b[d]}`);
      else if (a[d] !== b[d]) out.changed.push(`${d} ${a[d]} → ${b[d]}`);
    }
    for (const d of Object.keys(a)) if (!(d in b)) out.removed.push(d);
  }
  return out.added.length || out.removed.length || out.changed.length ? out : null;
}

// Folders (one or two levels below the project root) that did not exist at the basis.
function newTopLevelDirs(diff, root, gitRoot, base) {
  const relRoot = path.relative(gitRoot, root);
  const dirs = new Set();
  for (const f of diff.files) {
    if (f.status !== 'added' && f.status !== 'untracked') continue;
    const rel = relRoot ? path.relative(relRoot, f.file) : f.file;
    const parts = rel.split('/');
    if (parts.length > 1) dirs.add(parts[0]);
    if (parts.length > 2 && ['src', 'app', 'lib', 'packages'].includes(parts[0])) dirs.add(`${parts[0]}/${parts[1]}`);
  }
  return [...dirs].filter((d) => git(['cat-file', '-e', `${base}:${relRoot ? `${relRoot}/` : ''}${d}`], gitRoot, { allowFail: true }) === null);
}

export function recommendLevel({ diff, cats, deps, newDirs, hasPrevious }) {
  const reasons = [];
  const L = diff.lines;
  const F = diff.fileCount;
  const arch = (cats.architecture?.files || 0) > 0 || Boolean(deps) || newDirs.length > 0;
  const uiLines = (cats.ui?.lines || 0) + (cats.assets ? cats.assets.files * 20 : 0);
  const logicLines = cats.logic?.lines || 0;
  if (F === 0) return { level: 'none', reasons: ['no changes since the basis'] };
  if (!hasPrevious) {
    reasons.push('first handoff for this project: it must stand alone');
    if (L > 3000 || F > 60) { reasons.push(`large body of work (${F} files, ${L} lines)`); return { level: 'deep', reasons }; }
    return { level: 'standard', reasons };
  }
  if (L > 2000 || F > 40) reasons.push(`large change (${F} files, ${L} lines)`);
  if (arch && (L > 400 || deps?.added?.length || newDirs.length)) reasons.push('architectural signals (config, dependencies or new modules)');
  if (reasons.length) return { level: 'deep', reasons };
  if (L < 60 && F <= 3 && !arch) {
    const r = [`small change (${F} files, ${L} lines)`];
    if (uiLines >= 0.7 * L) r.push('UI-only: choose visual if this is a creative iteration');
    return { level: 'quick', reasons: r };
  }
  if (uiLines >= 0.7 * L && logicLines < 80) return { level: 'visual', reasons: ['change is mostly visual (UI, styles, assets)'] };
  return { level: 'standard', reasons: [`meaningful change (${F} files, ${L} lines)`] };
}

function walk(dir, rootForRel, out, depth = 0) {
  if (depth > 6) return;
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    if (e.name === 'node_modules' || e.name === '.git' || e.name === '.handoff') continue;
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) walk(abs, rootForRel, out, depth + 1);
    else out.push(path.relative(rootForRel, abs));
  }
}

export const DEFAULT_REUSE = ['**/test-results/**/*.png', '**/playwright-report/**/*.png', '**/__screenshots__/**/*.png', '**/screenshots/**/*.png', '**/e2e/**/*.png'];

export function screenshotCandidates(root, cfg, since) {
  const globs = [...DEFAULT_REUSE, ...asList(cfg.capture?.reuse)].map(globToRegExp);
  const files = [];
  walk(root, root, files);
  const sinceMs = since ? Date.parse(since) : Date.now() - 24 * 3600e3;
  return files
    .filter((f) => /\.(png|jpe?g|webp)$/i.test(f) && globs.some((re) => re.test(f)))
    .map((f) => ({ file: f, mtime: fs.statSync(path.join(root, f)).mtimeMs }))
    .filter((f) => f.mtime >= sinceMs)
    .sort((a, b) => b.mtime - a.mtime)
    .slice(0, 20)
    .map((f) => f.file);
}

function contextCheck(root) {
  const p = path.join(root, '.handoff', 'CONTEXT.md');
  if (!exists(p)) return { exists: false };
  const text = fs.readFileSync(p, 'utf8');
  const refs = [...text.matchAll(/`([\w./-]+\/[\w.-]+\.[a-z0-9]+)`/gi)].map((m) => m[1]);
  const stale = [...new Set(refs)].filter((r) => !exists(path.join(root, r)) && !exists(path.join(root, '..', r)));
  return { exists: true, words: text.split(/\s+/).filter(Boolean).length, updated: fs.statSync(p).mtime.toISOString(), staleRefs: stale };
}

function runVerify(root, cfg) {
  const results = [];
  for (const v of asList(cfg.verify)) {
    const t0 = Date.now();
    const r = spawnSync(v.command, { cwd: path.resolve(root, v.cwd || '.'), shell: true, encoding: 'utf8', timeout: (v.timeoutSec || 300) * 1000, maxBuffer: 32 * 1024 * 1024 });
    const output = `${r.stdout || ''}\n${r.stderr || ''}`.replace(/\x1b\[[0-9;]*m/g, '').trim().split('\n');
    results.push({
      name: v.name || v.command,
      command: v.command,
      passed: r.status === 0,
      exit: r.status,
      timedOut: r.error?.code === 'ETIMEDOUT',
      seconds: Math.round((Date.now() - t0) / 100) / 10,
      tail: output.slice(-15).join('\n'),
    });
  }
  return results;
}

function renderMarkdown(ev) {
  const L = [];
  const id = ev.identity;
  L.push(`# Evidence — ${id.name} (${ev.generatedAt})`, '');
  L.push(`- Project root: \`${ev.projectRel || '.'}\` in ${ev.git.remote || 'local repo'}`);
  L.push(`- Branch: \`${ev.git.branch}\` @ \`${ev.git.head}\`${ev.git.dirty ? ` (+${ev.git.uncommitted} uncommitted)` : ''}`);
  if (id.version) L.push(`- Version: ${id.version}`);
  if (id.previewUrl) L.push(`- Preview: ${id.previewUrl}`);
  L.push(`- Environment: ${ev.environment}`);
  L.push(`- Changes basis: ${ev.basis}`);
  L.push(`- Previous handoff: ${ev.previous ? `${ev.previous.id} (${ev.previous.level}) — ${ev.previous.summary || ''}` : 'none'}`);
  L.push(`- Recommended level: **${ev.recommended.level}** — ${ev.recommended.reasons.join('; ')}`, '');
  L.push(`## Commits since basis (${ev.commits.length}${ev.commitsTruncated ? '+' : ''})`);
  L.push(...(ev.commits.slice(0, 25).map((c) => `- ${c}`)), ...(ev.commits.length > 25 ? [`- … ${ev.commits.length - 25} more`] : []), '');
  L.push(`## Changed files: ${ev.diff.fileCount} files, ${ev.diff.lines} lines`);
  for (const [c, v] of Object.entries(ev.categories).sort((a, b) => b[1].lines - a[1].lines)) L.push(`- ${c}: ${v.files} files, ${v.lines} lines`);
  const top = [...ev.diff.files].sort((a, b) => b.added + b.deleted - (a.added + a.deleted)).slice(0, 30);
  if (top.length) {
    L.push('', '| file | status | +/- |', '|---|---|---|');
    for (const f of top) L.push(`| ${f.file} | ${f.status} | ${f.binary ? 'binary' : `+${f.added} −${f.deleted}`} |`);
    if (ev.diff.fileCount > 30) L.push(`| … ${ev.diff.fileCount - 30} more | | |`);
  }
  if (ev.dependencies) {
    L.push('', '## Dependency changes');
    for (const k of ['added', 'removed', 'changed']) if (ev.dependencies[k].length) L.push(`- ${k}: ${ev.dependencies[k].join(', ')}`);
  }
  if (ev.newDirs.length) L.push('', `## New top-level folders: ${ev.newDirs.join(', ')}`);
  L.push('', '## Verification run by collector');
  if (!ev.verify) L.push('- Not run (pass --verify to run the configured checks). Report checks you ran in the session instead.');
  else for (const v of ev.verify) L.push(`- ${v.passed ? 'PASS' : 'FAIL'} ${v.name} (${v.seconds}s, exit ${v.exit})${v.passed ? '' : `\n\n\`\`\`\n${v.tail}\n\`\`\``}`);
  L.push('', '## Context record');
  if (!ev.context.exists) L.push('- `.handoff/CONTEXT.md` missing — create it from this session.');
  else {
    L.push(`- ${ev.context.words} words, updated ${ev.context.updated.slice(0, 16)}`);
    if (ev.context.staleRefs.length) L.push(`- Stale file references (no longer exist): ${ev.context.staleRefs.join(', ')}`);
  }
  if (ev.screenshotCandidates.length) {
    L.push('', '## Existing screenshots that may be reused (`capture --reuse`)');
    for (const f of ev.screenshotCandidates) L.push(`- ${f}`);
  }
  L.push('', '## Capture config');
  L.push(ev.captureStates.length ? `- ${ev.captureStates.length} states: ${ev.captureStates.join(', ')}` : '- No capture states configured yet.');
  return L.join('\n') + '\n';
}

export function collect(project, args) {
  if (!project.gitRoot) throw new Error('Not inside a git repository.');
  if (!project.initialized) {
    initProject(project.root, {});
    project.initialized = true;
    project.autoInitialized = true;
  }
  const { root, gitRoot } = project;
  const cfg = loadConfig(root);
  const state = loadState(root);
  const identity = projectIdentity(root, cfg);
  const { base, basis } = resolveBase(root, gitRoot, { full: Boolean(args.full), state });
  const diff = diffSince(base, root, gitRoot, cfg);
  const cats = summarize(diff);
  const deps = dependencyChanges(root, gitRoot, base);
  const newDirs = newTopLevelDirs(diff, root, gitRoot, base);
  const recommended = recommendLevel({ diff, cats, deps, newDirs, hasPrevious: Boolean(state.lastHandoff) && !args.full });
  const level = typeof args.level === 'string' ? args.level : recommended.level === 'none' ? 'quick' : recommended.level;
  if (!LEVELS[level]) throw new Error(`Unknown level "${level}". Use quick, standard, deep or visual.`);

  const relRoot = path.relative(gitRoot, root) || '.';
  const logOut = git(['log', '--no-merges', '--date=short', '--format=%h %ad %s', '-n', '61', `${base}..HEAD`, '--', relRoot], gitRoot, { allowFail: true }) || '';
  const commits = logOut.split('\n').filter(Boolean);
  const porcelain = git(['status', '--porcelain', '--', relRoot, ':(exclude,glob)**/.handoff/**'], gitRoot, { allowFail: true }) || '';
  let branch = git(['rev-parse', '--abbrev-ref', 'HEAD'], gitRoot, { allowFail: true });
  if (branch === 'HEAD') {
    const remoteBranch = (git(['branch', '-r', '--contains', 'HEAD', '--format=%(refname:short)'], gitRoot, { allowFail: true }) || '').split('\n').filter((b) => b && !b.endsWith('/HEAD'))[0];
    branch = remoteBranch ? `detached (${remoteBranch})` : 'detached HEAD';
  }
  const remote = (git(['remote', 'get-url', 'origin'], gitRoot, { allowFail: true }) || '').replace(/\/\/[^@/]+@/, '//');

  const pkgDir = path.join(outputRoot(root, cfg), identity.slug, `${stamp()}-${level}`);
  fs.mkdirSync(path.join(pkgDir, '_evidence'), { recursive: true });
  fs.mkdirSync(path.join(pkgDir, 'screenshots'), { recursive: true });

  const ev = {
    generatedAt: new Date().toISOString(),
    identity,
    projectRoot: root,
    projectRel: relRoot,
    environment: isRemote() ? 'Claude Code cloud session' : `local (${process.platform})`,
    git: {
      branch,
      head: git(['rev-parse', '--short', 'HEAD'], gitRoot, { allowFail: true }),
      headFull: git(['rev-parse', 'HEAD'], gitRoot, { allowFail: true }),
      remote,
      dirty: porcelain.length > 0,
      uncommitted: porcelain.split('\n').filter(Boolean).length,
    },
    base,
    basis,
    previous: state.lastHandoff || null,
    history: (state.history || []).slice(-5),
    commits: commits.slice(0, 60),
    commitsTruncated: commits.length > 60,
    diff,
    categories: cats,
    dependencies: deps,
    newDirs,
    recommended,
    level,
    verify: args.verify ? runVerify(root, cfg) : null,
    context: contextCheck(root),
    screenshotCandidates: screenshotCandidates(root, cfg, state.lastHandoff?.at),
    captureStates: (cfg.capture?.states || []).map((s) => s.id),
    packageDir: pkgDir,
  };
  writeJSON(path.join(pkgDir, '_evidence', 'evidence.json'), ev);
  fs.writeFileSync(path.join(pkgDir, '_evidence', 'evidence.md'), renderMarkdown(ev));
  writeJSON(currentPointerPath(root), { dir: pkgDir, level, startedAt: ev.generatedAt });

  const lines = [
    `Package: ${pkgDir}`,
    `Evidence: ${path.join(pkgDir, '_evidence', 'evidence.md')}`,
    `Recommended level: ${recommended.level} (${recommended.reasons.join('; ')}); package level: ${level}`,
    `Changes: ${diff.fileCount} files, ${diff.lines} lines since ${basis}`,
  ];
  if (project.autoInitialized) lines.push(`Initialized ${path.join(root, '.handoff')}/ — fill in name/purpose/audience and capture.states in config.json.`);
  if (ev.verify) lines.push(`Verify: ${ev.verify.map((v) => `${v.passed ? 'PASS' : 'FAIL'} ${v.name}`).join(', ')}`);
  console.log(lines.join('\n'));
  return ev;
}
