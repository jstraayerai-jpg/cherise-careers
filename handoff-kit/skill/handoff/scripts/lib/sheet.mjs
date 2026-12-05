// `sheet`: VISUAL-OVERVIEW.jpg — a labelled contact sheet rendered with Playwright (no image
// libraries). Also pairs screenshots with the previous handoff's (before/after) and flags
// images that look blank.
import fs from 'node:fs';
import path from 'node:path';
import { currentPackage, exists, loadConfig, outputRoot, projectIdentity, readJSON } from './core.mjs';
import { launch, resolvePlaywright } from './browser.mjs';
import { loadManifest, saveManifest } from './capture.mjs';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const MAX_TILES = 24;

export function previousPackage(root, pkgDir) {
  const cands = [];
  const local = readJSON(path.join(root, '.handoff', 'state.local.json'));
  if (local?.lastPackage) cands.push(local.lastPackage);
  const dir = path.dirname(pkgDir);
  try {
    for (const d of fs.readdirSync(dir).sort().reverse()) cands.push(path.join(dir, d));
  } catch { /* ignore */ }
  return cands.find((d) => d !== pkgDir && exists(path.join(d, 'HANDOFF.md')) && exists(path.join(d, 'screenshots', 'manifest.json'))) || null;
}

function tileHTML(t, idx) {
  const badges = [];
  if (t.viewport) badges.push(`<b class="vp">${esc(t.viewport)}</b>`);
  if (t.kind === 'reused') badges.push('<b>reused</b>');
  if (t.kind === 'added') badges.push('<b>session</b>');
  if (t.kind === 'storyboard') badges.push(`<b>storyboard ${t.frames.length} frames</b>`);
  if (t.before) badges.push('<b class="cmp">before → after</b>');
  if (t.unchanged) badges.push('<b class="dim">unchanged since last handoff</b>');
  if (t.stable === false) badges.push('<b class="warn">canvas not settled</b>');
  if (t.framesIdentical) badges.push('<b class="warn">frames identical</b>');
  if (t.consoleErrors?.length) badges.push(`<b class="warn">${t.consoleErrors.length} console errors</b>`);
  if (!t.ok) badges.push('<b class="bad">capture failed</b>');
  if (t.issue && t.ok) badges.push('<b class="bad">known issue</b>');
  const imgs = t.kind === 'storyboard'
    ? t.frames.map((f, i) => `<figure><img data-file="${esc(f)}" src="/s/${encodeURIComponent(f)}"><figcaption>f${i + 1}</figcaption></figure>`).join('')
    : t.before
      ? `<figure><img src="/p/${encodeURIComponent(t.before)}"><figcaption>before</figcaption></figure><figure><img data-file="${esc(t.file)}" src="/s/${encodeURIComponent(t.file)}"><figcaption>after</figcaption></figure>`
      : `<figure><img data-file="${esc(t.file)}" src="/s/${encodeURIComponent(t.file)}"></figure>`;
  return `<section class="tile${t.issue || !t.ok ? ' issue' : ''}${t.kind === 'storyboard' ? ' wide' : ''}">
  <div class="imgs">${imgs}</div>
  <div class="label"><span class="n">${esc((t.file.match(/^(\d+)-/) || [])[1] || String(idx).padStart(2, '0'))}</span> ${esc(t.title)} ${badges.join(' ')}</div>
  ${t.caption || t.error ? `<div class="cap">${esc(t.error ? `Error: ${t.error}` : t.caption)}</div>` : ''}
  <div class="file">${esc(t.file)}</div>
</section>`;
}

function pageHTML({ identity, ev, tiles, part, parts, startIdx }) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
*{box-sizing:border-box} body{margin:0;padding:28px 32px 36px;width:1800px;background:#f4f3ef;color:#1d1d1b;font:15px/1.35 -apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
header{display:flex;justify-content:space-between;align-items:baseline;border-bottom:2px solid #1d1d1b;padding-bottom:12px;margin-bottom:20px}
h1{font-size:28px;margin:0} .meta{color:#555;font-size:15px;text-align:right}
main{display:flex;flex-wrap:wrap;gap:20px;align-items:flex-start}
.tile{background:#fff;border:1px solid #d8d6cf;border-radius:10px;padding:10px;max-width:1736px;width:min-content;min-width:330px}
.tile.issue{border:2px solid #c62828}
.imgs{display:flex;gap:8px;align-items:flex-start}
figure{margin:0;position:relative} figure img{display:block;height:360px;width:auto;max-width:580px;object-fit:contain;border-radius:4px;border:1px solid #e3e1da;background:#fafafa}
.wide figure img{height:300px;max-width:420px}
figcaption{position:absolute;top:6px;left:6px;background:#1d1d1bd0;color:#fff;font-size:12px;padding:1px 6px;border-radius:4px}
.label{margin-top:8px;font-weight:600;font-size:16px}
.n{display:inline-block;background:#1d1d1b;color:#fff;border-radius:4px;padding:0 6px;margin-right:4px;font-variant-numeric:tabular-nums}
b{font-weight:600;font-size:12px;background:#ebe9e2;border-radius:4px;padding:1px 6px;margin-left:2px;white-space:nowrap}
b.vp{background:#dde7f3} b.cmp{background:#e3f0dd} b.dim{color:#777} b.warn{background:#fff1cc} b.bad{background:#c62828;color:#fff}
.cap{margin-top:4px;color:#333;font-size:14px}
.file{margin-top:2px;color:#999;font-size:11px;font-family:ui-monospace,Menlo,monospace}
footer{margin-top:22px;color:#777;font-size:13px}
</style></head><body>
<header><h1>${esc(identity.name)} — visual overview${parts > 1 ? ` (${part}/${parts})` : ''}</h1>
<div class="meta">${esc(ev.level || '')} handoff · ${esc(new Date().toISOString().slice(0, 16).replace('T', ' '))} UTC<br>${esc(ev.git?.branch || '')} @ ${esc(ev.git?.head || '')}${identity.previewUrl ? ` · ${esc(identity.previewUrl)}` : ''}</div></header>
<main>${tiles.map((t, i) => tileHTML(t, startIdx + i)).join('\n')}</main>
<footer>${tiles.some((t) => t.kind === 'capture' || t.kind === 'storyboard') ? 'Captured from the running application by the handoff kit. ' : ''}${tiles.some((t) => t.kind === 'added' || t.kind === 'reused') ? 'Tiles marked "session" or "reused" were taken earlier (during the work or by tests) and added unchanged. ' : ''}Numbers are those in the screenshots/ file names.</footer>
</body></html>`;
}

export async function sheet(project, args) {
  const { root } = project;
  const cfg = loadConfig(root);
  const identity = projectIdentity(root, cfg);
  const pkgDir = currentPackage(root, args.pkg);
  const shotsDir = path.join(pkgDir, 'screenshots');
  const ev = readJSON(path.join(pkgDir, '_evidence', 'evidence.json'), {}) || {};
  const manifest = loadManifest(pkgDir);
  if (!manifest.items.length) { console.log('No screenshots in the package; nothing to assemble.'); return null; }

  // Before/after against the previous handoff package, when it is on this machine.
  const prev = args.compare === false ? null : previousPackage(root, pkgDir);
  const prevMap = new Map();
  if (prev) for (const it of loadManifest(prev).items) prevMap.set(it.key, it);
  for (const it of manifest.items) {
    delete it.before; delete it.unchanged;
    const p = prevMap.get(it.key);
    if (!p || it.kind !== 'capture' || !p.hash) continue;
    if (p.hash === it.hash) it.unchanged = true;
    else if (exists(path.join(prev, 'screenshots', p.file))) it.before = p.file;
  }

  const pw = resolvePlaywright(root);
  const browser = await launch(pw);
  const outputs = [];
  const blanks = new Set();
  try {
    const page = await browser.newPage({ viewport: { width: 1800, height: 1000 }, deviceScaleFactor: 1 });
    let html = '';
    await page.route('http://handoff.sheet/**', async (route) => {
      const u = new URL(route.request().url());
      const name = decodeURIComponent(u.pathname.slice(3));
      if (u.pathname === '/index.html') return route.fulfill({ body: html, contentType: 'text/html' });
      const file = u.pathname.startsWith('/p/') ? path.join(prev, 'screenshots', name) : path.join(shotsDir, name);
      return exists(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404, body: '' });
    });
    const items = manifest.items;
    const parts = Math.max(1, Math.ceil(items.length / MAX_TILES));
    for (let p = 0; p < parts; p++) {
      const tiles = items.slice(p * MAX_TILES, (p + 1) * MAX_TILES);
      html = pageHTML({ identity, ev, tiles, part: p + 1, parts, startIdx: p * MAX_TILES + 1 });
      await page.goto('http://handoff.sheet/index.html');
      await page.waitForFunction(() => [...document.images].every((i) => i.complete), null, { timeout: 30000 }).catch(() => {});
      // Blank detection: luminance spread of a 48x48 downscale.
      const flagged = await page.evaluate(() => {
        const out = [];
        const c = document.createElement('canvas'); c.width = 48; c.height = 48;
        const x = c.getContext('2d', { willReadFrequently: true });
        for (const img of document.querySelectorAll('img[data-file]')) {
          try {
            x.clearRect(0, 0, 48, 48); x.drawImage(img, 0, 0, 48, 48);
            const d = x.getImageData(0, 0, 48, 48).data;
            let sum = 0, sq = 0; const n = d.length / 4;
            for (let i = 0; i < d.length; i += 4) { const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; sum += l; sq += l * l; }
            const sd = Math.sqrt(Math.max(0, sq / n - (sum / n) ** 2));
            if (sd < 4) out.push(img.dataset.file);
          } catch { /* ignore */ }
        }
        return out;
      });
      flagged.forEach((f) => blanks.add(f));
      const name = parts > 1 && p > 0 ? `VISUAL-OVERVIEW-${p + 1}.jpg` : 'VISUAL-OVERVIEW.jpg';
      await page.screenshot({ path: path.join(pkgDir, name), type: 'jpeg', quality: 82, fullPage: true });
      outputs.push(name);
    }
  } finally {
    await browser.close();
  }
  for (const it of manifest.items) {
    const files = it.frames || [it.file];
    it.possiblyBlank = files.some((f) => blanks.has(f)) || undefined;
  }
  saveManifest(pkgDir, manifest);
  const lines = [`Contact sheet: ${outputs.map((o) => path.join(pkgDir, o)).join(', ')}`];
  if (prev) {
    const changed = manifest.items.filter((i) => i.before).length;
    const same = manifest.items.filter((i) => i.unchanged).length;
    lines.push(`Compared with previous package ${path.basename(prev)}: ${changed} changed, ${same} unchanged.`);
  }
  if (blanks.size) lines.push(`WARNING possibly blank: ${[...blanks].join(', ')}`);
  const failed = manifest.items.filter((i) => !i.ok);
  if (failed.length) lines.push(`WARNING failed captures: ${failed.map((f) => f.key).join(', ')}`);
  const errs = manifest.items.filter((i) => i.consoleErrors?.length);
  if (errs.length) lines.push(`Console errors on: ${errs.map((i) => i.key).join(', ')}`);
  console.log(lines.join('\n'));
  return outputs;
}

export { outputRoot };
