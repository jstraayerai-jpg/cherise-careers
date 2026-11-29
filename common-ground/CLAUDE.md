# Common Ground

A private, invite-only, mobile-first web app in which two parents work through
a guided workshop, write down what they agree, approve it separately, and keep
the result as a family handbook. React + TypeScript + Vite + Tailwind, with
Supabase for auth, Postgres and private photo storage.

This folder is self-contained. It currently sits inside an unrelated, **public**
repository; it can be lifted out unchanged (`git subtree split --prefix=common-ground`).

## Rules that are not negotiable

1. **No private family content in git.** The repository is public. Real names,
   the family's documents and any content pack built from them stay in
   `source-material/` (git-ignored) or in the database. Tests and demos use the
   fictional pack in `src/domain/sample.ts`. Check `git status` before committing.
2. **Never treat silence, inactivity or one person's approval as agreement.**
   An agreement becomes active only when both members have approved the same
   revision. This is enforced in the database (`private.guard_agreement_version`),
   not just in the UI. Do not add shortcuts, auto-approval, reminders that
   pressure, or "approve on behalf of".
3. **Approved wording is immutable.** Changing an agreement means a new version
   (an amendment). The active version stays in force until both approve the new one.
4. **Document 1 is the authority on who owns what.** The Household
   Responsibility Agreement is stored verbatim and its allocation is never
   edited by the app. The meeting transcript is background and never overrides
   it. Everything else from the source documents is a draft until both approve.
5. **This is not a surveillance or scoring tool.** No activity feeds, read
   receipts, "last seen", streaks, badges, scores, or per-person completion
   statistics. Progress is described in words, per topic, not per person.
6. **Safety and privacy never depend on mutual approval.** Either person can
   export everything, and can have the data deleted, without the other's
   consent (there is a seven-day notice so the other can keep a copy). The app
   tells people not to record safety plans here.
7. **Nothing leaves the household.** No analytics, ads, third-party fonts or
   scripts, public links, or calls to external AI services with household data.
8. **The service-role key never goes near the frontend.** Only
   `VITE_SUPABASE_URL` and the publishable/anon key are used in the browser.

## Layout

```
src/domain/     Pure logic, no I/O: document parser, content packs, decision
                states, responsibility builder, schedule blocks, handbook +
                Markdown export, backup format, fictional sample content.
src/data/       Supabase client, every read/write (api.ts), session and
                household providers, error messages.
src/screens/    One file per screen. useTopicDraft.ts is the autosave and
                conflict logic.
src/ui/         Small shared components.
supabase/migrations/   1 schema + invariants, 2 privileges/RLS/storage,
                       3 workflow functions, 4 restore.
supabase/tests/        Security and workflow tests against the local stack.
tests/e2e/      Playwright: two browser contexts acting as the two parents.
source-material/       Private documents (git-ignored). See its README.
```

## How decisions work

Each topic has agreement **versions** (`agreement_versions`):

* `draft`: the shared working draft. At most one open version per topic.
* `deferred` / `declined`: the same open version, set aside or declined by
  either person, with an optional note. Either can pick it back up.
* `active`: approved by both. At most one per topic.
* `superseded`: an earlier active version, kept as history.

`revision` increases on every content change, and every content change deletes
the approvals on that draft. An approval names the revision it approves. All
writes go through SQL functions (`save_draft`, `approve_version`,
`set_disposition`, ...); clients have no direct write access to these tables.
`save_draft` takes the revision the client was editing: if someone else saved
first it returns `conflict` and the UI shows both versions.

Topic types (`decision_type`): `principle`, `responsibility`, `schedule`,
`rule`, `photo_standard`, `open_text`. Structured data lives in the version's
`details` JSON (`src/domain/types.ts` → `Details`).

## Content

Source material enters a household as a **content pack** (`src/domain/pack.ts`),
imported with `import_content()`. Importing is additive and safe to repeat:
documents and the allocation are written once; a topic is refreshed only while
nobody has started on it.

* Document 1 → `buildPackFromAgreement()`: the verbatim document, all areas,
  one `responsibility` topic per **Joint** area (module 2) and one `schedule`
  topic per **Discuss** area (module 3). Topic keys: `protocol-<slug>`,
  `arrangement-<slug>`.
* Documents 2 and 3 have **not been supplied yet**. When they are, convert them
  to a pack JSON by hand, word for word, reusing the keys above where the
  workshop covers the same area, and keep the file in `source-material/`.
  The one built-in principle (`FOUNDING_PRINCIPLE` in `pack.ts`) paraphrases
  the product brief; replace its wording with document 2's under the same key.

## Running

```
npm install
npm run db:start      # local Supabase in Docker (database, auth, storage)
npm run db:env        # writes .env.local / .env.e2e / .env.test.local
npm run dev           # http://127.0.0.1:5173

npm test              # unit tests (pure logic)
npm run test:db       # RLS, storage and workflow tests against the local stack
npm run test:e2e      # Playwright, builds with sample content enabled
npm run typecheck
```

`npm run db:reset` re-applies the migrations to a clean local database. In a
sandbox where the Docker daemon is not running, start it first (`dockerd &`).
`db:start` pulls images from Docker Hub (`SUPABASE_INTERNAL_IMAGE_REGISTRY`).

Whenever you change SQL, run `npm run test:db`. Whenever you change the
decision screen or `useTopicDraft.ts`, run `npm run test:e2e`.

## Conventions

* Database rows are used as they come (snake_case); there is no mapping layer.
* Errors from SQL are raised as `cg:<code>` and translated in `src/data/errors.ts`.
* Copy is plain, warm and second-person. Describe states in words
  ("Set aside for later"), never with scores or colour alone.
* Interactive elements are at least 44px tall; the responsive test enforces it.
* The first account to sign up claims the instance; after that sign-up needs an
  invitation (database trigger on `auth.users`). Keep "Confirm email" on in the
  hosted project: invitations are bound to a verified address.
