// `capture`: screenshots of the running application, driven by .handoff/config.json.
// Deterministic: fixed viewports, reduced motion, explicit waits, stability checks for canvases.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { asList, currentPackage, exists, loadConfig, readJSON, sha1, writeJSON } from './core.mjs';
import { launch, resolvePlaywright, urlResponds } from './browser.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function loadManifest(pkgDir) {
  return readJSON(path.join(pkgDir, 'screenshots', 'manifest.json'), { items: [] }) || { items: [] };
}
export function saveManifest(pkgDir, m) {
  m.items.sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || a.file.localeCompare(b.file));
  writeJSON(path.join(pkgDir, 'screenshots', 'manifest.json'), m);
}
function upsert(m, item) {
  const i = m.items.findIndex((x) => x.key === item.key);
  if (i > -1) {
    const old = m.items[i];
    if (old.file !== item.file) { try { fs.unlinkSync(path.join(m.dir, old.file)); } catch { /* ignore */ } }
    m.items[i] = item;
  } else m.items.push(item);
}

async function startServer(serve, root) {
  const child = spawn(serve.command, {
    cwd: path.resolve(root, serve.cwd || '.'),
    shell: true,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, BROWSER: 'none', ...(serve.env || {}) },
  });
  let output = '';
  child.stdout.on('data', (d) => { output += d; });
  child.stderr.on('data', (d) => { output += d; });
  const deadline = Date.now() + (serve.readyTimeoutSec || 90) * 1000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Server exited early (${child.exitCode}):\n${output.slice(-1500)}`);
    if (await urlResponds(serve.url)) return child;
    await sleep(500);
  }
  stopServer(child);
  throw new Error(`Server did not answer at ${serve.url} within ${serve.readyTimeoutSec || 90}s:\n${output.slice(-1500)}`);
}
function stopServer(child) {
  if (!child) return;
  try { process.kill(-child.pid, 'SIGTERM'); } catch { /* ignore */ }
}

// On touch-emulated devices a click is performed as a tap, like a finger would.
async function runAction(page, a, touch = false) {
  if (a.click) {
    const loc = page.locator(a.click).first();
    if (touch) await loc.tap({ timeout: a.timeoutMs || 10000 });
    else await loc.click({ timeout: a.timeoutMs || 10000 });
  } else if (a.tap) await page.locator(a.tap).first().tap({ timeout: a.timeoutMs || 10000 });
  else if (a.dblclick) await page.locator(a.dblclick).first().dblclick();
  else if (a.hover) await page.locator(a.hover).first().hover();
  else if (a.fill) await page.locator(a.fill[0]).first().fill(a.fill[1]);
  else if (a.type) await page.locator(a.type[0]).first().pressSequentially(a.type[1], { delay: 20 });
  else if (a.press) await page.keyboard.press(a.press);
  else if (a.scroll !== undefined) await page.evaluate((y) => window.scrollTo(0, y), a.scroll);
  else if (a.scrollTo) await page.locator(a.scrollTo).first().scrollIntoViewIfNeeded();
  else if (a.waitFor) await page.locator(a.waitFor).first().waitFor({ timeout: a.timeoutMs || 15000 });
  else if (a.waitForFunction) await page.waitForFunction(a.waitForFunction, null, { timeout: a.timeoutMs || 15000 });
  else if (a.eval) await page.evaluate(a.eval);
  else if (a.wait) await sleep(a.wait);
  else if (a.mouse) await page.mouse[a.mouse.action || 'move'](...(a.mouse.args || []));
  else if (a.drag) {
    const [x1, y1, x2, y2] = a.drag;
    await page.mouse.move(x1, y1); await page.mouse.down();
    await page.mouse.move(x2, y2, { steps: 12 }); await page.mouse.up();
  } else if (a.clearStorage) await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  else throw new Error(`Unknown action ${JSON.stringify(a)}`);
}

// Wait until consecutive screenshots of `selector` are identical (3D scenes, maps, charts).
async function waitCanvasStable(page, opt) {
  const o = opt === true ? {} : opt;
  const loc = page.locator(o.selector || 'canvas').first();
  await loc.waitFor({ timeout: o.timeoutMs || 20000 }).catch(() => {});
  const deadline = Date.now() + (o.timeoutMs || 20000);
  let prev = null;
  let same = 0;
  while (Date.now() < deadline) {
    const buf = await loc.screenshot({ animations: 'allow' }).catch(() => null);
    const h = buf ? sha1(buf.toString('base64')) : null;
    if (h && h === prev) { same++; if (same >= (o.stableFrames || 2)) return true; } else same = 0;
    prev = h;
    await sleep(o.intervalMs || 300);
  }
  return false;
}

export async function capture(project, args) {
  const { root } = project;
  const cfg = loadConfig(root);
  const cap = cfg.capture || {};
  const pkgDir = currentPackage(root, args.pkg);
  const shotsDir = path.join(pkgDir, 'screenshots');
  fs.mkdirSync(shotsDir, { recursive: true });
  const manifest = loadManifest(pkgDir);
  manifest.dir = shotsDir;
  const report = [];
  const wanted = asList(args.states).flatMap((s) => s.split(',')).filter(Boolean);
  const wantedViewports = asList(args.viewports).flatMap((s) => s.split(',')).filter(Boolean);
  const states = (cap.states || []).filter((s) => !wanted.length || wanted.includes(s.id));
  // Added and reused images sort after the configured states.
  const nextOrder = () => Math.max(1000, manifest.items.reduce((n, i) => Math.max(n, i.order || 0), 0) + 1);

  // 1. Added screenshots (taken earlier in the session): --add file::caption
  for (const spec of asList(args.add)) {
    const [file, caption = ''] = String(spec).split('::');
    const abs = path.resolve(file);
    if (!exists(abs)) { report.push(`skip --add ${file}: not found`); continue; }
    const buf = fs.readFileSync(abs);
    const hash = sha1(buf.toString('base64'));
    if (manifest.items.some((i) => i.hash === hash)) { report.push(`skip --add ${file}: duplicate`); continue; }
    const order = nextOrder();
    const name = `${order - 999 + 90}-added-${path.basename(abs).replace(/[^\w.-]/g, '_')}`;
    fs.copyFileSync(abs, path.join(shotsDir, name));
    // "--add file::Title — caption": text before an em dash is the title, the rest the caption.
    const [title, ...rest] = caption.split(' — ');
    upsert(manifest, { key: `added:${hash}`, order, file: name, id: path.parse(abs).name, title: title || path.parse(abs).name, caption: rest.join(' — '), kind: 'added', hash, ok: true });
    report.push(`added ${name}`);
  }

  // 2. Reused screenshots from test runs (listed in evidence.json)
  if (args.reuse) {
    const ev = readJSON(path.join(pkgDir, '_evidence', 'evidence.json'), {});
    for (const rel of ev.screenshotCandidates || []) {
      const abs = path.join(root, rel);
      const buf = fs.readFileSync(abs);
      const hash = sha1(buf.toString('base64'));
      if (manifest.items.some((i) => i.hash === hash)) continue;
      const order = nextOrder();
      const name = `${order - 999 + 90}-reused-${path.basename(rel).replace(/[^\w.-]/g, '_')}`;
      fs.copyFileSync(abs, path.join(shotsDir, name));
      upsert(manifest, { key: `reused:${rel}`, order, file: name, id: path.parse(rel).name, title: path.parse(rel).name.replace(/[-_]+/g, ' '), caption: `Reused from ${rel}`, kind: 'reused', hash, ok: true });
      report.push(`reused ${rel}`);
    }
  }

  // 3. Live capture of configured states
  if (states.length && args.live !== false) {
    const baseUrl = (typeof args.url === 'string' && args.url) || cap.baseUrl || cfg.previewUrl;
    if (!baseUrl) throw new Error('No base URL: set capture.baseUrl or previewUrl in .handoff/config.json, or pass --url.');
    let server = null;
    if (!(await urlResponds(baseUrl))) {
      if (!cap.serve?.command || args.serve === false) throw new Error(`${baseUrl} is not responding and no capture.serve.command is configured.`);
      report.push(`starting: ${cap.serve.command}`);
      server = await startServer({ ...cap.serve, url: cap.serve.url || baseUrl }, root);
    }
    const pw = resolvePlaywright(root);
    const browser = await launch(pw);
    const defaults = { viewports: ['desktop', 'mobile'], waitMs: 400, reducedMotion: true, fullPage: false, ...(cap.defaults || {}) };
    const vpDefs = cap.viewports || { desktop: { width: 1440, height: 900 }, mobile: { device: 'iPhone 13', deviceScaleFactor: 2 } };
    const usedVps = [...new Set(states.flatMap((s) => s.viewports || defaults.viewports))].filter((v) => !wantedViewports.length || wantedViewports.includes(v));
    try {
      for (const vp of usedVps) {
        const def = vpDefs[vp];
        if (!def) { report.push(`unknown viewport ${vp}`); continue; }
        const device = def.device ? { ...pw.devices[def.device] } : {};
        if (def.device && !pw.devices[def.device]) report.push(`unknown device "${def.device}", using width/height`);
        const ctxOpts = {
          ...device,
          ...(def.width ? { viewport: { width: def.width, height: def.height || 900 } } : {}),
          deviceScaleFactor: def.deviceScaleFactor || device.deviceScaleFactor || 1,
          reducedMotion: defaults.reducedMotion ? 'reduce' : 'no-preference',
          colorScheme: def.colorScheme || cap.colorScheme || 'light',
          locale: cap.locale || 'en-GB',
          timezoneId: cap.timezone || 'UTC',
        };
        const touch = Boolean(ctxOpts.hasTouch);
        const context = await browser.newContext(ctxOpts);
        if (cap.initScript) await context.addInitScript(cap.initScript);
        let page = await context.newPage();
        const vpStates = states.filter((s) => (s.viewports || defaults.viewports).includes(vp));
        for (const s of vpStates) {
          const order = cap.states.indexOf(s) + 1;
          const base = `${String(order).padStart(2, '0')}-${s.id}-${vp}`;
          const consoleErrors = [];
          const onConsole = (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 200)); };
          const onPageError = (e) => consoleErrors.push(`pageerror: ${String(e.message).slice(0, 200)}`);
          page.on('console', onConsole);
          page.on('pageerror', onPageError);
          const item = { key: `state:${s.id}:${vp}`, order: order * 10 + usedVps.indexOf(vp), id: s.id, title: s.title || s.id, caption: s.caption || '', viewport: vp, kind: 'capture', issue: Boolean(s.issue), ok: true };
          try {
            if (s.fresh) { await page.close(); page = await context.newPage(); page.on('console', onConsole); page.on('pageerror', onPageError); }
            if (s.path !== undefined || s.url) {
              const target = s.url || new URL(s.path, baseUrl).toString();
              item.url = target;
              await page.goto(target, { waitUntil: s.waitUntil || 'load', timeout: 45000 });
              if (s.reload) await page.reload({ waitUntil: 'load' });
            }
            for (const a of asList(s.actions)) await runAction(page, a, touch);
            await page.evaluate(() => document.fonts?.ready).catch(() => {});
            const w = s.wait || {};
            if (w.selector) await page.locator(w.selector).first().waitFor({ timeout: w.timeoutMs || 15000 });
            if (w.function) await page.waitForFunction(w.function, null, { timeout: w.timeoutMs || 20000 });
            if (w.networkIdle) await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
            if (w.canvasStable) item.stable = await waitCanvasStable(page, w.canvasStable);
            await sleep(w.ms ?? s.waitMs ?? defaults.waitMs);
            const shotOpts = { fullPage: s.fullPage ?? defaults.fullPage, animations: s.storyboard || w.canvasStable ? 'allow' : 'disabled' };
            if (s.clip) shotOpts.clip = s.clip;
            if (s.storyboard) {
              const n = s.storyboard.frames || 6;
              const frames = [];
              const hashes = new Set();
              for (let k = 1; k <= n; k++) {
                const file = `${base}-f${k}.png`;
                const target = s.selector ? page.locator(s.selector).first() : page;
                const buf = await target.screenshot({ ...shotOpts, fullPage: false, path: path.join(shotsDir, file) });
                hashes.add(sha1(buf.toString('base64')));
                frames.push(file);
                if (k < n) {
                  for (const a of asList(s.storyboard.between)) await runAction(page, a, touch);
                  await sleep(s.storyboard.intervalMs || 250);
                }
              }
              const framesIdentical = n > 1 && hashes.size === 1;
              upsert(manifest, { ...item, file: frames[0], frames, kind: 'storyboard', consoleErrors, hash: [...hashes].join(','), framesIdentical });
              report.push(`storyboard ${base} (${n} frames${framesIdentical ? ' — WARNING all frames identical: the interaction may not have registered' : ''})`);
            } else {
              const file = `${base}.png`;
              const target = s.selector ? page.locator(s.selector).first() : page;
              const buf = await target.screenshot({ ...shotOpts, path: path.join(shotsDir, file) });
              upsert(manifest, { ...item, file, consoleErrors, hash: sha1(buf.toString('base64')) });
              report.push(`captured ${file}${item.stable === false ? ' (canvas never settled)' : ''}${consoleErrors.length ? ` (${consoleErrors.length} console errors)` : ''}`);
            }
          } catch (e) {
            const file = `${base}-ERROR.png`;
            await page.screenshot({ path: path.join(shotsDir, file) }).catch(() => {});
            upsert(manifest, { ...item, file, ok: false, issue: true, error: String(e.message).split('\n')[0].slice(0, 300), consoleErrors });
            report.push(`FAILED ${base}: ${String(e.message).split('\n')[0]}`);
          } finally {
            page.off('console', onConsole);
            page.off('pageerror', onPageError);
          }
        }
        await context.close();
      }
    } finally {
      await browser.close();
      stopServer(server);
    }
  }
  delete manifest.dir;
  saveManifest(pkgDir, manifest);
  console.log(report.join('\n') || 'Nothing captured (no states configured and nothing added).');
  console.log(`Manifest: ${path.join(shotsDir, 'manifest.json')} (${manifest.items.length} items)`);
  return manifest;
}
