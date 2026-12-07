# SurfLab — project context record

Maintained by the /handoff skill. Kept short (under ~500 words) and reconciled against the
code at every handoff. No secrets, credentials or personal data.

## Identity
- Purpose: a private, mobile-first surf coaching notebook and training companion for one
  advanced recreational surfer: retain, retrieve, apply and refine coaching knowledge.
- Audience: the surfer himself (single user), on an iPhone, before and after sessions.
- Where it runs: local only (`npm run dev`). No public deployment. Data lives in the
  browser (IndexedDB); optional AI via a server-side key; optional Supabase sync.

## Original intent and constraints (user's words where it matters)
- "This is NOT primarily an automated surf analyzer."
- "Do not fabricate coaching quotes, skill assessments or historical session data."
- "Avoid turning AI-generated interpretations into established facts."
- "Do not introduce arbitrary numerical surfing scores." States are words, set by hand.
- "Do not build native voice recording, speech recognition or transcription" (dictation
  arrives as text from an external tool).
- No CV, skeletal tracking, webcam capture or 3D in this phase.
- "No public deployment of personal data"; "do not introduce unapproved paid infrastructure".

## Decisions (newest first; status: user-approved / Claude's call / assumption)
- Personal coaching material is loaded at runtime from a private pack (gitignored
  `private/`), never committed: the repository is public. Claude's call.
- Pack validator (`src/domain/packCheck.ts`) checks provenance rules and scans for links,
  emails, phone numbers and passwords before a pack is used. Claude's call.
- Evidence kinds (coach, self-report, AI, hypothesis, visual, reference) are capped by
  the source's author role in code; AI output is re-validated client-side. Claude's call.
- Local-first IndexedDB with optional last-write-wins sync; seeded records carry an epoch
  timestamp so real edits always win. Claude's call.
- Offline engines (rules) for structuring and coaching, labelled as such; AI is optional.
- Footage stays on the device; the Visual Intelligence Pipeline is an interface seam only.

## Current state
- MVP complete: Today briefing, Log, Sessions, Knowledge (ingest, extract, search),
  Coach (grounded, cited), Progress (skill map, objectives, history), Footage (clips,
  moments, frames, compare), Settings (status, backup, import, erase).
- 52 unit tests, 10 mobile E2E tests (stable over repeated runs), typecheck and build pass.
- AI and sync code paths are tested with fakes only, not against live services.

## Open questions
- Stance (probably regular, unconfirmed); real wave-pool wave menu; where the Visual
  Intelligence Pipeline lives and its interface; coach video reviews not yet in text form.
