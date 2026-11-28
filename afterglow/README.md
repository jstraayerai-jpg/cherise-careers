# Afterglow

**Life happens. Memories arrive.**

You take photographs the way you always do. Each week Afterglow chooses the ones that
mattered, designs a postcard, writes a few warm lines in the recipient's language, and —
once you have had a thirty-second look — has it printed and posted to the people who love
them. Everything is kept in a private timeline.

**Capture → Collect → Curate → Create → Approve → Deliver → Preserve**

> New here? Open [`docs/GETTING_STARTED.md`](docs/GETTING_STARTED.md): a checklist from a
> fresh checkout to a real postcard in your mother's letterbox.

## Run it

Requires Node 22 or newer.

```bash
npm install
npm run dev          # API on http://localhost:8787, app on http://localhost:5173
```

Open <http://localhost:5173> and choose **Explore the demonstration** — an invented family
with illustrated "photographs", three made-up recipients and nine weeks of history. Nothing
in it is real, and nothing in it can print, post or call an AI.

Then choose **Set up your household** to start your own.

```bash
npm test             # 354 automated tests (no network, never a real order)
npm run typecheck
npm run build && npm start     # production build, served on :8787
npm run test:e2e     # browser walk-through of a running instance (needs Playwright)
npm run test:a11y    # axe-core accessibility audit of every screen
npm run demo:seed    # build the demonstration ahead of time
```

Configuration is in `.env` — copy [`.env.example`](.env.example). **With no keys at all it
works**: curation falls back to a local ranking and every order is simulated.

## What is real and what is simulated

Afterglow never presents a simulation as the real thing. Simulated and provider-test
orders wear a striped tag in every list, and their ids start with `SIM-`.

| Capability | Status |
|---|---|
| Web app (all nine sections), accounts, private storage | **Working**, tested in a browser at desktop and phone sizes |
| Upload from a browser | **Working** in desktop and emulated-phone browsers. The iPhone's Photos picker has not been tried on a physical phone |
| HEIC decoding, EXIF dates, metadata stripping, duplicate & burst grouping, Live Photo pairing | **Working**, covered by tests with generated files. Reading the capture date from a genuine iPhone HEIC is unverified (the upload time is used if it cannot be read) |
| Ingest API with scoped tokens (`/api/ingest`) | **Working**, covered by tests |
| Mac folder sync (`companion/afterglow-sync.mjs`) | **Working** — tested on Linux against a live server; not yet run on macOS |
| Mac PhotoKit exporter (reads your "Afterglow" album) | **Written against Apple's documentation; never compiled or run.** Expect small fixes on first build |
| iPhone Shortcut | **Documented recipe**; parts of it are unverified on a device (marked in the guide) |
| Curation without AI (favourites, notes, variety, sharpness) | **Working** |
| Curation and writing with Claude | **Implemented**; exercised with stub providers in tests. **Not yet run against the live API** (no key in the build environment) |
| Postcard design, live preview, crop, 9 templates × 2 orientations, 3 languages | **Working** |
| Print-ready export (PDF, 300 dpi, bleed, trim box) | **Working**, pixel sizes covered by tests |
| Weekly schedule, durable jobs, retries, catch-up after downtime | **Working**, covered by tests |
| Simulated printer | **Working** (it is a simulation) |
| Lob — real printing and USPS post | **Implemented**, including test mode and idempotency; verified against a stubbed API. **Never run against Lob's servers** |
| Print.one / EchtPost (EU printing for Denmark) | **Not built.** Researched in `docs/research/` |
| Notifications: in-app | **Working** |
| Notifications: Slack, ntfy, signed webhook | **Implemented**; not exercised against the real services |
| Digital delivery by email, annual yearbook, memory films | **Not built** |

## The sections

- **Home** — what state the week is in, in one sentence; the card that is waiting; what needs you.
- **This week** — the review. Turn the card over, see why each photograph was chosen,
  replace one, edit the message, approve everyone or one person, or skip.
- **Memory inbox** — every photograph and video; private / may be shared / on hold.
- **Timeline** — the yearbook: months, weeks, milestones, the postcards that went out.
- **Postcard studio** — nine designs, crop, paper, lettering, language, print files.
- **Recipients** — who gets post, how often, in which language and tone.
- **Delivery & automation** — the schedule, every order and job, retry, spending limit, pause.
- **Costs** — AI, storage, print, postage; per person; a frequency calculator.
- **Settings & privacy** — consent, what AI may see, tokens for your devices, printers, your data.

## Documentation

| | |
|---|---|
| [`docs/GETTING_STARTED.md`](docs/GETTING_STARTED.md) | Checklist to the first real postcard |
| [`docs/APPLE_PHOTOS.md`](docs/APPLE_PHOTOS.md) | Getting photographs in from an iPhone and a Mac |
| [`docs/FULFILLMENT.md`](docs/FULFILLMENT.md) | Printing and post: Lob, Denmark, costs, safeguards |
| [`docs/PRIVACY.md`](docs/PRIVACY.md) | What is protected, what is not, GDPR notes |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | How it is built and why |
| [`docs/API.md`](docs/API.md) | API, webhooks, connecting an assistant |
| [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) | Running it unattended; backups |
| [`docs/EVALUATION.md`](docs/EVALUATION.md) | Self-assessment against 14 criteria, with evidence |
| [`docs/research/`](docs/research/) | The verified research behind the Apple and printing choices |
| [`CLAUDE.md`](CLAUDE.md) | Project context for future development sessions |

## Credentials and environment

| Variable | What for | Where to get it |
|---|---|---|
| `ANTHROPIC_API_KEY` | AI curation and message writing (optional) | <https://platform.claude.com> |
| `LOB_API_KEY` | Printing. `test_…` renders proofs only; `live_…` is real post | <https://dashboard.lob.com> |
| `AFTERGLOW_ALLOW_LIVE_ORDERS` | Must be `true` for a `live_` key to be used | you |
| `AFTERGLOW_BASE_URL` | The address you open the app at | you |
| `AFTERGLOW_DATA_DIR` | Where the database and photographs live | you |

Notification addresses (Slack, ntfy, webhook), the weekly schedule, routing and the
spending limit are set in the app, not in the environment.

## Known limitations

- **The Apple Photos companion has not run on a Mac.** The sync script is tested; the
  PhotoKit exporter is untested Swift. Until you have built it once, use upload or the Shortcut.
- **No real AI or printer call has been made.** Both integrations are complete and tested
  against stubs, but the first live call will be yours. Rehearse with a Lob `test_` key and
  check the proof before going live (see the checklist).
- **Denmark is slow and occasionally unreliable** since PostNord stopped delivering letters,
  whatever printer is used. Lob can mail there only with a US return address.
- **Lob's price is an estimate.** The API returns no price; Afterglow shows the list price.
- **One account per household.** No second parent login, no two-factor authentication.
- **Videos are archived, not used.** No film or highlight generation.
- **Messages without AI are plain.** They restate your own notes in a fixed sentence and
  are not translated.
- **Live Photos keep their moving half only when both files are uploaded** (the Mac route);
  a Shortcut sends the still.
- **Faces are not detected.** Cropping follows a general attention estimate, or the AI's
  focus point when available; adjust in the studio if a crop is off.
- **Storage is local disk.** Back up the data folder.
- **Emoji and non-Latin scripts** are dropped from printed text (the card typefaces cover
  English, Danish and Portuguese; other Latin letters are transliterated, so "Michał"
  prints as "Michal").
- **The timeline is organised by month, week, milestone and postcard** — not yet by event
  or by family member.

## What is left to do

1. Build and run the PhotoKit exporter on the Mac; fix whatever the compiler finds.
2. First live calls: Claude (check descriptions for restraint) and Lob test mode (check the proof).
3. An EU printer adapter (Print.one or EchtPost) for Denmark and Portugal.
4. Deploy somewhere always-on; set up off-site backups.
5. Email delivery of the digital copy; a second parent login.
6. Yearbook: monthly collections exist as timeline chapters; the printed annual book does not.

## Roadmap

- **Now — the personal product.** One household, weekly postcards, private timeline.
- **Next — Afterglow Family.** Second parent, digital copies for relatives, monthly
  summaries, the printed annual yearbook, letters and voice notes kept for the child.
- **Later — Afterglow Travel.** Shared trip albums, automatic recaps, trip postcards, books.
- **Later — Afterglow Hospitality / Experiences.** Guest-consented photographs turned into a
  posted keepsake after checkout or a surf session. Same engine, different ingestion and
  consent. Needs the legal groundwork in `docs/PRIVACY.md` first.

The engine underneath is already shaped for these: *ingestion → curation → story →
rendering → approval → fulfilment → archive*, each behind an interface, every record scoped
to a household.
