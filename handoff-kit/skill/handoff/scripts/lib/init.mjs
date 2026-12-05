// `init`: create .handoff/ in a project with detected defaults. Idempotent: never overwrites
// fields that already exist.
import fs from 'node:fs';
import path from 'node:path';
import { exists, gitRootOf, readJSON, slugify, writeJSON } from './core.mjs';

const PORT = 5199;

function detectServe(root) {
  const pkg = readJSON(path.join(root, 'package.json'));
  if (pkg) {
    const s = pkg.scripts || {};
    const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
    if (deps.vite || /vite/.test(s.dev || '')) return { command: `npm run dev -- --port ${PORT} --strictPort --host 127.0.0.1`, url: `http://127.0.0.1:${PORT}/` };
    if (deps.next) return { command: `npx next dev -p ${PORT}`, url: `http://127.0.0.1:${PORT}/` };
    if (deps['react-scripts']) return { command: 'npm start', url: 'http://127.0.0.1:3000/', env: { BROWSER: 'none', PORT: '3000' } };
    if (deps.astro) return { command: `npx astro dev --port ${PORT}`, url: `http://127.0.0.1:${PORT}/` };
    if (s.dev) return { command: 'npm run dev', url: 'http://127.0.0.1:3000/', note: 'check the port' };
    if (s.start) return { command: 'npm start', url: 'http://127.0.0.1:3000/', note: 'check the port' };
  }
  if (exists(path.join(root, 'index.html'))) return { command: `python3 -m http.server ${PORT} --bind 127.0.0.1`, url: `http://127.0.0.1:${PORT}/` };
  return null;
}

function detectVerify(root) {
  const pkg = readJSON(path.join(root, 'package.json'));
  const out = [];
  if (pkg?.scripts?.test && !/no test specified/.test(pkg.scripts.test)) out.push({ name: 'unit tests', command: 'npm test --silent', timeoutSec: 300 });
  if (pkg?.scripts?.build) out.push({ name: 'build', command: 'npm run build --silent', timeoutSec: 300 });
  if (!pkg && exists(path.join(root, 'pyproject.toml'))) out.push({ name: 'pytest', command: 'python3 -m pytest -q', timeoutSec: 300 });
  return out;
}

const CONTEXT_TEMPLATE = (name) => `# ${name} — project context record

Maintained by the /handoff skill. Kept short (under ~500 words) and reconciled against the
code at every handoff. No secrets, credentials or personal data.

## Identity
- Purpose: (fill in)
- Audience: (fill in)
- Where it runs: (fill in)

## Original intent and constraints (user's words where it matters)
- (fill in)

## Decisions (newest first; status: user-approved / Claude's call / assumption)
- (none yet)

## Current state
- (fill in)

## Open questions
- (none yet)
`;

export function initProject(root, args = {}) {
  const dir = path.join(root, '.handoff');
  fs.mkdirSync(dir, { recursive: true });
  const cfgPath = path.join(dir, 'config.json');
  const cfg = readJSON(cfgPath, {}) || {};
  const pkg = readJSON(path.join(root, 'package.json'), {}) || {};
  const name = (typeof args.name === 'string' && args.name) || cfg.name || pkg.name || path.basename(root);
  const serve = detectServe(root);
  const merged = {
    name,
    slug: cfg.slug || slugify(name),
    purpose: (typeof args.purpose === 'string' && args.purpose) || cfg.purpose || pkg.description || '',
    audience: (typeof args.audience === 'string' && args.audience) || cfg.audience || '',
    previewUrl: (typeof args['preview-url'] === 'string' && args['preview-url']) || cfg.previewUrl || '',
    auto: cfg.auto || 'auto',
    thresholds: cfg.thresholds || { files: 4, lines: 150 },
    ignore: cfg.ignore || [],
    verify: cfg.verify || detectVerify(root),
    capture: cfg.capture || {
      serve,
      baseUrl: serve?.url || '',
      viewports: { desktop: { width: 1440, height: 900 }, mobile: { device: 'iPhone 13', deviceScaleFactor: 2 } },
      defaults: { viewports: ['desktop', 'mobile'], waitMs: 400, reducedMotion: true, fullPage: false },
      reuse: [],
      states: [{ id: 'home', title: 'Home', path: '/', caption: 'Default view on first load' }],
    },
    context: cfg.context || { commit: true },
    ...Object.fromEntries(Object.entries(cfg).filter(([k]) => !['name', 'slug', 'purpose', 'audience', 'previewUrl'].includes(k))),
  };
  writeJSON(cfgPath, merged);
  const gi = path.join(dir, '.gitignore');
  const giLines = ['out/', 'current.json', '*.local.json'];
  if (merged.context?.commit === false) giLines.push('CONTEXT.md', 'state.json');
  fs.writeFileSync(gi, giLines.join('\n') + '\n');
  const ctx = path.join(dir, 'CONTEXT.md');
  if (!exists(ctx)) fs.writeFileSync(ctx, CONTEXT_TEMPLATE(name));
  if (args.hooks) installProjectHooks(root);
  return { cfgPath, config: merged };
}

// Locator used by project-level hooks: finds the skill whether it was installed locally
// (~/.claude/skills/handoff) or synced from the claude.ai account (cloud sessions).
export const LOCATOR = 'f=$(ls -d "$HOME"/.claude/skills/handoff "$HOME"/.claude/skills/synced/*/handoff 2>/dev/null | head -n1); [ -n "$f" ] && node "$f/scripts/handoff.mjs"';

export function hookEntries(prefix) {
  return {
    SessionStart: { hooks: [{ type: 'command', command: `${prefix} hook-session-start || true`, timeout: 10 }] },
    Stop: { hooks: [{ type: 'command', command: `${prefix} hook-stop || true`, timeout: 15 }] },
  };
}

// Adds (or with remove=true, removes) the handoff hooks in a settings.json, replacing any
// earlier handoff entries. Refuses to touch a settings file it cannot parse.
export function mergeHooks(settingsPath, prefix, { remove = false } = {}) {
  let settings = {};
  if (exists(settingsPath)) {
    try { settings = JSON.parse(fs.readFileSync(settingsPath, 'utf8')); } catch (e) {
      throw new Error(`${settingsPath} is not valid JSON (${e.message}); add the hooks by hand.`);
    }
  }
  settings.hooks ||= {};
  const ours = (h) => /handoff\.mjs"? hook-/.test(h.command || '');
  const entries = hookEntries(prefix);
  for (const event of Object.keys(entries)) {
    const list = (settings.hooks[event] || [])
      .map((g) => ({ ...g, hooks: (g.hooks || []).filter((h) => !ours(h)) }))
      .filter((g) => g.hooks.length);
    if (!remove) list.push(entries[event]);
    if (list.length) settings.hooks[event] = list; else delete settings.hooks[event];
  }
  if (!Object.keys(settings.hooks).length) delete settings.hooks;
  writeJSON(settingsPath, settings);
}

// Project hooks live at the repository root, where Claude Code reads .claude/settings.json.
export function installProjectHooks(root) {
  const gitRoot = gitRootOf(root) || root;
  const settingsPath = path.join(gitRoot, '.claude', 'settings.json');
  mergeHooks(settingsPath, LOCATOR);
  return settingsPath;
}
