# Handoff kit — strategic context transfer from Claude Code to ChatGPT

ChatGPT is the strategist and independent evaluator; Claude Code is the builder. This kit gives
every Claude Code project a `/handoff` skill that packages what ChatGPT needs to judge the
work on its own: a self-contained `HANDOFF.md`, real screenshots of the running app, a
labelled contact sheet, and a ready-to-paste message. Claude does the judgement and writing;
a script does the mechanical work (git evidence, screenshots, contact sheet, redaction,
packaging) without extra model calls.

## Install

**Mac (Claude Code in the terminal, desktop app or VS Code).** One command:

```sh
rm -rf /tmp/handoff-kit-src && git clone --depth 1 -b claude/quirky-galileo-hdht47 https://github.com/jstraayerai-jpg/cherise-careers.git /tmp/handoff-kit-src \
  && /tmp/handoff-kit-src/handoff-kit/install.sh
```

It installs the skill to `~/.claude/skills/handoff`, adds a short "Strategic handoffs" section
to `~/.claude/CLAUDE.md`, registers two hooks in `~/.claude/settings.json` (backups are made of
both files), adds a `handoff` terminal command, and gets Playwright (it uses Google Chrome if
installed, otherwise downloads Chromium once). Packages stay with each project; a ZIP of
every finished handoff goes to **iCloud Drive → AI Handoffs → <Project>**, so it is on your
iPhone. Run it again to update (a differing earlier install is kept in
`~/.claude/handoff-backups/`); `--uninstall` removes it.

Options: `--mode remind` (hooks only nudge you, never start a model turn), `--no-hooks`,
`--no-browser`.

**Claude Code on the web / phone (cloud sessions).** Upload `dist/handoff-skill.zip` once
in claude.ai under Settings → Capabilities → Skills → Upload skill (newer versions: Customize →
Skills). Your uploaded skills sync into every cloud session, so `/handoff` then works in all
of them. Build the zip with `./build-skill-zip.sh`.

## Use

- **`/handoff`**: Claude picks the level. Or `/handoff quick|standard|deep|visual`, add
  `--full` for a complete standalone review, or add focus text ("focus on onboarding").
- **Automatic**: Claude is told to run it when meaningful work is finished. A Stop hook
  backs that up: when a session has changed things and the work not yet handed off crosses
  a threshold (default 4 files or 150 lines, ignoring lockfiles and build output), it asks
  once per change set. Claude either writes the handoff or replies "Handoff deferred: …".
- **On the iPhone**: Files → iCloud Drive → AI Handoffs → the project. Attach the ZIP in
  ChatGPT (it holds HANDOFF.md, the paste-ready message and the screenshots), or tap it to
  unpack. See "iCloud ZIP" below.
- **To ChatGPT**: on a Mac, finalize already copied the message plus HANDOFF.md to the
  clipboard. Paste it, then drag in `VISUAL-OVERVIEW.jpg` and any screenshots from the
  package folder. `handoff copy` copies it again, and `handoff copy --image` puts the
  contact sheet on the clipboard. In a cloud session, Claude sends the files to you in the
  app (nothing is uploaded anywhere else).

| Level | Words (guide) | Screenshots | For |
|---|---|---|---|
| Quick | 100–250 | only if the UI changed | small changes |
| Standard | 400–800 | ~3–6 | finished features, creative iterations (default) |
| Deep | 1,000–2,500+ | as needed | milestones, audits, architecture, first handoff of a big project |
| Visual | 150–600 | the core | look-and-feel iterations |

## A package

```
<project>/.handoff/out/<project>/
  LATEST.md                           newest HANDOFF.md
  2026-12-05_1411-standard/
    HANDOFF.md                        10 sections, self-contained
    CHATGPT-MESSAGE.md                the paste-ready ask
    VISUAL-OVERVIEW.jpg               labelled contact sheet (before→after when available)
    screenshots/01-home-mobile.png …  individual images at full resolution + manifest.json
    TECHNICAL-APPENDIX.md             deep handoffs
    _evidence/                        what the script collected (internal)
```

## iCloud ZIP (Mac)

```
iCloud Drive/AI Handoffs/
  Quinta Lab/
    Quinta-Lab_Step-3-Spatial-Reconciliation_2026-12-06.zip
  My Kitchen/
    My-Kitchen_Shopping-list-redesign_2026-12-05.zip
```

`finalize` makes it after the redaction pass: the package's documents and screenshots, never
`_evidence/`. The package itself stays in the project (on an external drive if that is where
the project is), so the Mac's internal disk only holds the ZIP, typically well under 20 MB.
The copy is checked by size and SHA-256, and macOS is asked whether the file has uploaded;
the output says "iCloud sync: confirmed" only when macOS says so, and "NOT confirmed"
otherwise. The same check refuses secrets, repositories, raw media and large source files
(list in `skill/handoff/reference/config.md`).

- `handoff icloud` sends this project's latest handoff again.
- `handoff icloud "<file.zip>" --project "Quinta Lab" --milestone "Step 3 Spatial Reconciliation"`
  copies a ZIP that already exists; `--find "quinta step 3"` locates it with Spotlight.
- `handoff icloud --check` asks macOS again whether the last copy has uploaded.
- Off: `--no-icloud` for one handoff, `"icloud": false` in `.handoff/config.json` or
  `~/.claude/handoff.json`.

Nothing is ever deleted from `AI Handoffs`; clear old ZIPs there when you no longer need them.

## Per project

The first handoff creates `.handoff/` in the project. Claude fills in `config.json` (identity
and the screens to capture) from what it already knows. That happens once per project.

- `config.json`: identity, capture plan (states, viewports, waits, storyboards), checks,
  thresholds. Reference: `skill/handoff/reference/config.md`.
- `CONTEXT.md`: a short project memory, reconciled against the code at each handoff.
- `state.json`: the last handoff's commit, used so the next handoff reports only what
  changed.

Commit these three files with the work. `.handoff/out/` (the packages) is git-ignored.
In a public repository holding private work, set `"context": {"commit": false}`.

## Design

- **Simple, deterministic core.** One Node script (`skill/handoff/scripts/handoff.mjs`), no
  dependencies except Playwright, which it looks for in the project, then globally, then in
  `~/.claude/handoff-runtime`.
- **Judgement stays with the model that has the conversation.** The skill reads two small
  files (`evidence.md`, `CONTEXT.md`) and looks at one contact sheet image; it does not
  re-explore the codebase.
- **Screenshots are deterministic:** fixed viewports, reduced motion, explicit waits, canvas
  stability for 3D, and storyboards for interactions. Two captures of an unchanged app are
  byte-identical, which is what makes "unchanged since last handoff" reliable.
- **Privacy:** pattern and `.env` redaction at finalize, warnings for emails and phone
  numbers (which hold the iCloud copy until resolved), nothing uploaded except the checked
  ZIP to your own iCloud Drive. Screenshots are not scanned (no OCR), so seed demo data, not
  real customer data.
- **Hooks never recurse or fail loudly.** They respect `stop_hook_active`, run git only,
  finish in about 60 ms, and exit 0 on any error.

## Test

`node test/selftest.mjs` builds a throwaway repository and checks init, capture (including a
canvas that settles and one that never does), storyboard, contact sheet, redaction, structure
warnings, state, the iCloud ZIP (in a stand-in folder: naming, verification, refusals, no
sync claim) and the hook rules. The upload check itself needs a real Mac and is not covered.

## Known conflicts

The idea-forge kit (branch `claude/mobile-desktop-workflow-51t7li`) has a project skill also
called `handoff`, for phone↔desk session continuity. Inside that repository its skill would
shadow this one. Rename it (for example to `wrap-up`) when the kit moves to its own
repository.
