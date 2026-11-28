# Afterglow — project context

Read this first in any new session. It holds the product vision and the decisions that are
not obvious from the code. `README.md` is for running it; `docs/` has the detail.

## What this is

**Afterglow — Life happens. Memories arrive.** An automated personal memory engine.
The owner lives in Portugal with an infant son, Noah, and photographs him on an iPhone.
His grandmother lives in Florida; his Danish grandparents live in Denmark. Every week they
should receive a beautiful physical postcard of a meaningful moment — and the parent should
spend their time making the memories, not administering them.

The whole product is one workflow, and every screen serves it:

**Capture → Collect → Curate → Create → Approve → Deliver → Preserve**

The measure of success is not how the demo looks. It is whether the family receives
meaningful post while the parent does almost nothing. A weekly review must take ~30 seconds.

## Principles that override convenience

1. **Never invent.** No milestone, place, relationship, event or description that the
   available information does not support. The vision prompt describes only what is
   visible; the writer may use only those descriptions, the parent's own notes and
   milestones the parent confirmed. With thin facts, write a shorter card. A "possible
   milestone" is always a question to the parent, never a statement.
2. **Meaning over sharpness.** A slightly blurry first step beats a perfect empty portrait.
   Technical quality is a minor factor and a tie-breaker (`WEIGHTS` in
   `server/src/curation/curate.ts`).
3. **Private by default.** Photographs are of a child. Nothing is public; every media byte
   is served through an authenticated route; derivatives carry no EXIF/GPS. A photograph is
   either *private* (archive only), *eligible* (may go on a card) or *held* (flagged — a
   human must decide). Only thumbnails of *eligible* photographs may ever reach an external
   AI. Automated flags hold; they never clear.
4. **Never present simulated as real.** Simulated and provider-test orders are stored with
   their mode, carry `SIM-` ids and wear the striped tag everywhere. Live mail needs: a
   `live_` key, `AFTERGLOW_ALLOW_LIVE_ORDERS=true`, parental consent, room in the monthly
   budget, automations not paused, and an explicit approval.
5. **Never double-send.** One order per (household, ISO week, recipient), enforced by a
   UNIQUE idempotency key that is also sent to the provider. Unknown outcomes on a
   non-idempotent provider stop for a human.
6. **Never place a real paid order in development or tests.** The Lob adapter refuses a
   `live_` key when `NODE_ENV=test`; tests stub `fetch`.
7. **It must run without a Claude Code session.** One Node process: API, SQLite, durable
   job queue, scheduler.

## Design direction

Warm, timeless, editorial, premium, personal, calm, nostalgic, understated — photography
books, Kinfolk, Artifact Uprising, independent stationery. Warm ivory paper, ink, one
terracotta accent. Cormorant Garamond for display, Hanken Grotesk for interface text.
Generous whitespace; photographs are the only strong colour. Avoid: generic SaaS
dashboards, gradients, purple "AI" styling, cards-and-borders everywhere, gamification,
clutter. It must be a pleasure on an iPhone (bottom tab bar, 44 px targets, 16 px inputs,
safe-area insets). The design system is `web/src/styles.css`; reuse it rather than adding
one-off styles.

## Architecture in one screen

```
shared/            isomorphic TypeScript used by server, browser and tests
  types.ts           the domain model
  postcard/          specs (print sizes), templates (9 designs), text (outlined type),
                     render (design → render plan → SVG), select (automatic design choice)
  i18n.ts address.ts
server/src/
  index.ts           createContext() — an isolated instance; start() — the process
  db/                SQLite (better-sqlite3), embedded migrations
  storage.ts         private object storage (local disk; interface ready for S3)
  media/             ingest (hash, dedupe, tombstones, Live Photos), process (HEIC, EXIF,
                     derivatives, perceptual hash, duplicate groups)
  curation/          provider interfaces; Anthropic, Local and Demo implementations;
                     look → score → choose, with explanations
  pipeline.ts        the weekly run, approval, replace/reshuffle/rewrite
  postcards/         persistence, 300-dpi rasteriser, PDF
  fulfillment/       adapter interface, Simulated, Lob, routing by country, orders
  jobs/              durable queue, scheduler (Europe/Lisbon-aware, catches up after downtime)
  notify.ts costs.ts settings.ts auth.ts recipients.ts
  api/               Fastify routes
  demo/              synthetic household: illustrated scenes, fixtures, seeded history
web/src/           React + Vite. postcard.tsx renders cards with the *same* renderer as print.
companion/         Mac folder-sync script, PhotoKit exporter (Swift), Shortcut notes
docs/              guides and the verified research behind integration choices
```

The reusable engine is: **photo ingestion → AI curation → story generation → template
rendering → approval → fulfilment → archive**. Each stage sits behind an interface
(`VisionProvider`, `StoryProvider`, `FulfillmentAdapter`, `Storage`) and every row is scoped
by `household_id`, which is the path to Afterglow Family / Travel / Hospitality /
Experiences. Do not build those yet; do not let them leak into the personal product.

## Decisions worth knowing

- **Text is outlines.** opentype.js lays out text and emits SVG paths, so preview and
  print are identical and no font is needed at raster time. We do our own glyph run and
  path serialisation in `shared/postcard/text.ts` because opentype.js's substitution engine
  throws on some fonts and its path optimiser can emit `NaN`. Don't "simplify" this back.
- **A design is spec-independent.** Templates are functions of geometry, so the same design
  renders for Lob 4×6, A6, or anything added to `PRINT_SPECS`.
- **One edition per ISO week.** Re-running a week updates it; edited or approved cards are
  never overwritten unless forced.
- **Apple Photos has no cloud API.** The supported routes are a dedicated "Afterglow" album
  read on the Mac via PhotoKit, or an iPhone Shortcut — both post to `/api/ingest`. The
  server de-duplicates by content hash and keeps tombstones so deletions stay deleted.
  We never read Photos' internal database (so no osxphotos).
- **Lob is the first real printer** (US-printed, test mode, idempotency keys). It needs a US
  return address to mail abroad. Denmark has a real delivery-reliability caveat after
  PostNord stopped letter delivery. See `docs/FULFILLMENT.md` and `docs/research/`.
- **Claude models** default to `claude-opus-5-5` (analysis at low effort, writing at medium);
  a week costs cents because only ≤512 px thumbnails are sent and each photograph is
  analysed once. Refusals fail closed: the photograph is held for a human.

## Working here

```
npm install
npm run dev          # API on :8787, web on :5173
npm test             # vitest — no network, no real orders
npm run typecheck
npm run build && npm start
```

- Verify UI changes in a browser at 1440×900 and 390×844 (`node e2e/shots.mjs`).
- Keep `docs/` truthful: every integration is labelled working / written-but-untested /
  proposed. If you change what is real, change the label.
- Roadmap and known limitations: `README.md`. Self-assessment with evidence:
  `docs/EVALUATION.md`.
