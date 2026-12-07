# SurfLab architecture

SurfLab is a private, single-user, mobile-first surf knowledge and progression
system. Its job is not to analyse surfing automatically. Its job is to make a
surfer's accumulated coaching, sessions and footage **retrievable, actionable
and cumulative**, while never presenting an interpretation as a fact.

This document was written before implementation and is kept current.

## 1. Principles that shape every layer

1. **Source first.** Every piece of knowledge links to an original source that is
   stored verbatim (coach email, lesson notes, analysis report, session entry).
   Derived records point back to it. Nothing derived replaces the original.
2. **Every claim carries its kind of evidence** (see §3). The UI shows it on
   every card, and the AI layer must keep it.
3. **AI proposes, the surfer decides.** AI-extracted items start *unreviewed*.
   Skill states and objectives change only by the surfer's hand; the app may
   *suggest* a change and show the evidence behind it.
4. **Missing material is first-class.** A "pointer" source records material that
   is known to exist but is not in the app yet (a coach's video analysis, a call
   with no notes). Briefings and answers say when they are working around a gap.
5. **Useful offline, better online.** Every AI feature has a deterministic local
   engine. The app works with no API key, no backend and no video.
6. **Private by default.** Data lives on the device (IndexedDB). Footage never
   leaves the device. Cloud sync and AI calls are opt-in and configured by the
   owner. No analytics, no third-party scripts, no public deployment of data.
7. **No numerical surfing scores, no streaks, no gamification.**

## 2. Layers

```
src/domain/     Pure TypeScript, no I/O. Types, taxonomy, search, briefing engine,
                rule-based session structurer, objective-evolution suggestions,
                local coach, backup format, import validation.
src/data/       Persistence: IndexedDB adapter (memory adapter for tests), the
                in-memory store with subscriptions, optional cloud sync engine
                (Supabase adapter), AI client (calls /api/ai, falls back to the
                local engines).
src/screens/    One file per screen.
src/ui/         Shared components (cards, evidence badges, sheets, tab bar).
server/ai/      Framework-agnostic AI handler: provider interface, Anthropic
                provider (official SDK), prompts, response schemas, access check.
server/vite-plugin.ts   Mounts /api/ai/* in `vite dev` and `vite preview`.
api/ai/[task].ts        The same handler as a Vercel serverless function.
supabase/       Optional: one table + row-level security for cross-device sync.
tests/e2e/      Playwright on an emulated iPhone.
```

The domain layer is where the product logic lives and where most tests are.
Screens stay thin.

## 3. Data model

All records have `id`, `createdAt`, `updatedAt`, and `deleted` (a tombstone, so
deletions sync). Collections:

| Collection | What it holds |
|---|---|
| `sources` | Original material, verbatim. `kind` (coaching feedback, lesson, drill, video analysis, AI analysis, personal note, reference footage, equipment, conversation), `author`, `authorRole` (coach, self, ai, reference, admin), `date`, `origin` (where it came from), `originalText`, `completeness` (`complete`, `excerpt`, `pointer`). |
| `items` | Knowledge items derived from a source. `text`, `evidence` kind, `verbatim` (exact quote, checked by substring match), `skillIds`, `review` (`unreviewed`, `confirmed`, `rejected`), `extractedBy` (manual, ai, rules, import), optional footage moments. |
| `skills` / `categories` | The skill map. Each skill has a `side` (forehand, backhand, both), `prerequisites` (a dependency graph), keywords for matching, a `state` and a `stateHistory` with the reason and evidence for each change. |
| `objectives` | Training objectives: skill, title, up to three cues (each with its provenance), what success looks and feels like, how to judge it, status (`proposed`, `active`, `paused`, `achieved`, `retired`), rationale and source references. |
| `sessions` | Session log: date, location, wave configuration, board, conditions, the **immutable original entry**, later addenda, the structured interpretation (with who/what produced it and whether the surfer reviewed it), and objective outcomes. |
| `footage` | Video records: device-only blob or external link, moments (timestamp, maneuver/skill, note, extracted frame, objective, evidence kind), imported analyses. |
| `briefings` | Snapshots of each pre-surf briefing (what was recommended, why, from what). |
| `coach` | Coach conversations, with each answer split into *from your records* (cited), *inference*, and *gaps*. |
| `meta` | Profile (stance, boards, home breaks) and settings. |
| `blobs` | Footage files and extracted frames. Device-only; never synced or exported by default. |

### Evidence kinds

| Kind | Meaning | Example |
|---|---|---|
| `coach` | A professional coach's observation or instruction | A written recommendation from a coach |
| `self_report` | The surfer's own subjective report | "Feels compressed, doesn't look it on video" |
| `ai` | Produced by an AI model | A frame-by-frame analysis report |
| `hypothesis` | An unverified idea to test | "Maybe the bigger board is slowing my turns" |
| `visual` | Supported by a specific footage moment | A tagged frame showing the arm position |
| `reference` | Generic technique knowledge, not about this surfer | A drill description from a syllabus |

A paraphrase keeps the kind of whoever made the observation but is shown as
*paraphrased*, with who paraphrased it. A quote is marked *verbatim* only when the
text is found in the source.

## 4. The five areas and how they connect

```
 Sources ──► Knowledge items ──┐
   ▲                           ├──► Briefing engine ──► Before I Surf
   │                           │          ▲
 Log Session ─► Structured ────┤          │
 (original kept)  interpretation           │
   │                           ├──► Objective evolution ──► suggestions
   └────────── outcomes ───────┘          │              (surfer accepts)
                                          ▼
 Footage ─► moments/frames ─► visual items ─► Progression (skill map + history)
                                          │
                       Coach (retrieval over all of the above, cited)
```

**Before I Surf.** The briefing engine ranks active objectives by *downstream
impact*: how many skills that are not yet consistent depend, directly or
transitively, on the objective's skill. It then adjusts for recent outcomes
(struggling, nearly there, not attempted), coach backing, and today's wave
direction relative to the surfer's stance. It returns one objective, up to three
cues, success looks/feels, how to judge it, a one-line reason, the references, and
any gap that weakens it. With AI configured, a short note tailored to today's
conditions and recent sessions is added; selection stays deterministic and
explainable.

**Log Session.** One large text field, suited to dictation (Wispr Flow types into
it like a keyboard). The draft autosaves locally. On save, the original is stored
untouched and a structured interpretation is produced (AI, or the rule-based
structurer offline): what was worked on, what happened, what felt different, what
worked, what didn't, discoveries, questions, hypotheses, possible improvements,
equipment, conditions, moments to review, skill mentions and objective outcomes.
The surfer can correct the interpretation; the original stays as written.

**My Surfing Knowledge.** Sources and items, searchable (keyword index with surf
synonyms: cutback, carve, roundhouse...). Ingestion: paste or upload text, store
verbatim, extract items (AI or manual), review. Imports: SurfLab packs/backups and
the prior surf-analyzer `analysis.json` format.

**Review Footage.** Phase 1 foundation: attach a clip (kept on device) or a link,
scrub, tag moments with a skill and note, extract a frame at the timestamp
(canvas), link moments to objectives, and compare moments of the same skill across
dates. A `VisualAnalysisProvider` interface defines how an external pipeline (the
owner's Visual Intelligence Pipeline) will plug in: submit clip + objective,
receive timestamped findings that become `ai` items linked to moments. No computer
vision runs in this phase.

**My Progression.** Skill map by category with states Understood → Attempting →
Executing → Consistent → Automatic (plus *not yet assessed*). States change only
manually, with a reason; the app suggests changes from session evidence (for
example, an objective that worked in three consecutive sessions) and links to that
evidence.

**Coach.** Questions are answered from retrieved records. The local engine handles
common intents deterministically (today's focus, what a named coach said about a
maneuver, bottleneck, implementation check, what to film, recent changes, what to
ask a coach) and otherwise returns cited excerpts. The AI engine receives only the
retrieved records plus a compact state summary and must return answers split into
*known* (with record ids), *inferred*, and *gaps*. The client drops any citation
that does not match a provided record.

## 5. AI layer

* **Server-side only.** The browser never holds a model API key. Calls go to
  `/api/ai/<task>`; the handler checks an access token (`SURFLAB_ACCESS_TOKEN`,
  required outside local development) and calls the provider.
* **Provider interface** (`server/ai/provider.ts`): `structureSession`,
  `extractItems`, `coach`, `briefingNote`. The Anthropic provider uses the
  official SDK, model from `SURFLAB_MODEL` (default `claude-opus-5-5`), structured
  outputs (JSON schema) for every task, explicit effort, refusal handling with
  server-side fallback, and prompt caching on the stable instruction block.
  Another provider is a new file implementing the same interface.
* **Validation on both sides.** The server validates model output with zod; the
  client re-validates ids and verbatim claims.
* **Offline fallback.** If `/api/ai/status` reports not configured, or a call
  fails, the client uses the local engines and labels the result.

## 6. Persistence and sync

* **Device:** IndexedDB, loaded into memory at start (the dataset is small);
  writes are persisted immediately.
* **Backup:** JSON export of every collection (footage files excluded by default)
  and import with validation, merge (newer `updatedAt` wins) or replace.
* **Cross-device (optional):** a single Supabase table
  `surflab_records(user_id, collection, id, data, updated_at, deleted)` protected
  by row-level security (`user_id = auth.uid()`), email magic-link sign-in, and a
  last-write-wins sync engine (push local changes, pull remote changes since the
  last sync). Supabase's free tier is sufficient; nothing is provisioned without
  the owner's approval.

## 7. Security and privacy

* No model key, service-role key or access token in the frontend bundle.
* Footage and frames stay on the device; exports exclude them unless asked.
* The repository this code lives in is public: no personal coaching material,
  names or footage are committed. Personal material is imported at runtime from a
  private pack.
* No analytics, ads, third-party fonts or scripts (fonts are self-hosted).

## 8. Deliberately not built in this phase

Computer vision, pose/skeletal tracking, 3D reconstruction, webcam capture,
native voice recording or transcription, multi-user features, public hosting.
