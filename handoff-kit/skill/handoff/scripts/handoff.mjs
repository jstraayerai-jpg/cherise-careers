#!/usr/bin/env node
// Strategic handoff kit — deterministic helpers for the /handoff skill.
// Usage: node handoff.mjs <command> [options]   (run `help` for the list)
import path from 'node:path';
import { findProject, parseArgs } from './lib/core.mjs';

const HELP = `handoff.mjs — evidence, screenshots and packaging for strategic handoffs

Commands (run inside the project, or pass --project <dir>):
  init      [--name N --purpose P --audience A --preview-url U --hooks]   create .handoff/ with detected defaults
  status                                       changes since last handoff + recommended level (no files written)
  collect   [--level L] [--full] [--verify]     start a package: git/file evidence, optional checks
  capture   [--states a,b] [--viewports desktop,mobile] [--url U] [--reuse] [--add file::caption ...]
  sheet     [--no-compare]                     build VISUAL-OVERVIEW.jpg (before/after when available)
  finalize  [--level L] [--summary "..."] [--milestone "..."] [--no-clipboard] [--reveal]   redact, check, message, state,
            then a verified ZIP in iCloud Drive/AI Handoffs/<Project>/ on a Mac ([--no-icloud] [--privacy-reviewed])
  icloud    [file.zip | --find "words"] [--project N] [--milestone M] [--date YYYY-MM-DD]   copy the latest handoff, or an
            existing handoff ZIP, to iCloud Drive after the same checks; --check [file] re-checks the sync status
  copy      [--image] [--message-only] [--pkg DIR]   copy the latest handoff to the clipboard
  where                                        print the output folder for this project
  install-global [--mode auto|remind|off] [--no-hooks] [--no-instructions] [--out DIR] [--remove]
  hook-session-start | hook-stop               used by Claude Code hooks (read JSON on stdin)

Levels: quick | standard | deep | visual`;

const args = parseArgs(process.argv.slice(2));
const cmd = args._[0] || 'help';

async function main() {
  if (cmd === 'hook-stop') return (await import('./lib/hook.mjs')).hookStop();
  if (cmd === 'hook-session-start') return (await import('./lib/hook.mjs')).hookSessionStart();
  if (cmd === 'help' || args.help) return console.log(HELP);

  const project = findProject(process.cwd(), typeof args.project === 'string' ? args.project : undefined);
  switch (cmd) {
    case 'init': {
      const { initProject, installProjectHooks } = await import('./lib/init.mjs');
      const r = initProject(project.root, args);
      console.log(`Config: ${r.cfgPath}\nContext record: ${path.join(project.root, '.handoff', 'CONTEXT.md')}`);
      if (args.hooks) console.log(`Hooks: ${installProjectHooks(project.root)}`);
      console.log(JSON.stringify(r.config, null, 2));
      return;
    }
    case 'status': {
      const core = await import('./lib/core.mjs');
      const { summarize, recommendLevel } = await import('./lib/collect.mjs');
      if (!project.gitRoot) throw new Error('Not inside a git repository.');
      const state = core.loadState(project.root);
      const cfg = core.loadConfig(project.root);
      const { base, basis } = core.resolveBase(project.root, project.gitRoot, { state });
      const diff = core.diffSince(base, project.root, project.gitRoot, cfg);
      const rec = recommendLevel({ diff, cats: summarize(diff), deps: null, newDirs: [], hasPrevious: Boolean(state.lastHandoff) });
      console.log(JSON.stringify({
        project: project.root,
        initialized: project.initialized,
        lastHandoff: state.lastHandoff ? { id: state.lastHandoff.id, at: state.lastHandoff.at, level: state.lastHandoff.level } : null,
        basis,
        changes: { files: diff.fileCount, lines: diff.lines },
        recommended: rec,
        output: core.outputRoot(project.root, cfg),
      }, null, 2));
      return;
    }
    case 'collect': return (await import('./lib/collect.mjs')).collect(project, args);
    case 'capture': return (await import('./lib/capture.mjs')).capture(project, args);
    case 'sheet': return (await import('./lib/sheet.mjs')).sheet(project, args);
    case 'finalize': return (await import('./lib/finalize.mjs')).finalize(project, args);
    case 'copy': return (await import('./lib/finalize.mjs')).copy(project, args);
    case 'icloud': return (await import('./lib/icloud.mjs')).icloudCommand(project, args);
    case 'install-global': return (await import('./lib/install.mjs')).installGlobal(args);
    case 'where': {
      const core = await import('./lib/core.mjs');
      const id = core.projectIdentity(project.root);
      const ic = await import('./lib/icloud.mjs');
      const drive = ic.icloudDrive();
      const s = ic.icloudSettings(core.loadConfig(project.root));
      console.log(path.join(core.outputRoot(project.root), id.slug));
      return console.log(`iCloud ZIPs: ${drive && s ? path.join(drive, s.folder, ic.folderName(id.name)) : 'none (no iCloud Drive on this machine, or turned off)'}`);
    }
    default:
      console.error(`Unknown command "${cmd}".\n\n${HELP}`);
      process.exitCode = 2;
  }
}

main().catch((e) => {
  if (cmd.startsWith('hook-')) process.exit(0); // hooks never fail loudly
  console.error(`handoff: ${e.message}`);
  process.exit(1);
});
