// Hooks. Both are deterministic, offline, silent on any error and fast (git only).
//
// SessionStart: remember HEAD for this session, so "work done in this session" is measurable.
// Stop: if this session changed files AND the work not yet handed off crosses the project's
// threshold, ask for a handoff once per change set:
//   auto   -> {"decision":"block"} so Claude writes the handoff (or defers in one line)
//   remind -> {"systemMessage"} shown to the user only; no model call
//   off    -> nothing
import fs from 'node:fs';
import path from 'node:path';
import {
  LOCAL_STATE_DIR, diffSince, findProject, git, globalConfig, isAncestor, loadConfig, loadState, objectExists,
  readJSON, sessionFile, sha1, writeJSON,
} from './core.mjs';

async function readStdin() {
  if (process.stdin.isTTY) return {};
  let data = '';
  for await (const chunk of process.stdin) data += chunk;
  try { return JSON.parse(data || '{}'); } catch { return {}; }
}

// Fallback when no SessionStart record exists: session start time from the transcript.
function baselineFromTranscript(transcriptPath, gitRoot) {
  try {
    const fd = fs.openSync(transcriptPath, 'r');
    const buf = Buffer.alloc(16384);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    fs.closeSync(fd);
    const ts = buf.toString('utf8', 0, n).match(/"timestamp"\s*:\s*"([^"]+)"/)?.[1];
    if (!ts) return null;
    const sha = git(['rev-list', '-1', `--before=${ts}`, 'HEAD'], gitRoot, { allowFail: true });
    return sha ? { head: sha, at: ts, source: 'transcript' } : null;
  } catch { return null; }
}

export async function hookSessionStart() {
  const input = await readStdin();
  const sid = input.session_id || process.env.CLAUDE_CODE_SESSION_ID;
  if (!sid) return;
  const cwd = input.cwd || process.cwd();
  const head = git(['rev-parse', 'HEAD'], cwd, { allowFail: true });
  if (!head) return;
  const file = sessionFile(sid);
  if (readJSON(file)) return; // resumed session keeps its original baseline
  writeJSON(file, { head, at: new Date().toISOString(), cwd });
  // prune records older than 30 days
  try {
    const dir = path.dirname(file);
    for (const f of fs.readdirSync(dir)) {
      const p = path.join(dir, f);
      if (Date.now() - fs.statSync(p).mtimeMs > 30 * 864e5) fs.unlinkSync(p);
    }
  } catch { /* ignore */ }
}

export function evaluate({ project, sid, transcriptPath, now = Date.now() }) {
  const { root, gitRoot } = project;
  const cfg = loadConfig(root);
  const g = globalConfig();
  const mode = process.env.HANDOFF_AUTO || cfg.auto || g.auto || 'auto';
  if (mode === 'off') return { action: 'none', why: 'off' };
  const th = { files: 4, lines: 150, cooldownMin: 45, ...(g.thresholds || {}), ...(cfg.thresholds || {}) };

  let session = sid ? readJSON(sessionFile(sid)) : null;
  if (!session?.head || !isAncestor(session.head, gitRoot)) {
    session = transcriptPath ? baselineFromTranscript(transcriptPath, gitRoot) : null;
    if (!session) {
      // Nothing to compare with yet: start measuring from now.
      const head = git(['rev-parse', 'HEAD'], gitRoot, { allowFail: true });
      if (sid && head) writeJSON(sessionFile(sid), { head, at: new Date(now).toISOString(), source: 'first-stop' });
      return { action: 'none', why: 'no baseline yet' };
    }
  }
  const sessionDelta = diffSince(session.head, root, gitRoot, cfg);
  if (sessionDelta.fileCount === 0) return { action: 'none', why: 'session changed nothing' };

  const state = loadState(root);
  const last = state.lastHandoff;
  let base = session.head;
  let basis = 'the start of this session';
  // Work not yet handed off: everything since the last handoff (which may predate this session).
  const sha = last && [last.snapshot, last.head].find((s) => objectExists(s, gitRoot));
  if (sha) { base = sha; basis = `the last handoff (${last.id})`; }
  const delta = base === session.head ? sessionDelta : diffSince(base, root, gitRoot, cfg);
  if (delta.fileCount < th.files && delta.lines < th.lines) return { action: 'none', why: 'below threshold', delta };

  const nudgeFile = path.join(LOCAL_STATE_DIR, 'nudges', `${sha1(root)}.json`);
  const nudge = readJSON(nudgeFile) || {};
  if (nudge.fingerprint === delta.fingerprint) return { action: 'none', why: 'already asked for this change set', delta };
  const sinceMin = nudge.at ? (now - Date.parse(nudge.at)) / 60000 : Infinity;
  const grown = delta.lines >= (nudge.lines || 0) * 2 && delta.lines - (nudge.lines || 0) >= th.lines;
  if (sinceMin < th.cooldownMin && !grown) return { action: 'none', why: 'cooldown', delta };
  writeJSON(nudgeFile, { fingerprint: delta.fingerprint, at: new Date(now).toISOString(), lines: delta.lines, files: delta.fileCount });
  return { action: mode === 'remind' ? 'remind' : 'block', delta, basis, mode };
}

export async function hookStop() {
  const timer = setTimeout(() => process.exit(0), 8000);
  timer.unref();
  const input = await readStdin();
  if (input.stop_hook_active || process.env.HANDOFF_HOOK_ACTIVE) return; // never recurse
  const cwd = input.cwd || process.cwd();
  const project = findProject(cwd, undefined, 'git');
  if (!project.gitRoot) return;
  const r = evaluate({ project, sid: input.session_id || process.env.CLAUDE_CODE_SESSION_ID, transcriptPath: input.transcript_path });
  if (r.action === 'none') return;
  const name = loadConfig(project.root).name || path.basename(project.root);
  const what = `${r.delta.fileCount} files / ${r.delta.lines} lines changed in ${name} since ${r.basis}, not yet handed off.`;
  if (r.action === 'remind') {
    process.stdout.write(JSON.stringify({ systemMessage: `[handoff] ${what} Run /handoff when this piece of work is done.` }));
    return;
  }
  process.stdout.write(JSON.stringify({
    decision: 'block',
    reason: `[handoff] ${what} If this turn completed meaningful work (a feature, creative iteration, architectural change or significant discovery), use the handoff skill now and let it choose the level. If the work is mid-flight, trivial, or you are waiting on the user, reply with one line, "Handoff deferred: <reason>", and stop. Do not do anything else.`,
  }));
}
