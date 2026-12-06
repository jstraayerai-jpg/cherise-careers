#!/usr/bin/env node
// End-to-end self-test of the handoff kit in a throwaway git repository:
// static site served by python3, a canvas that settles and one that never does (3D stand-in),
// a storyboard, redaction, structure checks, and hook behaviour.
//   node handoff-kit/test/selftest.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const H = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'skill', 'handoff', 'scripts', 'handoff.mjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'handoff-selftest-'));
const repo = path.join(tmp, 'demo');
const icloud = path.join(tmp, 'iCloud Drive'); // stands in for the real iCloud Drive: the test never touches it
fs.mkdirSync(icloud);
const env = { ...process.env, HANDOFF_OUT: path.join(tmp, 'out'), HANDOFF_STATE_DIR: path.join(tmp, 'state'), HANDOFF_ICLOUD_ROOT: icloud, CLAUDE_CODE_REMOTE: '', CLAUDE_CODE_SESSION_ID: '', HANDOFF_AUTO: '' };
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); if (!cond) failures++; };
const run = (args, opts = {}) => spawnSync('node', [H, ...args], { cwd: repo, env: { ...env, ...(opts.env || {}) }, encoding: 'utf8', input: opts.input });
const sh = (cmd) => spawnSync(cmd, { cwd: repo, shell: true, encoding: 'utf8' });

fs.mkdirSync(repo, { recursive: true });
sh('git init -q && git config user.email t@t && git config user.name t && git checkout -q -b main');
fs.writeFileSync(path.join(repo, 'index.html'), `<!doctype html><title>Demo</title><body style="font:20px sans-serif">
<h1>Orbit demo</h1><button id="b" onclick="document.body.dataset.n=(+document.body.dataset.n||0)+1;out.textContent='clicked '+document.body.dataset.n">Tap</button><p id="out">ready</p>
<canvas id="settle" width="300" height="200"></canvas><canvas id="spin" width="300" height="200"></canvas>
<script>
const t0=performance.now();
function draw(id,a){const c=document.getElementById(id).getContext('2d');c.fillStyle='#123';c.fillRect(0,0,300,200);c.save();c.translate(150,100);c.rotate(a);c.fillStyle='#e85';c.fillRect(-50,-50,100,100);c.restore();}
(function loop(){const t=performance.now()-t0;draw('settle',Math.min(t,1200)/600);draw('spin',t/300);window.__READY__=t>200;requestAnimationFrame(loop);})();
</script></body>`);
sh('git add -A && git commit -qm "demo"');

// init + config
let r = run(['init', '--name', 'Orbit Demo', '--purpose', 'Self-test fixture']);
ok(r.status === 0 && fs.existsSync(path.join(repo, '.handoff', 'config.json')), 'init creates .handoff/config.json');
const cfgPath = path.join(repo, '.handoff', 'config.json');
const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
ok(/http\.server/.test(cfg.capture.serve?.command || ''), 'static site detected: python http.server');
cfg.capture.defaults.viewports = ['desktop'];
cfg.capture.states = [
  { id: 'settled', title: 'Settling canvas', path: '/', selector: '#settle', wait: { function: 'window.__READY__', canvasStable: { selector: '#settle', timeoutMs: 6000 } } },
  { id: 'spinning', title: 'Never-settling canvas', path: '/', selector: '#spin', wait: { canvasStable: { selector: '#spin', timeoutMs: 1500 } } },
  { id: 'clicks', title: 'Click storyboard', path: '/', storyboard: { frames: 3, intervalMs: 50, between: [{ click: '#b' }] } },
  { id: 'broken', title: 'Missing element', path: '/', actions: [{ waitFor: '#does-not-exist', timeoutMs: 800 }] },
];
fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));

// first handoff
sh("printf 'API_TOKEN=selftest-env-secret-42\\n' > .env && echo .env > .gitignore && git add .gitignore && git commit -qm ignore");
r = run(['collect']);
ok(r.status === 0 && /Recommended level: standard/.test(r.stdout), 'collect: first handoff recommends standard');
r = run(['capture']);
ok(r.status === 0, `capture runs (${(r.stderr || '').trim().split('\n')[0] || 'ok'})`);
const pkg = r.stdout.match(/Manifest: (.*)\/screenshots\/manifest\.json/)?.[1];
const man = JSON.parse(fs.readFileSync(path.join(pkg, 'screenshots', 'manifest.json'), 'utf8'));
const byId = Object.fromEntries(man.items.map((i) => [i.id, i]));
ok(byId.settled?.stable === true, 'canvasStable: settling canvas detected as stable');
ok(byId.spinning?.stable === false, 'canvasStable: animated canvas reported as not settled');
ok(byId.clicks?.frames?.length === 3 && !byId.clicks.framesIdentical, 'storyboard: 3 distinct frames');
ok(byId.broken && byId.broken.ok === false, 'failed state recorded, run continues');
r = run(['sheet']);
ok(r.status === 0 && fs.existsSync(path.join(pkg, 'VISUAL-OVERVIEW.jpg')), 'sheet: VISUAL-OVERVIEW.jpg written');
fs.writeFileSync(path.join(pkg, 'HANDOFF.md'), `# Orbit Demo — Standard handoff\n\n## 1. Project identity\nx\n## 2. Original intent\nx\n## 3. Current state\nx\n## 4. Changes\nx\n## 5. Decisions and rationale\nx\n## 6. Visual evidence\n![o](VISUAL-OVERVIEW.jpg) ![s](screenshots/01-settled-desktop.png) ![bad](screenshots/nope.png)\n## 7. Interaction walkthrough\nx\n## 8. Verification\nsecret selftest-env-secret-42 and password: hunter2hunter2\n## 9. Limitations\nx\n## 10. Strategic review\nx\n`);
r = run(['finalize', '--summary', 'self-test', '--no-clipboard']);
const text = fs.readFileSync(path.join(pkg, 'HANDOFF.md'), 'utf8');
ok(r.status === 0 && !text.includes('selftest-env-secret-42') && !text.includes('hunter2hunter2'), 'finalize redacts .env value and assigned password');
ok(/Broken image links: screenshots\/nope\.png/.test(r.stdout), 'finalize flags broken image links');
ok(/captures failed/.test(r.stdout), 'finalize warns about failed captures');
ok(fs.existsSync(path.join(pkg, 'CHATGPT-MESSAGE.md')), 'CHATGPT-MESSAGE.md written');
ok(JSON.parse(fs.readFileSync(path.join(repo, '.handoff', 'state.json'), 'utf8')).lastHandoff?.level === 'standard', 'state.json records the handoff');
sh('git add -A && git commit -qm "handoff state"');

// iCloud Drive ZIP (in a stand-in folder): made at finalize, verified, privacy-gated
const zipDir = path.join(icloud, 'AI Handoffs', 'Orbit Demo');
const zips = () => (fs.existsSync(zipDir) ? fs.readdirSync(zipDir).filter((f) => f.endsWith('.zip')) : []);
const names = (zip) => spawnSync('python3', ['-c', 'import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;print("\\n".join(z.namelist()))', zip], { encoding: 'utf8' }).stdout.trim().split('\n');
const today = ((d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`)(new Date());
ok(zips().length === 1 && /^Orbit-Demo_self-test_\d{4}-\d{2}-\d{2}\.zip$/.test(zips()[0]), `finalize: one ZIP in iCloud Drive/AI Handoffs/Orbit Demo (${zips()[0]})`);
ok(/verified on this Mac/.test(r.stdout) && /iCloud sync: NOT confirmed/.test(r.stdout), 'finalize: reports the verified copy and does not claim it synced');
let inZip = names(path.join(zipDir, zips()[0]));
ok(inZip.includes('HANDOFF.md') && inZip.includes('screenshots/01-settled-desktop.png') && !inZip.some((n) => n.startsWith('_evidence')), 'ZIP: opens cleanly, holds the handoff and screenshots, leaves _evidence out');
ok(fs.existsSync(path.join(pkg, 'HANDOFF.md')) && fs.existsSync(path.join(pkg, '_evidence')), 'original package stays in its own folder');
r = run(['finalize', '--summary', 'self-test', '--milestone', 'Step 3 Spatial Check', '--no-clipboard']);
ok(zips().length === 1 && zips()[0] === `Orbit-Demo_Step-3-Spatial-Check_${pkg.match(/(\d{4}-\d{2}-\d{2})_\d{4}-/)[1]}.zip`, `re-finalize replaces its own ZIP; name has project, milestone, date (${zips()[0]})`);
fs.appendFileSync(path.join(pkg, 'HANDOFF.md'), '\nContact: jane.roe@customer-mail.org\n');
r = run(['finalize', '--summary', 'self-test', '--milestone', 'Personal', '--no-clipboard']);
ok(/iCloud copy: HELD/.test(r.stdout) && zips().length === 1 && !zips()[0].includes('Personal'), 'personal-data warning holds the iCloud copy');
r = run(['finalize', '--summary', 'self-test', '--milestone', 'Step 3 Spatial Check', '--no-clipboard', '--no-icloud']);
ok(!/iCloud/.test(r.stdout), '--no-icloud skips the copy');
// an existing ZIP: copied and verified; a private one is refused
const mk = (file, entries) => spawnSync('python3', ['-c', 'import sys,json,zipfile\nz=zipfile.ZipFile(sys.argv[1],"w",zipfile.ZIP_DEFLATED)\nfor k,v in json.loads(sys.argv[2]).items(): z.writestr(k,v)\nz.close()', file, JSON.stringify(entries)]);
const ext = path.join(tmp, 'drive', 'Quinta Lab', 'handoffs');
fs.mkdirSync(ext, { recursive: true });
const good = path.join(ext, 'quinta-lab-step3-handoff.zip');
mk(good, { 'HANDOFF.md': '# Quinta Lab\n', 'screenshots/01.png': 'png' });
const before = fs.readFileSync(good);
r = run(['icloud', '--find', 'quinta step3', '--in', path.join(tmp, 'drive'), '--project', 'Quinta Lab', '--milestone', 'Step 3 Spatial Reconciliation', '--date', '2026-12-06']);
const qz = path.join(icloud, 'AI Handoffs', 'Quinta Lab', 'Quinta-Lab_Step-3-Spatial-Reconciliation_2026-12-06.zip');
ok(r.status === 0 && fs.existsSync(qz) && fs.readFileSync(qz).equals(before) && fs.readFileSync(good).equals(before), 'icloud --find: existing ZIP copied byte-for-byte into its project folder, original untouched');
r = run(['icloud', good, '--project', 'Quinta Lab', '--milestone', 'Step 3 Spatial Reconciliation', '--date', '2026-12-06']);
ok(/identical copy already there/.test(r.stdout) && fs.readdirSync(path.dirname(qz)).length === 1, 'icloud: copying the same ZIP again adds nothing');
const bad = path.join(ext, 'whole-project.zip');
mk(bad, { 'HANDOFF.md': 'x', '.env': 'API_TOKEN=abcdefgh12345678', '.git/config': '[core]', 'footage/site-walk.mp4': 'video', 'notes.md': 'token ghp_' + 'a1B2c3D4e5'.repeat(4) });
r = run(['icloud', bad, '--project', 'Quinta Lab', '--milestone', 'Everything']);
ok(r.status === 1 && /secret or credential files/.test(r.stdout) && /repository/.test(r.stdout) && /raw media/.test(r.stdout) && fs.readdirSync(path.dirname(qz)).length === 1, 'icloud: a ZIP with secrets, a repository and raw media is refused');
const leak = path.join(ext, 'leaky-handoff.zip');
mk(leak, { 'HANDOFF.md': 'key sk-ant-' + 'x9Y8z7W6'.repeat(4) });
r = run(['icloud', leak, '--project', 'Quinta Lab', '--privacy-reviewed']);
ok(r.status === 1 && /secrets in HANDOFF\.md: Anthropic key/.test(r.stdout), 'icloud: a key inside a document is refused, and --privacy-reviewed does not override it');
r = run(['icloud', '--check', qz]);
ok(r.status === 0 && /iCloud sync: NOT confirmed/.test(r.stdout), 'icloud --check: no sync claim without confirmation from macOS');

// hooks
const hook = (sid, extra = {}) => run(['hook-stop'], { input: JSON.stringify({ session_id: sid, cwd: repo, ...extra }) }).stdout.trim();
run(['hook-session-start'], { input: JSON.stringify({ session_id: 's1', cwd: repo }) });
ok(hook('s1') === '', 'hook: no change → silent');
for (let i = 0; i < 5; i++) fs.writeFileSync(path.join(repo, `mod${i}.js`), 'x\n'.repeat(40));
const out = hook('s1');
ok(/"decision":"block"/.test(out), 'hook: meaningful change → asks for a handoff');
ok(hook('s1') === '', 'hook: same change set → asks only once');
ok(hook('s1', { stop_hook_active: true }) === '', 'hook: stop_hook_active → never recurses');
ok(hook('s2') === '', 'hook: new session without baseline → silent (baseline recorded)');
r = run(['status']);
ok(/"files": 5/.test(r.stdout), 'status: counts changes since the last handoff');

console.log(`\n${failures ? `${failures} FAILED` : 'All checks passed'} — fixture in ${tmp}`);
process.exit(failures ? 1 : 0);
