// Global (per-machine) installation steps that touch JSON or Markdown: called by install.sh.
// Idempotent; backs up anything it changes.
import fs from 'node:fs';
import path from 'node:path';
import { HOME, SKILL_DIR, exists, readJSON, writeJSON } from './core.mjs';
import { mergeHooks } from './init.mjs';

const BEGIN = '<!-- handoff-kit:begin -->';
const END = '<!-- handoff-kit:end -->';

function backup(file) {
  if (!exists(file)) return null;
  const b = `${file}.bak-handoff-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}`;
  fs.copyFileSync(file, b);
  return b;
}

export function upsertBlock(file, body, { remove = false } = {}) {
  const text = exists(file) ? fs.readFileSync(file, 'utf8') : '';
  const re = new RegExp(`\\n*${BEGIN}[\\s\\S]*?${END}\\n?`);
  let out = text.replace(re, '\n');
  if (!remove) out = `${out.replace(/\s*$/, '')}${out.trim() ? '\n\n' : ''}${BEGIN}\n${body.trim()}\n${END}\n`;
  if (out !== text) {
    backup(file);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, out.replace(/^\n+/, ''));
    return true;
  }
  return false;
}

export function installGlobal(args) {
  const claudeDir = path.resolve(typeof args['claude-dir'] === 'string' ? args['claude-dir'] : process.env.CLAUDE_CONFIG_DIR || path.join(HOME, '.claude'));
  const node = typeof args.node === 'string' ? args.node : process.execPath;
  const skillDir = path.join(claudeDir, 'skills', 'handoff');
  const prefix = `"${node}" "${path.join(skillDir, 'scripts', 'handoff.mjs')}"`;
  const remove = Boolean(args.remove);
  const done = [];

  const block = fs.readFileSync(path.join(SKILL_DIR, 'install', 'CLAUDE-block.md'), 'utf8');
  if (args.instructions !== false || remove) {
    if (upsertBlock(path.join(claudeDir, 'CLAUDE.md'), block, { remove })) done.push(`${remove ? 'removed' : 'updated'} handoff section in ${path.join(claudeDir, 'CLAUDE.md')}`);
  }

  const settings = path.join(claudeDir, 'settings.json');
  if (args.hooks !== false || remove) {
    const b = backup(settings);
    mergeHooks(settings, prefix, { remove });
    done.push(`${remove ? 'removed' : 'registered'} SessionStart + Stop hooks in ${settings}${b ? ` (backup: ${path.basename(b)})` : ''}`);
  }

  const gcfg = path.join(claudeDir, 'handoff.json');
  if (!remove) {
    const g = readJSON(gcfg, {}) || {};
    if (typeof args.mode === 'string') g.auto = args.mode;
    g.auto ||= 'auto';
    if (typeof args.out === 'string') g.outputDir = args.out;
    writeJSON(gcfg, g);
    done.push(`settings: ${gcfg} (auto: ${g.auto}${g.outputDir ? `, output: ${g.outputDir}` : ''})`);
  }
  console.log(done.join('\n'));
}
