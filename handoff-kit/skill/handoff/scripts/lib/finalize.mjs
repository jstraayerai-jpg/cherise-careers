// `finalize`: privacy scan and redaction, structure checks, ChatGPT message, appendix,
// state update, LATEST copy, iCloud ZIP and clipboard. `copy`: clipboard helper.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  LEVELS, currentPackage, currentPointerPath, exists, git, isMac, isRemote, loadConfig, loadState,
  globalConfig, outputRoot, projectIdentity, readJSON, saveState, snapshotWorktree, writeJSON,
} from './core.mjs';
import { loadManifest } from './capture.mjs';
import { publishPackage } from './icloud.mjs';

const PATTERNS = [
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g],
  ['Anthropic key', /\bsk-ant-[A-Za-z0-9_-]{20,}/g],
  ['OpenAI-style key', /\bsk-(?:proj-)?[A-Za-z0-9_-]{24,}/g],
  ['GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})/g],
  ['AWS access key', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/g],
  ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/g],
  ['Stripe key', /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}/g],
  ['JWT', /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g],
  ['credentials in URL', /(?<=\/\/)[^\s/:@]+:[^\s/@]+(?=@)/g],
];
const ASSIGNED = /\b(api[_-]?key|secret|password|passwd|access[_-]?token|auth[_-]?token|client[_-]?secret|service[_-]?role[_-]?key)\b(\s*[:=]\s*["']?)([^\s"'`,;]{8,})/gi;

function envValues(dirs) {
  const values = new Set();
  for (const dir of dirs) {
    let names = [];
    try { names = fs.readdirSync(dir).filter((n) => /^\.env(\..+)?$/.test(n) && !/\.(example|sample|template|dist)$/.test(n)); } catch { /* ignore */ }
    for (const n of names) {
      for (const line of fs.readFileSync(path.join(dir, n), 'utf8').split('\n')) {
        const m = line.match(/^\s*(?:export\s+)?[A-Za-z_][A-Za-z0-9_]*\s*=\s*["']?(.*?)["']?\s*$/);
        const v = m?.[1];
        if (v && v.length >= 8 && !/^(true|false|null|development|production|localhost|https?:\/\/(localhost|127\.0\.0\.1)[^\s]*)$/i.test(v)) values.add(v);
      }
    }
  }
  return [...values];
}

// `found` lists everything redacted; `soft` is the subset matched only by the name=value heuristic.
export function scrub(text, secrets) {
  const found = [];
  const soft = [];
  let out = text;
  for (const v of secrets) {
    if (out.includes(v)) { found.push('value from a .env file'); out = out.split(v).join('[REDACTED]'); }
  }
  for (const [label, re] of PATTERNS) {
    out = out.replace(re, () => { found.push(label); return '[REDACTED]'; });
  }
  out = out.replace(ASSIGNED, (m, k, sep, v) => {
    if (/^\[REDACTED\]$|^(process\.env|import\.meta\.env|\$\{|<|your[-_])/i.test(v)) return m;
    found.push(`${k} value`);
    soft.push(`${k} value`);
    return `${k}${sep}[REDACTED]`;
  });
  return { text: out, found, soft };
}

const SECTIONS = {
  identity: /project identity|^#+\s*1[.)]/im,
  intent: /original intent|intent/i,
  state: /current state/i,
  changes: /changes|what changed/i,
  decisions: /decisions/i,
  visual: /visual evidence|visuals|screenshots/i,
  walkthrough: /interaction|walkthrough|user journey/i,
  verification: /verification|tested/i,
  limitations: /limitations|known (problems|issues)/i,
  strategic: /strategic review|open questions|next steps/i,
};
const REQUIRED = {
  quick: ['changes', 'verification', 'strategic'],
  standard: Object.keys(SECTIONS),
  deep: Object.keys(SECTIONS),
  visual: ['identity', 'visual', 'walkthrough', 'strategic'],
};

function wordCount(md) {
  return md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_`|-]/g, ' ')
    .split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w)).length;
}

export function chatgptMessage({ identity, level, date, attachments, shots }) {
  const L = LEVELS[level]?.label || level;
  const head = `Strategic handoff from Claude Code — ${identity.name} · ${L} · ${date}`;
  const att = `Attached: ${attachments.join(', ')}${shots ? ` (${shots} screenshots)` : ''}. If HANDOFF.md isn't attached, it is pasted below this message.`;
  const role = "You're my strategist and independent evaluator. Claude Code is the builder and this is its own account of the work, so treat its claims as claims: lean on the screenshots and the Verification section, and call out anything unverified, inconsistent or missing.";
  const asks = {
    quick: ['Sanity-check this change against where the project is heading.', 'Flag anything I should redirect now. Keep it brief.'],
    visual: ['Critique the visuals: what works, what does not, what a first-time user would struggle with.', 'Compare against the original intent (section 2) — is the look and feel on target?', 'Give me prioritised visual changes, written as instructions I can paste back to Claude Code.'],
    standard: ['Judge the work against the original intent (section 2): what is strong, what is off-target, what is missing?', 'Challenge the key decisions (section 5). Would you have chosen differently, and why?', 'Review the screenshots as a first-time user would.', 'Answer or sharpen the open questions in section 10, and tell me which decisions are mine to make.', 'Give me prioritised next steps, written as instructions I can paste back to Claude Code.'],
    deep: ['Judge the work against the original intent (section 2) and the stated constraints.', 'Stress-test the architecture and the key decisions (section 5): risks, alternatives, what will be expensive to change later.', 'Review the screenshots as a first-time user would.', 'Separate what is verified from what is claimed; list what you would want proven before going further.', 'Answer or sharpen the open questions in section 10, and tell me which decisions are mine to make.', 'Give me a prioritised plan for the next phase, written as instructions I can paste back to Claude Code.'],
  }[level] || [];
  return `${head}\n\n${att}\n\n${role}\n\nPlease:\n${asks.map((a, i) => `${i + 1}. ${a}`).join('\n')}\n`;
}

export function copyToClipboard(text) {
  const tries = isMac ? [['pbcopy', []]] : [['wl-copy', []], ['xclip', ['-selection', 'clipboard']], ['xsel', ['--clipboard', '--input']]];
  for (const [cmd, a] of tries) {
    const r = spawnSync(cmd, a, { input: text });
    if (r.status === 0) return cmd;
  }
  return null;
}
function copyImageMac(file) {
  const kind = /\.png$/i.test(file) ? 'PNG picture' : 'JPEG picture';
  const r = spawnSync('osascript', ['-e', `set the clipboard to (read (POSIX file "${file.replace(/"/g, '\\"')}") as ${kind})`]);
  return r.status === 0;
}

export function finalize(project, args) {
  const { root, gitRoot } = project;
  const cfg = loadConfig(root);
  const identity = projectIdentity(root, cfg);
  // Re-running finalize after fixing a warning: the pointer is gone, so use the last package.
  const last = readJSON(path.join(root, '.handoff', 'state.local.json'))?.lastPackage;
  let pkgDir = !args.pkg && !exists(currentPointerPath(root)) && last && exists(last) ? last : currentPackage(root, args.pkg);
  const ev = readJSON(path.join(pkgDir, '_evidence', 'evidence.json'), {}) || {};
  const warnings = [];
  const notes = [];

  // Level and folder name
  const curLevel = (pkgDir.match(/-(quick|standard|deep|visual)$/) || [])[1] || ev.level || 'standard';
  const level = typeof args.level === 'string' ? args.level : curLevel;
  if (!LEVELS[level]) throw new Error(`Unknown level ${level}`);
  if (level !== curLevel) {
    const renamed = pkgDir.replace(/-(quick|standard|deep|visual)$/, '') + `-${level}`;
    fs.renameSync(pkgDir, renamed);
    pkgDir = renamed;
    writeJSON(currentPointerPath(root), { ...(readJSON(currentPointerPath(root)) || {}), dir: pkgDir, level });
  }
  const handoffPath = path.join(pkgDir, 'HANDOFF.md');
  if (!exists(handoffPath)) throw new Error(`Write ${handoffPath} first.`);

  // Technical appendix for deep handoffs
  const appendix = path.join(pkgDir, 'TECHNICAL-APPENDIX.md');
  if (level === 'deep' && !exists(appendix) && exists(path.join(pkgDir, '_evidence', 'evidence.md'))) {
    fs.writeFileSync(appendix, `# Technical appendix — ${identity.name}\n\n_Generated from deterministic evidence (git, file metadata, checks). Not model-written._\n\n` +
      fs.readFileSync(path.join(pkgDir, '_evidence', 'evidence.md'), 'utf8').replace(/^# .*\n/, ''));
    notes.push('Generated TECHNICAL-APPENDIX.md from evidence.');
  }

  // ChatGPT message
  const manifest = loadManifest(pkgDir);
  const sheets = fs.readdirSync(pkgDir).filter((f) => /^VISUAL-OVERVIEW.*\.jpg$/.test(f)).sort();
  const shots = manifest.items.reduce((n, i) => n + (i.frames?.length || 1), 0);
  const msgPath = path.join(pkgDir, 'CHATGPT-MESSAGE.md');
  if (!exists(msgPath) || args['rewrite-message']) {
    const attachments = ['HANDOFF.md', ...sheets, ...(exists(appendix) ? ['TECHNICAL-APPENDIX.md'] : [])];
    fs.writeFileSync(msgPath, chatgptMessage({ identity, level, date: new Date().toISOString().slice(0, 10), attachments, shots }));
  }

  // Privacy scan + redaction of every text file in the package
  const secrets = envValues([root, gitRoot].filter(Boolean));
  const textFiles = fs.readdirSync(pkgDir).filter((f) => /\.(md|txt)$/i.test(f)).map((f) => path.join(pkgDir, f));
  let redactions = 0;
  for (const f of textFiles) {
    const { text, found } = scrub(fs.readFileSync(f, 'utf8'), secrets);
    if (found.length) { fs.writeFileSync(f, text); redactions += found.length; warnings.push(`Redacted in ${path.basename(f)}: ${[...new Set(found)].join(', ')}`); }
  }
  const handoff = fs.readFileSync(handoffPath, 'utf8');
  const emails = [...new Set(handoff.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || [])].filter((e) => !/noreply|example\.|anthropic\.com$/.test(e));
  let personal = false; // unresolved personal-data warnings hold the iCloud copy
  if (emails.length) { personal = true; warnings.push(`Email addresses present (check they belong in a handoff): ${emails.length}`); }
  const phones = handoff.match(/(?<![\w.])\+?\d[\d ().-]{8,}\d(?![\w.])/g) || [];
  if (phones.filter((p) => !/^\d{4}-\d{2}-\d{2}/.test(p)).length) { personal = true; warnings.push('Phone-number-like strings present (check).'); }

  // Structure checks
  const headings = handoff.split('\n').filter((l) => /^#{1,3}\s/.test(l)).join('\n');
  const missing = (REQUIRED[level] || []).filter((k) => !SECTIONS[k].test(headings));
  if (missing.length) warnings.push(`Sections not found for a ${level} handoff: ${missing.join(', ')}`);
  const words = wordCount(handoff);
  const [lo, hi] = LEVELS[level].words;
  if (words < lo * 0.6) warnings.push(`HANDOFF.md is ${words} words; ${level} target is ${lo}–${hi}. Fine if nothing important is missing.`);
  if (words > hi * 1.6) notes.push(`HANDOFF.md is ${words} words (target ${lo}–${hi}); acceptable only if the extra length is strategically necessary.`);
  const refs = [...handoff.matchAll(/\]\(((?:screenshots\/)?[^)\s]+\.(?:png|jpe?g|webp))\)/gi)].map((m) => decodeURIComponent(m[1]));
  const broken = refs.filter((r) => !exists(path.join(pkgDir, r)));
  if (broken.length) warnings.push(`Broken image links: ${broken.join(', ')}`);
  if (shots && !refs.some((r) => r.startsWith('screenshots/') || r.startsWith('VISUAL'))) warnings.push('Screenshots exist but HANDOFF.md references none.');
  if (manifest.items.some((i) => i.possiblyBlank)) warnings.push('Some screenshots look blank — check before sending.');
  if (manifest.items.some((i) => !i.ok)) warnings.push('Some captures failed — say so in Verification, or fix and re-capture.');

  // State: committed record (no machine paths) + machine-local pointer
  const now = new Date().toISOString();
  const id = path.basename(pkgDir);
  const head = git(['rev-parse', 'HEAD'], gitRoot, { allowFail: true });
  const summary = typeof args.summary === 'string' ? args.summary : (handoff.match(/^>\s*(.+)$/m)?.[1] || '').slice(0, 200);
  const state = loadState(root);
  state.lastHandoff = { id, at: now, level, head, snapshot: snapshotWorktree(gitRoot), branch: ev.git?.branch || null, summary };
  // Re-finalizing the same package replaces its entry instead of adding a second one.
  state.history = [...(state.history || []).filter((h) => h.id !== id), { id, at: now, level, head, summary }].slice(-20);
  saveState(root, state);
  const milestone = typeof args.milestone === 'string' ? args.milestone : summary.split(/\s+/).slice(0, 6).join(' ') || LEVELS[level].label;
  const localPath = path.join(root, '.handoff', 'state.local.json');
  writeJSON(localPath, { ...(readJSON(localPath, {}) || {}), lastPackage: pkgDir, milestone, at: now });
  try { fs.unlinkSync(currentPointerPath(root)); } catch { /* ignore */ }

  // LATEST copy next to the dated folders
  const projectOut = path.dirname(pkgDir);
  fs.writeFileSync(path.join(projectOut, 'LATEST.md'), `Latest handoff: ${id}\n\nFolder: ${id}/\n\n---\n\n${fs.readFileSync(handoffPath, 'utf8').replace(/\]\((screenshots\/|VISUAL-OVERVIEW)/g, `](${id}/$1`)}`);

  // Clipboard (local machines only)
  const clipPref = args.clipboard ?? cfg.clipboard ?? globalConfig().clipboard ?? true;
  let clip = null;
  if (!isRemote() && clipPref !== false) clip = copyToClipboard(`${fs.readFileSync(msgPath, 'utf8')}\n---\n\n${fs.readFileSync(handoffPath, 'utf8')}`);
  if (!isRemote() && isMac && args.reveal) spawnSync('open', ['-R', handoffPath]);

  // iCloud Drive: a ZIP of the reviewed package, for the iPhone. The package itself stays here.
  let icloud = null;
  if (!isRemote() && args.icloud !== false) {
    icloud = personal && !args['privacy-reviewed']
      ? { lines: ['iCloud copy: HELD — personal-data warnings above. Remove what does not belong and re-run finalize, or re-run with --privacy-reviewed once you have checked that it does.'] }
      : publishPackage({ root, pkgDir, cfg, identity, milestone, reviewed: Boolean(args['privacy-reviewed']) });
  }

  const files = fs.readdirSync(pkgDir).filter((f) => !f.startsWith('_') && !f.startsWith('.'));
  const out = [
    `Finalized ${level} handoff: ${pkgDir}`,
    `Files: ${files.join(', ')}${shots ? ` (+${shots} screenshots in screenshots/)` : ''}`,
    `HANDOFF.md: ${words} words (target ${lo}–${hi})`,
    `State updated: ${path.join(root, '.handoff', 'state.json')} (commit it)`,
  ];
  if (clip) out.push(`Copied ChatGPT message + HANDOFF.md to the clipboard (${clip}).`);
  if (isRemote()) out.push(`Cloud session: send with SendUserFile -> ${[handoffPath, ...sheets.map((s) => path.join(pkgDir, s)), msgPath].join(' , ')}`);
  for (const n of notes) out.push(`Note: ${n}`);
  for (const w of warnings) out.push(`WARNING: ${w}`);
  if (redactions) out.push(`Privacy: ${redactions} redaction(s) applied.`);
  if (icloud) out.push(...icloud.lines);
  console.log(out.join('\n'));
  return { pkgDir, warnings, icloud };
}

export function copy(project, args) {
  const { root } = project;
  const local = readJSON(path.join(root, '.handoff', 'state.local.json'));
  let pkgDir = typeof args.pkg === 'string' ? path.resolve(args.pkg) : local?.lastPackage;
  if (!pkgDir || !exists(pkgDir)) {
    const base = path.join(outputRoot(root, loadConfig(root)), projectIdentity(root).slug);
    const dirs = exists(base) ? fs.readdirSync(base).filter((d) => exists(path.join(base, d, 'HANDOFF.md'))).sort() : [];
    if (!dirs.length) throw new Error('No finalized handoff found for this project.');
    pkgDir = path.join(base, dirs[dirs.length - 1]);
  }
  if (args.image) {
    const img = path.join(pkgDir, 'VISUAL-OVERVIEW.jpg');
    if (!exists(img)) throw new Error('No VISUAL-OVERVIEW.jpg in the latest package.');
    if (!isMac || !copyImageMac(img)) throw new Error(`Copying images needs macOS. Image: ${img}`);
    console.log(`Copied ${img} to the clipboard as an image.`);
    return;
  }
  const msg = exists(path.join(pkgDir, 'CHATGPT-MESSAGE.md')) ? fs.readFileSync(path.join(pkgDir, 'CHATGPT-MESSAGE.md'), 'utf8') : '';
  const text = args['message-only'] ? msg : `${msg}\n---\n\n${fs.readFileSync(path.join(pkgDir, 'HANDOFF.md'), 'utf8')}`;
  const via = copyToClipboard(text);
  if (via) console.log(`Copied ${args['message-only'] ? 'the ChatGPT message' : 'the ChatGPT message + HANDOFF.md'} (${text.length} chars) via ${via}.\nAttach images from: ${pkgDir}`);
  else { process.stdout.write(text); console.error(`\n(no clipboard tool here; text printed above). Package: ${pkgDir}`); }
}
