# Connecting Apple Photos to Afterglow

You keep taking photographs on your iPhone exactly as you do now. This guide sets up the
quiet path from your Photos library to your own Afterglow.

## The idea: one album

**Make an album in Photos called `Afterglow`.**

Adding a photograph to that album is how you say *"this one may be shared."* Nothing else
in your library is ever looked at, copied or sent — not by the Mac helper, not by the
Shortcut. If a photograph is not in the album, Afterglow does not know it exists.

- On the iPhone: Photos → Albums → **+** → New Album → `Afterglow`. To add a photograph:
  open it → Share (or **…**) → **Add to Album** → Afterglow. It takes two taps.
- Once a photograph reaches Afterglow it arrives marked *may be shared*, because putting it
  in the album was your decision. (You can change that default in Afterglow → Settings →
  Privacy.) You still approve every postcard before anything is printed.

There is no way around having something run on a device you own: **Apple provides no cloud
service through which another program can read your iCloud Photos.** We also do not read
Photos' internal database files — only Apple's public, permission-gated interfaces.

## Which setup?

| | Setup | Good for | Honest status |
|---|---|---|---|
| **A** | **Mac companion** (recommended) | You have a MacBook that is opened at least once a week. Best fidelity: full-resolution originals, Live Photos with their motion, videos. | The uploader is **tested**. The small Mac app that reads the album is **written but not yet compiled or run on a Mac** — expect a few minutes of fixing on first build. |
| **B** | **iPhone Shortcut** | No Mac needed. Also the way a second parent contributes from their own phone. | **Not run on a device.** Every step below is marked with how well it is verified. Several important behaviours are unknown until you try it. |
| **C** | **Upload in the app** | Always works. Use it today, and as the fallback whenever A or B misbehaves. | **Works and is tested.** |

You can use more than one. Afterglow recognises a photograph it has already received by
its contents, so sending the same picture twice — from two setups or two people — never
creates a second copy.

### First: create an ingest token (needed for A and B)

1. Open Afterglow → **Settings** → **Connect your photographs**.
2. Create a token. Name it after the device ("MacBook", "Dad's iPhone") and, if you like,
   give a contributor name — it is shown beside each photograph in the inbox.
3. Copy the token (`agl_ingest_…`). **It is shown once.** It can only *add* photographs; it
   cannot read or change anything, so a leaked token cannot expose your archive. You can
   revoke it on the same screen at any time.

Use a separate token for each device and each person, so one can be revoked without
disturbing the others.

---

## A. The Mac companion (recommended)

**What happens:** iCloud Photos brings your `Afterglow` album to the Mac. Once an hour (and
when you log in) a small app copies anything new in that album into a folder, and a script
sends that folder to your Afterglow. Photographs you already sent are skipped.

**You need:** a Mac signed in to the same Apple Account with **iCloud Photos on**
(Photos → Settings → iCloud); macOS 12 or newer (macOS 13 or newer for the fastest
incremental runs); [Node.js](https://nodejs.org) 20 or newer; and Apple's command line
tools (`xcode-select --install`).

**Set it up** (Terminal, in the Afterglow project folder):

```
cd companion/photokit
./build.sh        # builds AfterglowExport.app
./install.sh      # asks for your Afterglow address and token, then asks macOS for Photos access
```

- When macOS asks whether **AfterglowExport** may access your photos, choose **Allow Full
  Access**. "Selected Photos" does not work: Apple does not let an app read an album with
  limited access. The app only ever reads the `Afterglow` album and never changes your library.
- Photographs are copied to `~/Pictures/Afterglow Export`. The log is
  `~/Library/Logs/Afterglow/sync.log`.
- To run it immediately: `launchctl kickstart -k gui/$(id -u)/app.afterglow.sync`
- To remove it: `./uninstall.sh` (add `--purge` to remove the app and the saved token too).

> **Status of this route.** `afterglow-sync.mjs` (the part that uploads) is tested against a
> real Afterglow server — first sync, re-sync, changed files, deleted photographs, HEIC,
> Live Photo pairs, large videos, outages, a revoked token. It was tested on Linux, not yet
> on a Mac. **The Swift app, the installer and the scheduled job have not been compiled or
> run**: they were written against Apple's documentation. `companion/README.md` has a
> ten-step checklist for the first real run.

**Things worth knowing**

- **macOS may ask for Photos access again after you rebuild the app.** macOS ties the
  permission to the app's signature, and the default ("ad hoc") signature changes with
  every build. Build once, or sign with a free Apple Development certificate — see
  `companion/README.md`.
- **A background job can be refused Photos access without any prompt.** That is why the
  installer opens the app once while you are watching. If the log later says access is
  switched off, open System Settings → Privacy & Security → Photos and turn it on for
  AfterglowExport.
- **The Mac has to be awake, logged in and online** at some point for photographs to move.
  If it sleeps for a week, the next wake catches up; nothing is lost.
- **How quickly a photograph added on the iPhone reaches the Mac** depends on iCloud and
  has not been measured. On iOS 27, Photos has a *Sync Immediately → For Today* option
  that prioritises uploads (as described on Apple's support pages; not checked on a device).

**No-code stopgap on the Mac.** If you would rather not build anything, the Shortcut in
section B can also be created in Shortcuts on the Mac and scheduled there (Apple's
Shortcuts guide describes Time of Day automations on the Mac from macOS 26). It has the
same unknowns as the iPhone Shortcut.

**Manual fallback.** `companion/applescript/export-album.applescript` asks Photos to export
the album to a folder, after which you run `node companion/afterglow-sync.mjs --dir <folder>`.
It is unreliable for photographs whose originals are only in iCloud; treat it as a last resort.

---

## B. The iPhone Shortcut

A shortcut that finds recent photographs in the `Afterglow` album and posts each one to
your Afterglow, run automatically at a time you choose.

**How to read the marks.** None of these steps was run on a device. Each carries the
verification mark from our research:

| Mark | Meaning |
|---|---|
| **[P\*]** | Stated in Apple's Shortcuts guide — but we could only see that page as a search extract, so wording may differ slightly on your phone. |
| **[S]** | From third-party write-ups only. |
| **[I]** | Our inference from verified facts. |
| **[U]** | Could not be verified. Find out by trying. |

### One-time settings on the iPhone

| Step | Verified |
|---|---|
| Create the album `Afterglow` in Photos. | – |
| Settings → Privacy & Security → Photos → Shortcuts → **Full Access**. | [I] (Apple documents that limited access cannot read albums for apps; for Shortcuts itself this is inferred) |
| Settings → Shortcuts → Advanced → turn on **Allow Sharing Large Amounts of Data**. | [P\*] |
| For reliable originals, consider Settings → [your name] → iCloud → Photos → **Download and Keep Originals**. | [I]; how Shortcuts behaves with *Optimise iPhone Storage* is [U] |

### Build the shortcut

In the Shortcuts app, create a new shortcut named `Send to Afterglow` and add these actions:

| # | Action | Configure | Verified |
|---|---|---|---|
| 1 | **Find Photos** | Add Filter → **Album** **is** **Afterglow**. | [P\*] (Apple's example is "Album is Portrait") |
| | | Add Filter → **Date Taken** **is in the last** **8** **days**. Leave the combiner on **All**. | "is in the last": [S] only. All / Any: [P\*] |
| | | Sort by **Date Taken**. Limit off. | [S]; exact label [U] |
| 2 | **Repeat with Each** | Input: the Photos from step 1. | [P\*] |
| 3 | **Get Contents of URL** (inside the loop) | URL: `https://YOUR-AFTERGLOW/api/ingest` | [P\*] |
| | | Tap **Show More**. **Method**: **POST**. | [P\*] |
| | | **Headers** → **Add new header**: Key `Authorization`, Value `Bearer agl_ingest_…` (your token). | Headers control: [S] |
| | | Optional second header: Key `X-Afterglow-Source`, Value `shortcut` — the inbox then says the photograph came from the iPhone Shortcut. | Afterglow's side: tested. Shortcuts side: [S] |
| | | **Request Body**: **Form**. Add a new field, key `file`, value **Repeat Item**. | Form with file values: [S] quoting the action's own description; Apple lists Form [P\*]. Exact label of the field-type picker [U] |
| 4 | **End Repeat** | Added automatically with step 2. | [P\*] |

Notes, with the same honesty:

- Do **not** add a Content-Type header; Shortcuts sets it for a Form with files. [S]
- Do **not** add *Convert Image*. Afterglow reads HEIC. Converting changes the file and can
  drop its date. [S]
- Afterglow answers every upload with a short result, but do not branch on it inside the
  shortcut — reacting to responses in Shortcuts is reported as unreliable. [S] Check the
  inbox instead.
- Use the token only in *your* copy. If you share the shortcut with your partner, share it
  without the token and have them paste their own. [I]

### Run it once by hand

| Step | Verified |
|---|---|
| Run the shortcut from the Shortcuts app with the phone unlocked. | – |
| Answer the Photos access prompt, and the prompt to send items to your Afterglow address with **Always Allow**. | [S] |
| Open Afterglow → Inbox: the photographs from the album should be there. | Afterglow's side: tested |

### Make it automatic

| iOS | Steps | Verified |
|---|---|---|
| **iOS 27** | Open the shortcut → **Edit** → **Automation** → **Time of Day** → set the time and **Repeat** (Weekly on a chosen day, or Daily). | [P\*] |
| | **Edit** → **Info** → **Privacy** → turn on **Allow Running When Locked**. | [P\*] |
| | If the trigger shows a **Confirm Before Run** switch, turn it off. | [S] only |
| | Check whether the automation also appeared on your iPad or Mac, and leave it switched on on **one** device only. | Apple says automations now sync between devices [P\*]; reports say they arrive switched off [S]; the advice is ours [I] |
| **iOS 18–26** | Automation tab → new automation → **Time of Day** → **Run Immediately**; turn off **Notify When Run**; action: run `Send to Afterglow`. | [S]; Apple's older wording is *Ask Before Running* [P\*] |

Choose a time when the phone is usually unlocked, on Wi-Fi and charging — early evening,
say. Reports of skipped runs concentrate on locked, long-idle phones. [S] Afterglow prepares
the week's postcards on Sunday morning (Lisbon time, by default), so a daily run, or a
weekly run on Saturday evening, leaves room.

### Known limits of the Shortcut — read these

- **The date filter looks at when the photograph was *taken*, not when you added it to the
  album.** A photograph from three weeks ago that you add today is never sent. Neither
  Shortcuts nor any Apple interface exposes "date added to album". Either add photographs
  within a week of taking them and upload older ones by hand (setup C), or remove the date
  filter and keep the album small — every run then re-sends the whole album, which Afterglow
  de-duplicates but which costs time and data.
- **A missed run is not retried.** The 8-day window covers one missed weekly run; two in a
  row lose photographs unless you run it by hand. [I]
- **Live Photos probably arrive as stills only.** [S]
- **Whether you get the full-resolution original (and whether it is HEIC or a converted
  copy), especially with *Optimise iPhone Storage* on, is unknown.** [U] Check the first
  uploads in the inbox: open one and look at its size.
- **Long videos may fail.** There is no documented limit, but a request timeout of about a
  minute is reported. [S] Videos are archive-only in Afterglow anyway; postcards carry
  photographs.
- **Automations sometimes do not fire on a locked or idle phone**, and whether Photos can be
  read while locked is unknown. [S] / [U] Low Power Mode delays automations. [S]
- **Running twice is harmless.** If the automation runs on two devices, or you run it by
  hand as well, Afterglow recognises each photograph by its contents and keeps one copy.
  The second run only costs bandwidth. (This part is ours, and tested.)

---

## C. Upload in the app (works today)

Afterglow → **Inbox** → **Add photographs**. On the iPhone this opens your photo library;
pick as many as you like. Before uploading you choose *These may go on postcards* or
*Keep private*.

This is the dependable fallback: it needs no album, no Mac and no shortcut, and it is the
right way to add an older photograph that the Shortcut's date filter would skip. (Whether
iOS hands the browser the HEIC original or a JPEG copy is iOS's decision and was not
checked on a device; Afterglow accepts both.)

---

## More than one parent

- **Second phone:** give the other parent their own ingest token (with their name as the
  contributor) and have them build the same Shortcut with it, reading an `Afterglow` album
  in *their* Photos library. The inbox shows who each photograph came from, and either
  token can be revoked alone.
- **Same picture from both of you** — for example one AirDropped to the other — is kept
  once if the files are identical. If one copy was converted or edited along the way the
  bytes differ; Afterglow then groups them as near-duplicates and uses the better one.
- The Mac companion only sees the Photos library of the Mac account it runs in.
- iCloud **Shared Photo Library** and the redesigned **Shared Albums** in iOS 27 might make
  this simpler, but whether a program can read them reliably is unverified — see
  "Proposed, not built".

## What happens to…

| | Mac companion (A) | iPhone Shortcut (B) | In Afterglow |
|---|---|---|---|
| **HEIC** | The original file is copied as it is (Apple-documented). | Original or converted copy: [U]. | Decoded on the server; the original is kept in your archive. Tested with a real HEVC HEIC. |
| **Live Photos** | Still and video are exported with the same name and sent still-first. | Probably the still only. [S] | The video is attached to its photograph as one memory. Tested. |
| **Videos** | Sent as they are; large files are streamed (746 MB tested). | May time out. [S] | Kept in the private archive; never on a postcard. Limit 800 MB per file. |
| **Edited photographs** | The version you see in Photos is exported (use `--originals-only` for the untouched file). An edit after export sends the new look as a new photograph. | [U] | Each distinct file is a separate photograph. |
| **Optimise Storage** (originals only in iCloud) | The app asks Photos to download the original (Apple-documented; one third-party report disagrees — on the checklist). | [U] — consider *Download and Keep Originals*. | – |
| **Offline** (Mac asleep, phone without signal, server unreachable) | Nothing is lost. The next run sends whatever has not arrived. | A missed run is skipped; the 8-day window covers one. | – |
| **Permission revoked** | The log says so (and why); nothing else breaks. Re-enable under Privacy & Security → Photos. | The run fails or sends nothing [U]. Re-enable Photos access for Shortcuts. | Home shows when the last photograph arrived, so silence is visible. |
| **Token revoked** | The run stops with "did not accept this token". Create a new token and run `install.sh` again. | Uploads are refused. Paste a new token into the shortcut. | Revoke and create tokens in Settings. |
| **Duplicates** | Never sent twice (local memory, then the server's check). | Sent again each run inside the window; the server keeps one. | Identical files: one copy. Bursts and near-identical shots: grouped, sharpest one used. |
| **A photograph you delete in Afterglow** | Stays deleted — it is not imported again. Tested. | Same. | A fingerprint is kept (not the picture) so a sync cannot bring it back. |
| **Removing a photograph from the album** | Nothing happens to what was already sent. Delete it in Afterglow if you want it gone. | Same. | – |
| **Capture date** | Read from the photograph; the app also passes Photos' own date as a backstop. | Read from the photograph when it carries one; otherwise the upload time is used. | Used to decide which week a photograph belongs to. |

## Troubleshooting

- **Nothing arrives.** Afterglow → Home shows when the last photograph arrived. Then:
  is the photograph actually in the `Afterglow` album? (A) Has the Mac been awake and online,
  and has iCloud finished syncing the album to it? Read `~/Library/Logs/Afterglow/sync.log`.
  (B) Open the shortcut and run it by hand, phone unlocked — any error shows on screen.
- **"did not accept this token"** — it was revoked or pasted incompletely. Create a new one
  in Settings → Connect your photographs.
- **"could not be reached"** — the Mac or the server was offline. Nothing is lost; the next
  run catches up. If it persists, open your Afterglow address in a browser on that device.
- **"is not at this address any more"** — the address redirects. Use the exact
  `https://…` address you see in the browser. The token is never sent along a redirect.
- **"Photos access is switched off / set to Selected Photos"** (Mac) — System Settings →
  Privacy & Security → Photos → AfterglowExport → Full Access.
- **"No album called Afterglow"** (Mac) — the album has not synced to this Mac yet, or it
  is spelled differently. Names must match exactly; run `install.sh --album "Your Name"` to
  use another.
- **The Mac asks for Photos permission again** — the app was rebuilt with an ad hoc
  signature. Allow it, or sign it with a stable identity (`companion/README.md`).
- **"The photo album that was selected does not exist"** (Shortcut) — the album was renamed
  or deleted; choose it again in the Find Photos action. [S]
- **"The network connection was lost"** (Shortcut) — reported when a header row is empty or
  malformed; remove blank header rows. [S]
- **A photograph arrived but is "on hold"** — Afterglow (or the AI you connected) flagged it
  for you to look at first. Open it in the inbox and choose.
- **A photograph shows the wrong date** — the file carried no capture date that Afterglow
  could read, so the time it arrived was used instead.
- **A Live Photo's clip appears as a separate video** — this can happen when the same Live
  Photo is sent from a second computer. Delete the stray video; the photograph keeps its motion.

## Proposed, not built

These are ideas with real foundations, but nothing below exists in Afterglow today.

- **A native iPhone companion app.** Apple documents a *Background Resource Upload*
  extension (iOS 26.1; a newer form in iOS 27) that uploads photo-library items to your own
  server in the background, even when the phone is locked — exactly what Afterglow wants.
  Against it: a developer reports that the system never schedules it when iCloud Photos is
  on, with no reply from Apple found; it needs server support for Apple's resumable-upload
  handshake, which Afterglow does not have; and in practice it needs a paid Apple Developer
  membership (free-account installs expire after seven days). It would also need full
  Photos access and App Review if distributed.
- **iOS 27 full-resolution Shared Albums as a funnel for both parents.** Shared albums
  created on iOS 27 keep originals at full resolution and allow up to 100 participants (as
  described on Apple's support pages). Both parents could drop photographs into one shared
  `Afterglow` album. Whether PhotoKit, AppleScript or Shortcuts can read those albums at
  full resolution is **unverified**, and older shared albums are reduced to 2048 pixels — so
  this is not something to rely on yet.
- **iCloud Shared Photo Library** as a way for one Mac to see both parents' photographs:
  no interface for it was found in Apple's Photos framework; whether its items appear in an
  ordinary album is unverified.
- **Removing photographs from the album after a confirmed upload** (treating the album as
  an outbox), which would cure the Shortcut's date-window problem. Shortcuts has a *Remove
  from Photo Album* action [S]; whether it asks for confirmation each time is [U].

## Where the facts come from

Everything about Apple's behaviour in this guide comes from
[`docs/research/apple-photos-ingestion.md`](research/apple-photos-ingestion.md), which
lists a source for each claim and says plainly what could not be verified. Nothing there was
tested on a device. Afterglow's own side — the ingest endpoint, de-duplication, tombstones,
HEIC decoding, Live Photo pairing and the sync script — was tested as described in
[`companion/README.md`](../companion/README.md).
