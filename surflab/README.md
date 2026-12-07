# SurfLab

A private, mobile-first surf coaching notebook: what to work on before a session, a dictation-friendly session log, a source-linked knowledge base, a skill map that changes only by the surfer's hand, a grounded coach, and the foundation for footage review.

Personal coaching material is **not** in this repository (it is public). It is loaded at runtime from a private pack file. See `private/README.md`.

## Run it

```bash
npm install
npm run dev          # http://127.0.0.1:5180 (open on a phone via your LAN or a tunnel)
```

Everything works with no credentials: data is stored in the browser (IndexedDB), and the coach and the session structurer have offline engines.

| Feature | Without configuration | With configuration |
|---|---|---|
| Briefing, logging, knowledge, progress, footage tagging, backup | Live, on the device | — |
| Session structuring, item extraction, coach | Offline rules (labelled) | AI via `ANTHROPIC_API_KEY` on the server |
| Sync across devices | Off (move data with a backup file) | Supabase: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, run `supabase/migrations/001_surflab_records.sql` |
| Visual Intelligence Pipeline | Not connected (interface in `src/data/vip.ts`) | Needs the pipeline's endpoint or export format |

### AI (optional)

Put keys in `.env.local` (gitignored):

```
ANTHROPIC_API_KEY=...
SURFLAB_MODEL=claude-opus-5-5        # optional
SURFLAB_ACCESS_TOKEN=a-long-passphrase  # required on any hosted deployment
```

The key stays on the server (`server/ai/*`, served by the Vite dev/preview middleware or `api/ai/[task].ts` on Vercel). The browser only ever sends the passphrase. Every AI answer is re-checked in the client: citations must point to real records, "verbatim" must be verbatim, and evidence kinds cannot be upgraded (an AI reading never becomes a coach observation).

## Test

```bash
npm test             # unit: domain rules, store persistence, sync, AI contract and validation
npm run test:e2e     # Playwright on an iPhone-sized viewport
npm run typecheck
PACK=private/your-pack.json npx vitest run scripts   # check a private pack: provenance rules and a privacy scan
```

## Layout

- `src/domain/` pure logic: types, taxonomy and skill graph, briefing ranking, offline structurer and coach, search, evolution suggestions, backup format, analyzer import
- `src/data/` IndexedDB store, sync, AI client with validation, file import, VIP seam
- `src/screens/` Today, Log, Coach, Knowledge, Progress, Footage, Settings
- `server/ai/` provider interface, Anthropic provider, prompts, request handler
- `docs/ARCHITECTURE.md` design and decisions

## Privacy

No public deployment of personal data. If hosted, deploy privately (e.g. Vercel with deployment protection), set `SURFLAB_ACCESS_TOKEN`, and keep footage on the device (it never syncs). Backups are plain JSON: store them privately.
