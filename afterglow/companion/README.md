# Afterglow companion — getting photographs from Apple Photos to your server

Apple offers no cloud API to a person's iCloud Photos library, so something has to run on a
device you own, read the photographs you chose, and post them to Afterglow's ingest
endpoint. This folder holds those pieces. The parent-facing guide is
[`docs/APPLE_PHOTOS.md`](../docs/APPLE_PHOTOS.md); the research behind every choice is
[`docs/research/apple-photos-ingestion.md`](../docs/research/apple-photos-ingestion.md).

```
iPhone ──iCloud Photos──▶ Mac: album "Afterglow"
                              │  photokit/AfterglowExport.app   (PhotoKit, read-only)
                              ▼
                        ~/Pictures/Afterglow Export/            (plain files)
                              │  afterglow-sync.mjs             (hash, ask, upload new ones)
                              ▼
                        POST https://your-afterglow/api/ingest  (Bearer agl_ingest_…)
```

## What is here, and how far each piece has been taken

| Piece | What it is | Status |
|---|---|---|
| `afterglow-sync.mjs` | Zero-dependency Node 20+ script: sends a folder's photographs and videos to Afterglow, once each. | **Tested** on Linux against a running Afterglow server (list below). Uses nothing platform-specific, but has **not been run on macOS**. |
| `photokit/` | Swift PhotoKit exporter packaged as a minimal `.app`, its build/install scripts and a LaunchAgent. | **Written against Apple's documentation, not yet compiled or run** — expect to fix small things on first build. |
| `applescript/export-album.applescript` | Manual fallback using Photos' scripting dictionary. | **Not run.** Fallback only; known reliability limits. |
| iPhone Shortcut | Built by hand in the Shortcuts app; steps are in `docs/APPLE_PHOTOS.md`. | **Not run on a device.** Each step carries the research's verification mark. |

The server side these talk to (`/api/ingest`, `/api/ingest/check`, `/api/ingest/ping`,
de-duplication by content hash, tombstones for deleted photographs, Live Photo pairing,
HEIC decoding) is part of Afterglow itself and is exercised by the tests below.

## `afterglow-sync.mjs`

```
node afterglow-sync.mjs --dir "~/Pictures/Afterglow Export" --url https://your-afterglow --token agl_ingest_…
node afterglow-sync.mjs --help
```

Settings come from flags, then `AFTERGLOW_URL` / `AFTERGLOW_TOKEN` / `AFTERGLOW_DIR` /
`AFTERGLOW_CONTRIBUTOR`, then `~/.config/afterglow/config.json` (written private, mode 600,
by `--save-config`; the script warns if others can read it).

Each run: walk the folder → fingerprint new or changed files (SHA-256, streamed) → ask the
server which fingerprints it already holds → upload only the rest, one file per request,
three at a time, a Live Photo's still before its video → remember the outcome so the next
run does not even re-hash.

Things it is careful about:

- **It only reads.** It never deletes, moves or modifies a file in the folder.
- **Nothing is sent twice.** Local memory first, then the server's `/api/ingest/check`, and
  finally the server's own content-hash check on upload. Identical bytes under two names
  are sent once.
- **Deletions stay deleted.** A photograph you removed in Afterglow is recognised
  (`previously_deleted`) and left out.
- **Outages cost nothing.** Network errors, 5xx and 429 are retried with backoff (honouring
  `Retry-After`); if the server stays unreachable the run exits with code 2 and the next
  run picks up exactly where this one stopped.
- **A revoked or wrong token** stops the run at once with a plain explanation (exit 3).
- **Half-written files wait.** A file modified in the last couple of seconds is re-checked
  and skipped until it holds still; dot-files (including the exporter's `.name.partial`) are
  ignored.
- **Large videos are streamed** from disk. The multipart body is written by hand because
  `FormData` + `Blob` buffers the whole file, and redirects are refused on uploads because
  following them makes `fetch` keep a second copy in memory. Measured: a 746 MB video
  uploads with a peak of about 107 MB resident memory.
- **Plain `http://` is refused** except to this computer, unless `--allow-insecure`.
  Redirects are reported, never followed — the token is not sent to another address.
- **One run at a time** per folder (a lock file beside the state).

Exit codes: `0` fine · `1` some files could not be uploaded · `2` server unreachable ·
`3` token refused · `64` bad usage.

Other flags: `--watch` (sync on folder changes and every `--interval` minutes),
`--dry-run`, `--rescan` (forget local memory and ask the server about everything),
`--no-check` (skip the duplicate question; the server sorts it out), `--concurrency`,
`--state`, `--config`, `--contributor`, `--quiet`.

### What was tested (Linux, Node 22, real Afterglow server on localhost)

| Scenario | Result |
|---|---|
| Dry run | Lists 8 uploads, sends nothing, writes no state |
| First sync of 9 media files (4 JPEG, 1 PNG, 1 real HEVC HEIC, 1 MP4, a JPEG+MOV Live pair, one byte-identical copy) plus an empty file, a text file and a dot-file | 8 uploaded, the copy sent once, 2 ignored; server shows 7 items, all processed, HEIC decoded, the MOV attached as the Live half |
| Immediate re-sync | 0 uploads, no re-hashing; `--quiet` prints nothing |
| One file's contents changed | Exactly that file uploaded |
| A photograph deleted in Afterglow, then `--rescan` | Not re-imported: reported as already known |
| Same, with `--rescan --no-check` | Server answers `previously_deleted`; script reports it and remembers |
| HEIC still + MOV Live pair, then `--rescan` | Pair attached; clip not re-sent |
| Wrong token / revoked token | Exit 3 with the explanation |
| Server not running / unknown host | Exit 2, "nothing is lost" |
| Server stopped between runs, then restarted | The pending file is uploaded on the next run |
| `--save-config` (flags and env), config readable by others | File written 600; warning when 644 |
| `--watch` | New file uploaded within ~5 s; a second sync defers to the running one; clean stop on SIGTERM |
| A file still being written | Skipped as "still being written" |
| 746 MB video | Uploaded, ~107 MB peak memory |
| Unicode and quote characters in a file name | Uploaded |
| Stand-in server: 503 twice then success · 429 with Retry-After · no `/check` endpoint · 308 redirect · 413 too large · 502 mid-run | Retried and succeeded · waited and succeeded · fell back to upload-and-dedupe · refused with the new address · remembered, not retried · exit 2 with progress kept |

Not tested: running on macOS itself; `fs.watch` on APFS; behaviour over a slow or metered
uplink; files larger than the server's 800 MB limit.

### Known gap (server side)

When the server attaches a Live Photo's video to its still, it does not record the clip's
own fingerprint. The script remembers such clips locally (even across `--rescan`), but a
**different** computer — or this one after its memory file is deleted — will upload the clip
again and the server will file it as a separate, private video. It is harmless and easy to
delete, and fixing it properly belongs in the server (`server/src/media/repo.ts`, the Live
Photo branch of `ingestFile`, and `/api/ingest/check`).

## `photokit/` — the Mac exporter (recommended route)

> **Written against Apple's documentation, not yet compiled or run — expect to fix small
> things on first build.** It could not be built where it was written (no Swift, no macOS).

- `Sources/main.swift` — one file, public PhotoKit API only. Finds the album by title
  (`PHAssetCollection.fetchAssetCollections` + `localizedTitle` predicate), and for each
  asset not in its ledger writes the photograph — and a Live Photo's paired video under the
  same base name — with `PHAssetResourceManager.writeData(for:toFile:options:)` and
  `isNetworkAccessAllowed = true`, so originals that are only in iCloud are downloaded.
  By default it exports what you see in Photos (the edited rendition when there is one);
  `--originals-only` exports the untouched file. Files are written under a dot-name and
  renamed when complete; each file's modification date is set to the capture date.
  The ledger (`~/Library/Application Support/Afterglow/exported.json`) is keyed by local
  identifier; on macOS 13+ a `PHPersistentChangeToken` lets a run exit immediately when
  Photos reports no changes. Exit codes: `0` done · `2` access denied · `3` access is
  "limited" (albums cannot be read that way) · `4` album not found · `5` some items failed.
- `Info.plist` — bundle identifier `app.afterglow.photos-exporter`, the
  `NSPhotoLibraryUsageDescription` shown in the prompt, `LSUIElement` (no Dock icon).
- `build.sh` — `swiftc` → `build/AfterglowExport.app`, signed ad hoc by default.
  `--no-change-token` compiles without the change-token code if your SDK rejects it.
- `install.sh` — copies the app to `~/Applications`, the script and job to
  `~/Library/Application Support/Afterglow`, asks for your server address and token (stored
  in `~/.config/afterglow/config.json`, mode 600), launches the app once so macOS shows the
  Photos prompt, then writes and loads the LaunchAgent (login + hourly).
- `run-sync.sh` — the job: export, then sync; logs to `~/Library/Logs/Afterglow/sync.log`.
- `uninstall.sh` — removes the schedule; `--purge` also removes the app, ledger, saved
  token and logs. Never touches the export folder or the Photos library.
- `app.afterglow.sync.plist.template` — a readable copy of the LaunchAgent the installer
  generates (it must be created locally: launchd refuses quarantined property lists on
  recent macOS).

### Signing, and why it matters

macOS ties a privacy grant to the app's code-signing identity. An **ad hoc** signature
changes with every build, so after a rebuild macOS forgets the Photos permission and asks
again (Apple TN3127). Build once and it is fine. For a stable identity use a free
**Apple Development** certificate (Xcode → Settings → Accounts → Manage Certificates) or a
self-signed code-signing certificate, and pass it to the build:

```
security find-identity -v -p codesigning
AFTERGLOW_SIGN_IDENTITY="Apple Development: you@example.com (TEAMID)" ./build.sh
```

No paid developer membership is needed for either.

### On-device checklist (first time on a real Mac)

1. `./build.sh` compiles. If it fails on the change-token code, `./build.sh --no-change-token`.
2. Double-click `build/AfterglowExport.app` (or run `install.sh`): the Photos prompt
   appears with the usage text; choose full access.
3. `build/AfterglowExport.app/Contents/MacOS/afterglow-export --verbose --max 3` exports
   three items of the album; HEIC stays HEIC; a Live Photo yields two files with one base name.
4. With *Optimise Mac Storage* on, an item whose original is only in iCloud is listed and
   downloaded (Apple's documentation says yes; one third-party report says such items are
   invisible — this is the test that settles it).
5. A second run exports nothing ("already exported"), and with no library changes exits at
   the change-token gate.
6. Edit a photograph in Photos → the next run exports the new rendition.
7. `install.sh`, then log out and in: `~/Library/Logs/Afterglow/sync.log` shows a run that
   was **not** refused Photos access. If it was, set `AFTERGLOW_EXPORT_VIA_OPEN=1` in
   `~/Library/Application Support/Afterglow/settings.env` and try again.
8. Rebuild with the same signing identity: no new Photos prompt.
9. Add a photograph to the album on the iPhone; note how long until it reaches the Mac and
   then Afterglow's inbox.
10. Remove Photos permission in System Settings → the log explains it (exit 2), nothing else breaks.

## `applescript/export-album.applescript` — manual fallback

Exports the whole album, originals, into a new dated sub-folder each time; then run
`afterglow-sync.mjs` on the parent folder. Re-exports are harmless (content-hash
de-duplication) but use disk space. iCloud-only originals are reported to fail on some
macOS versions; Live Photo videos are unverified. See the header of the script.
