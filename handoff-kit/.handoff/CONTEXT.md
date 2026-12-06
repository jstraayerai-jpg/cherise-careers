# Handoff kit — project context record

Maintained by the /handoff skill. Kept short (under ~500 words) and reconciled against the
code at every handoff. No secrets, credentials or personal data.

## Identity
- Purpose: global `/handoff` skill that packages strategic context (HANDOFF.md, real screenshots, contact sheet, paste-ready message) so ChatGPT, the owner's strategist and independent evaluator, can review Claude Code's work without the conversation.
- Audience: the owner, and ChatGPT as reader; installed in all of the owner's Claude Code projects (Mac via `install.sh`, cloud sessions via an uploaded claude.ai skill).
- Where it lives: `handoff-kit/` on branch `claude/ai-handoff-infrastructure-1qy3hm` (temporary home).

## Original intent and constraints (user's words where it matters)
- "permanent, reusable AI-to-AI context transfer system across all my Claude Code projects"
- "Optimize for context fidelity … not minimum token usage at the expense of quality."
- Levels Quick / Standard / Deep / Visual, auto-selected with override; 10-section HANDOFF.md with epistemic status; real screenshots, never unlabeled mockups.
- Deterministic scripts for mechanical work; incremental; no external upload without approval.
- "Design and implement the simplest reliable version first."

## Decisions (newest first; status)
- 2026-12-05 Hook default `auto` (asks Claude once per change set): Claude's call, owner to confirm vs `remind`.
- Self-contained skill folder (scripts inside) so the same folder works installed locally and synced from claude.ai: Claude's call.
- Model writes, Node script collects (git evidence, Playwright capture, browser-rendered contact sheet, redaction, state): Claude's call.
- Packages: with the project in `.handoff/out` everywhere (changed 2026-12-06; was iCloud Drive/Handoffs on Mac). On a Mac, finalize adds a checked ZIP in iCloud Drive/AI Handoffs/<Project>/ for the iPhone [User-approved: standing]; upload confirmation via macOS is [Unverified] until run on a real Mac. Cloud: send-in-app; `.handoff/{config,CONTEXT,state}` committed: Claude's call.

## Current state (2026-12-05)
- 2026-12-06: iCloud ZIP step added (`lib/icloud.mjs`, `handoff icloud`); `test/selftest.mjs` 32/32 pass in a cloud container.
- v1 complete; tested on the My Kitchen app (deep + incremental quick handoff).
- Not yet run on a Mac or in a live hook-driven session; claude.ai upload not yet done.

## Open questions
- auto vs remind default; a return path for ChatGPT's verdicts (`/handoff ingest`); move to its own repository; idea-forge `handoff` name clash.
