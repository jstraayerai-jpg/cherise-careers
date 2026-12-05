// Locate and launch Playwright without adding a dependency to the project.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { HOME, SKILL_DIR, exists, isMac } from './core.mjs';

export function resolvePlaywright(projectRoot) {
  const candidates = [
    projectRoot,
    path.join(HOME, '.claude', 'handoff-runtime'),
    SKILL_DIR,
    process.cwd(),
  ];
  const npmRoot = spawnSync('npm', ['root', '-g'], { encoding: 'utf8' }).stdout?.trim();
  if (npmRoot) candidates.push(path.dirname(npmRoot), npmRoot);
  candidates.push('/opt/node-tools');
  for (const dir of candidates) {
    if (!dir || !exists(dir)) continue;
    try {
      const req = createRequire(path.join(dir, 'noop.js'));
      return req(req.resolve('playwright'));
    } catch { /* next */ }
  }
  throw new Error(
    'Playwright not found. Install once with:\n  npm install --prefix ~/.claude/handoff-runtime playwright\n' +
    '(On a Mac with Google Chrome installed no browser download is needed.)',
  );
}

export async function launch(pw) {
  const attempts = [];
  if (process.env.HANDOFF_CHROME) attempts.push({ executablePath: process.env.HANDOFF_CHROME });
  attempts.push({});
  if (isMac) attempts.push({ channel: 'chrome' }, { channel: 'msedge' });
  if (exists('/opt/pw-browsers/chromium')) attempts.push({ executablePath: '/opt/pw-browsers/chromium' });
  let lastErr;
  for (const opts of attempts) {
    try {
      return await pw.chromium.launch({ headless: true, ...opts });
    } catch (e) { lastErr = e; }
  }
  throw new Error(`Could not launch Chromium: ${lastErr?.message?.split('\n')[0]}\n` +
    'Fix: install Google Chrome, or run `npx --prefix ~/.claude/handoff-runtime playwright install chromium`.');
}

export async function urlResponds(url, timeoutMs = 2000) {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    const r = await fetch(url, { signal: ctrl.signal, redirect: 'manual' });
    clearTimeout(t);
    return r.status < 500;
  } catch { return false; }
}

export const fileExists = (p) => fs.existsSync(p);
