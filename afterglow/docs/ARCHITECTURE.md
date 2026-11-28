# Architecture

Afterglow is one Node process and one folder of data. That is deliberate: it serves one
household, must run unattended every week, and should cost almost nothing.

```
iPhone / Mac ──► POST /api/ingest ─┐
Browser (React) ◄──► Fastify API ──┼─► SQLite (better-sqlite3, WAL)
                                   ├─► private file storage (local disk)
              scheduler ─► job queue ─► worker
                                   ├─► AI provider   (Anthropic · local · demo)
                                   └─► printer       (Lob · simulated)
```

## The engine

Seven stages, each a module behind a narrow interface:

| Stage | Where | Interface | Implementations |
|---|---|---|---|
| Capture / Collect | `server/src/media/` | `ingestFile()` | web upload, `/api/ingest` (Mac companion, Shortcut, anything with a token) |
| Curate | `server/src/curation/` | `VisionProvider` | Anthropic, Local (measurements only), Demo (fixtures) |
| Write | `server/src/curation/`, `pipeline.ts` | `StoryProvider` | Anthropic, Demo; plain template when there is none |
| Create | `shared/postcard/` | `TemplateDef`, `PrintSpec` | 9 templates × 2 orientations; Lob 4×6, A6, 4×6 self-print, simulated |
| Approve | `pipeline.ts` | `approveEdition()` | the review screen, the API, opt-in automatic sending |
| Deliver | `server/src/fulfillment/` | `FulfillmentAdapter` | Lob, Simulated |
| Preserve | `postcards/`, `storage.ts` | `Storage` | local disk |

This is the reusable part — *photo ingestion → AI curation → story generation → template
rendering → approval → fulfilment → archive*. A travel recap or a hotel's guest postcard is
the same pipeline with a different ingestion source, prompt and template set.

## Decisions and why

**One process, SQLite, local disk.** No queue server, no object store, no separate worker.
SQLite in WAL mode is more than enough for a household and makes backup a file copy. The
`Storage` interface (`put/get/stream/remove`) is the seam for S3-compatible storage later;
`household_id` on every row is the seam for multi-tenancy.

**A durable job queue in the same database** (`jobs/queue.ts`). Jobs survive restarts, retry
with exponential backoff (30 s → 1 h), can be de-duplicated by key, and fail permanently on
errors a retry cannot fix. Interrupted jobs are reclaimed on start. Failures create a
notice a parent can act on.

**The scheduler catches up** (`jobs/scheduler.ts`). Every minute it asks whether the weekly
slot (in the household's time zone, DST-aware via Luxon) has passed without a run. If the
machine was off on Sunday morning, the run happens when it returns. The job key is the ISO
week, so it cannot run twice.

**Idempotent steps.** `runWeekly` upserts one edition per ISO week and never overwrites a
card the parent edited or approved. Orders are unique per (household, week, recipient).
Ingest is keyed by content hash. Every step can be repeated safely — which is what makes
"retry" a safe button to give a non-technical parent.

**One renderer for screen and print** (`shared/postcard/`). A design is data: template id,
orientation, palette, voice, photographs with focus and zoom, and text. `buildFrontPlan` /
`buildBackPlan` turn it into a *render plan* — photo windows with exact crops, plus an
overlay of type converted to outlines. The browser turns the plan into an inline SVG for
live preview; the server composites the same plan at 300 dpi with sharp. What you approve is
what is printed. Templates are functions of card geometry, so one design renders at any
print size.

**Type as outlines.** opentype.js measures and positions glyphs; we emit SVG paths
ourselves. No fonts are needed where the raster happens, wrapping is identical everywhere,
and the output is deterministic.

**Automatic design choice** (`shared/postcard/select.ts`). For the chosen photographs, every
template × orientation × ordering is scored by how much of each photograph stays in frame,
with the strongest photograph in the largest window and a penalty for repeating last
week's design. The parent rarely needs the studio.

**Curation is three explainable steps** (`curation/curate.ts`): *look* (one cached analysis
per photograph), *score* (weighted factors: feeling 0.26, story 0.20, novelty 0.14, your
favourite 0.12, quality 0.10, connection 0.08, your note 0.06, plus a bonus for a confirmed
milestone), *choose* (greedy maximal-marginal-relevance across moments, look and subject).
Every candidate keeps its factor breakdown, which is what the review screen shows.

**AI cost control.** Thumbnails only (≤ 512 px ≈ a few hundred tokens each); one
representative per near-duplicate group; analyses cached for good by provider + model +
prompt version; six images per request with a cached system prompt; the writer gets text
only. A typical week is a few cents on `claude-opus-5-5` and a fraction of a cent on
`claude-haiku-5-5`. The Message Batches API (half price, asynchronous) is the obvious next
saving and fits a Sunday job.

**Fail closed.** A provider refusal holds the photograph for a human. An unknown order
outcome stops for a human. A printer that cannot take a card turns it into a simulated one
*with the reason attached*.

## Technology

| Concern | Choice | Why |
|---|---|---|
| Frontend | React 19, Vite, TypeScript, plain CSS with custom properties | Full control of an editorial design; no component library to fight |
| Data fetching | TanStack Query | Caching and refetch-on-focus for an app that changes in the background |
| Backend | Node 22, Fastify 5, Zod | Small, fast, streaming multipart uploads |
| Database | SQLite via better-sqlite3 | One file, transactional, zero operations |
| Images | sharp (libvips), heic-convert (libheif/WASM), exifr | Prebuilt libvips cannot decode HEVC stills; heic-convert can |
| Print files | sharp compositing + pdf-lib | No headless browser to run in production |
| Type | opentype.js + @fontsource files | Self-hosted, outlined, identical on both sides |
| Time | Luxon | Correct weekly slots across DST in Europe/Lisbon |
| AI | @anthropic-ai/sdk, structured outputs | Typed, schema-validated results; no parsing of prose |
| Video | ffmpeg/ffprobe if present | Poster frames and durations only; optional |
| Tests | Vitest; Playwright for screenshots | |

Considered and not chosen: Postgres + Redis + a worker (more to run than the problem
needs); serverless hosting such as Vercel or Netlify (no place for SQLite, a scheduler or
native image libraries); rendering cards with headless Chromium (heavy, and a second
renderer would drift from the preview).

## Data model

`households` → `users`, `subjects`, `recipients`, `media` (→ `media_analysis`,
`media_blocks`), `milestones`, `editions` → `postcards` (→ `postcard_media`) → `orders`;
plus `jobs`, `cost_events`, `notices`, `api_tokens`, `sessions`, `audit_log`. Migrations
are embedded in `server/src/db/migrations.ts` and applied on start.

## Monitoring

`GET /api/health` for an uptime check. Failures surface in the app (Home → *Needs you*,
Delivery & automation) and through notifications; the server logs to stdout. There is no
metrics endpoint or error-tracking service yet.

## The path to more than one household

1. Sign-up and invitations (the schema already scopes everything by household).
2. S3-compatible storage behind `Storage`; Postgres if write volume demands it.
3. Per-household provider credentials and billing.
4. Business tenants: guest consent capture, authorised capture sources, branded template
   sets, property-management integrations. See `PRIVACY.md` for what must be settled first.
