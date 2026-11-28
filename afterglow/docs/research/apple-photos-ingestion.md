# Afterglow: getting a parent's iPhone photos into a self-hosted server

Research date: 2026-11-28. Scope: officially supported, privacy-respecting ways to move photos from an Apple Photos album named "Afterglow" to an HTTPS API, with zero taps per week as the goal. No code is included.

## How to read this report

Every factual claim carries one of these tags.

| Tag | Meaning |
|---|---|
| **[P]** | Apple primary source, fetched and read directly in this session (developer.apple.com documentation, release notes, technotes, WWDC transcript, App Review Guidelines). |
| **[P\*]** | Apple primary source on support.apple.com that could **not** be fetched from this research sandbox. The content was seen only as the search tool's extract of that page. Treat the wording as approximate and confirm on a device. |
| **[S]** | Secondary source: third-party article, forum post, or an open-source project's README. READMEs marked "fetched" were read directly. |
| **[I]** | My inference from verified facts. Not itself sourced. |
| **[U]** | Could not verify. No usable source found. |

**Network limitation that affects confidence.** From this sandbox only `developer.apple.com` and `raw.githubusercontent.com` were directly reachable. `support.apple.com`, `www.apple.com`, MacRumors, MacStories, Apple Discussions and the Apple Developer Forums (bot wall) were not. Everything about the Shortcuts app UI therefore rests on [P\*] or [S] evidence. Nothing in this report was tested on a device.

---

## 1. Ranked recommendation

### (a) Implement first, for iPhone + MacBook: a small PhotoKit helper on the Mac

A minimal macOS app (or a command-line tool wrapped in an app bundle) that reads the album "Afterglow" through PhotoKit and uploads each asset's original resources. Run it from a per-user LaunchAgent. The album reaches the Mac through iCloud Photos.

Why it ranks first: it is the only approach where every behavior that matters is documented by Apple.

- Fetch a user album by title: `PHAssetCollection` supports a `localizedTitle` / `title` predicate. [P]
- Original bytes, including HEIC and the Live Photo video: `PHAssetResource` types `photo`, `video`, `pairedVideo`. [P]
- Originals that live only in iCloud: `isNetworkAccessAllowed = true` makes Photos download them. [P]
- Incremental sync that survives restarts: `PHPersistentChangeToken`, macOS 13+. [P]

What it costs:

- A one-time Photos permission prompt, and a **stable code-signing identity**. Ad hoc signed code gets a new identity on every build, so macOS re-prompts. [P] A free Apple Account in Xcode can supply an "Apple Development" identity. [S]
- A LaunchAgent may be denied silently rather than prompted, so the tool must be launched by hand once. [S]
- The MacBook must be awake, logged in and online at some point each week, and iCloud Photos must be on for both devices. [I]

Zero-code stopgap on the same Mac: a Shortcut with a Time of Day automation. Shortcuts on macOS has supported personal automations since macOS 26. [P\*] It shares the Shortcuts limitations in section 4.

### (b) Best iPhone-only approach: a Shortcut with a Time of Day automation

Find Photos (Album is Afterglow) → Repeat with Each → Get Contents of URL (POST, Form, file field). Exact steps are in section 7. It needs no Mac and no developer account, and it is the only practical way for a second parent to contribute from their own phone.

It is ranked below (a) because its critical behaviors are unverified or reported as flaky:

- Whether originals are fetched when Optimize iPhone Storage is on. [U]
- Live Photos appear to upload as a still only. [S]
- Whether the uploaded bytes are the original HEIC or a transcode. [U]
- Time of Day automations are reported to skip runs on a locked or idle phone. [S]
- No documented size, time or memory limits for Get Contents of URL. [U]

### (c) Label as future or unverified

| Item | Status |
|---|---|
| Native iOS companion using the **PhotoKit Background Resource Upload extension** (iOS 26.1+, new protocol in iOS 27) | Apple-documented [P], but a developer report says the system never schedules it when iCloud Photos is on (iOS 26.4), with no Apple reply found. [S] Needs a paid developer membership to be practical. [S] |
| iOS 27 full-resolution **Shared Album** as a multi-parent funnel | Feature is real [P\*]. Whether PhotoKit, AppleScript or Shortcuts can read new-style shared albums at full resolution: [U]. |
| `CKAsset.ExportedAssetID` (iOS/macOS 27) to copy an iCloud Photos asset server-side into your own CloudKit container | API exists [P]. Fit for this project: [U]. |
| Photos.app AppleScript `export` | Still present on macOS 27 [S], but unreliable for iCloud-only originals. [S] Keep as a manual fallback only. |
| Any cloud API to a user's iCloud Photos library | None found. Do not design around one. |

---

## 2. Platform baseline, late 2026

| Fact | Source | Tag |
|---|---|---|
| Current major versions are **iOS / iPadOS 27** and **macOS 27 "Golden Gate"**. Apple's release-note index lists 27, 27.2 (released) and 27.3 beta 2 for both. | https://developer.apple.com/documentation/ios-ipados-release-notes , https://developer.apple.com/documentation/macos-release-notes | [P] |
| Public release date 2026-09-14. An Apple Newsroom post titled "Major updates for Apple's software platforms are now available" exists for September 2026 (title seen only). | https://www.macrumors.com/2026/09/10/macos-27-golden-gate-release-date/ , https://9to5mac.com/2026/09/09/apple-confirms-ios-27-release-date-september-14/ , https://www.apple.com/sa/newsroom/2026/09/major-updates-for-apples-software-platforms-are-now-available/ | [S] |
| iOS 27.1 shipped only for the iPhone Duo; other iPhones went to 27.2. A 27.2.1 is reported by one weak source. | https://www.macrumors.com/2026/10/22/apple-releases-ios-27-1/ | [S] |
| macOS 27 runs only on Apple silicon. An Intel MacBook Pro stays on macOS 26 Tahoe, which still has every PhotoKit API this report relies on except the macOS 27 additions. | https://www.macrumors.com/2026/09/10/macos-27-golden-gate-release-date/ , https://cultofmac.com/news/ios-ipados-watchos-macos-27-release-date | [S]; API availability [P] |
| App Review Guidelines last updated 2026-10-16. | https://developer.apple.com/app-store/review/guidelines/ | [P] |

### What changed in roughly the last 18 months

| Change | Effect on Afterglow | Source | Tag |
|---|---|---|---|
| **iOS 27: automations are built into shortcuts** (open shortcut → Edit → Automation). The separate automation model is gone. Apple says automations "now sync between devices". | Setup steps differ from every pre-2026 tutorial. A synced automation could run on two devices and upload twice. Third-party reports say synced automations arrive switched off, which conflicts in emphasis with Apple's note. Check on device. | https://support.apple.com/en-us/149045 ; https://support.apple.com/guide/shortcuts/add-automations-apdfbdbd7123/10.0/ios/27 ; https://www.techrepublic.com/article/news-ios-27-ai-shortcuts-automations/ | [P\*] / [S] |
| **iOS 27: "Allow Running When Locked"** is a per-shortcut switch under Info → Privacy. Apple's page adds that the automation will not notify you when triggered. | Must be on for an unattended run. | https://support.apple.com/guide/shortcuts/add-automations-apdfbdbd7123/10.0/ios/27 | [P\*] |
| iOS 27 trigger switch reportedly named **"Confirm Before Run"** (was Run Immediately / Run After Confirmation in iOS 17–26, Ask Before Running earlier). | Label not found in Apple's page. | https://www.fwrdsms.com/blog/shortcuts-automation-not-running-when-locked | [S] |
| iOS 27 Shortcuts adds **Store Content / Get Stored Content / Delete Stored Content** (values persist between runs; optional iCloud-wide scope). | A shortcut can remember what it already sent. | https://www.macstories.net/stories/ios-and-ipados-27-review/12/ ; https://techtiff.substack.com/p/shortcuts-memory-ios-27-store-content-automation | [S] |
| iOS 27 adds Photos actions: Favorite Photos, Hide Photos, Auto Enhance Photos, Find Albums, Delete Albums, Open Photo. No change to Find Photos filters was found. | Find Albums might let a shortcut check that "Afterglow" exists. [I] | https://support.apple.com/en-us/149045 ; https://talk.automators.fm/t/os-26-27-new-and-updated-actions/19177 | [P\*] / [S] |
| **macOS 26 Tahoe added Shortcuts personal automations on Mac** (Time of Day, Folder, File, External Drive and others). | Scheduling on the Mac no longer needs launchd. | https://support.apple.com/en-us/125148 | [P\*] |
| **iOS 26.1: PhotoKit Background Resource Upload extension.** iOS 27 replaces the protocol with an async one and brings it to macOS 27. | Apple-sanctioned background upload to your own server. See section 5.9. | https://developer.apple.com/documentation/photokit/uploading-asset-resources-in-the-background | [P] |
| iOS/macOS 26: `PHAsset.addedDate`, `PHAssetResource.contentType`. | Date added to the library (not to an album). | https://developer.apple.com/documentation/photos/phasset/addeddate | [P] |
| iOS/macOS 27: `PHAssetResource.originalFilename` deprecated in favor of nullable `filename`; new `PHAssetExtendedMetadata` (caption, keywords, original filename, time zone); `PHPhotoLibraryPersistentChangesObserver`; `exportedAssetID(for:)`. | Use `filename`. Metadata no longer needs AppleScript. | https://developer.apple.com/documentation/macos-release-notes/macos-27-release-notes ; https://developer.apple.com/documentation/photos/phassetextendedmetadata | [P] |
| **iOS 27 Shared Albums rebuilt**: albums created on 27 or on the web keep originals at full resolution, count against the owner's iCloud storage, allow up to 100 participants, and accept contributors on the web without an Apple device. Albums from 26 or earlier keep the old limits until upgraded. | Changes the trade-offs in section 5.6. | https://support.apple.com/en-us/148868 ; https://www.macrumors.com/2026/08/20/ios-27-shared-albums-eat-into-icloud-storage/ | [P\*] / [S] |
| iOS 27 Photos: **Sync Immediately → For Today** prioritizes iCloud Photos upload for items added after it is turned on; resets at midnight; pauses in Low Power or Low Data Mode. | Shortens the wait before the Mac sees new photos, but needs a tap. | https://support.apple.com/en-us/108782 ; https://matthewcassinelli.com/sync-cloud-photos-immediately-ios-27-only-for-today/ | [P\*] / [S] |
| macOS 27: "Apps can no longer access the local TCC database directly." | Scripts that inspect TCC.db to diagnose permissions stop working. | https://developer.apple.com/documentation/macos-release-notes/macos-27-release-notes | [P] |
| macOS 27: launchd no longer loads property lists that carry the quarantine attribute. | Create the LaunchAgent plist locally; do not ship a downloaded one. | same | [P] |

---

## 3. Comparison table

"Zero-tap" means no interaction after one-time setup.

| # | Approach | Officially supported | Zero-tap | Originals (HEIC, full res) | Live Photo video | iCloud-only originals | Hobbyist effort | Overall |
|---|---|---|---|---|---|---|---|---|
| 4 | **PhotoKit helper on Mac** (LaunchAgent) | Yes, public API [P] | Yes, while Mac is awake [I] | Yes [P] | Yes, `pairedVideo` [P] | Yes, with network access allowed [P] | Medium: Xcode, signing, TCC | **Best fidelity. Recommended first.** |
| 3 | Shortcuts on Mac (automation or `shortcuts run`) | Yes [P\*] | Yes in principle; unattended reliability [U] | [U] | Probably still only [S] | [U] | Low | Zero-code stopgap |
| 2 | **Shortcuts on iPhone** (Time of Day) | Yes [P\*] | Yes in principle; locked-phone skips reported [S] | [U] | Probably still only [S] | [U] | Low | **Best iPhone-only** |
| 5 | Photos AppleScript / JXA `export` | Yes, shipped scripting dictionary [S] | Fragile | Yes with `using originals` [S] | [U] | Conflicting reports [S] | Low–medium | Fallback only |
| 9 | Native iOS companion (Background Resource Upload extension) | Yes [P] | Designed for it; scheduling bug reported [S] | Yes [P] | Yes [P] | System downloads before upload [P] | High; paid membership in practice | Future |
| 6 | iCloud Shared Album as source | Feature yes; **no API** | n/a | Legacy: no (2048 px, 720p). New: yes in iCloud; via API [U] | [U] | n/a | n/a | Not a source by itself |
| 6 | iCloud Shared Photo Library | Feature yes; no dedicated API found | n/a | Same as personal library [I] | Same [I] | Same [I] | n/a | Possible multi-parent aid; unverified |
| 7 | iCloud Photos cloud / web API | **Does not exist** for third parties | – | – | – | – | – | Rejected |
| 8 | Synced local export folder | No continuous auto-export in Photos | No | – | – | – | – | Rejected |
| – | osxphotos and similar | Reads the internal Photos SQLite database | – | – | – | – | – | **Out of bounds** |

osxphotos confirmation: its README says "This package works by creating a copy of the sqlite3 database that photos uses to store data about the photos library" and "If apple changes the database format this will likely break." https://raw.githubusercontent.com/RhetTbull/osxphotos/main/README.md [S, fetched]

---

## 4. Cross-cutting behavior

| Concern | PhotoKit on Mac | Shortcuts (iPhone or Mac) | AppleScript export |
|---|---|---|---|
| **HEIC** | Resource bytes are the original file; `contentType` gives the type. [P] | Whether the file part is the original HEIC or a transcode: [U]. A Convert Image step makes it explicit but changes the bytes. | `using originals` true exports original files, otherwise rendered JPEGs. [S] |
| **Live Photos** | Two resources: `photo` and `pairedVideo`. Upload both and pair them server-side. [P] | Treated as an image; no action splits or builds the pair. [S] Expect the still only. | [U] |
| **Videos** | `video` resource, original data. [P] | Sent as one file part. No documented size or time limit. An unofficial ~60 s request timeout is reported. [S] | Exported as files. [S] |
| **Original resolution** | Yes. [P] | [U] | Yes with `using originals`. [S] |
| **Optimize Storage** | `PHAsset` holds metadata only; data may be remote; network access flag downloads it. [P] | [U]. Safest setting is Download and Keep Originals on the device that runs it. [I] | Mixed: some projects say Photos downloads on demand, others report repeated failures. [S] |
| **Duplicates** | Keep a local ledger keyed by `localIdentifier` plus a persistent change token. Local identifiers are device-specific. [P] | No documented stable asset ID exposed to a shortcut. [U] Rely on a server-side content hash. [I] | Media item `id` is readable. [S] |
| **Offline periods** | Change token can expire; then refetch the album and reconcile. [P] | A missed run is simply skipped; the next run's date window must cover the gap. [I] | Same as PhotoKit, without tokens. |
| **Authorization revoked** | `authorizationStatus(for:)` returns denied or limited. Limited access cannot fetch user albums. [P] | Run fails or returns nothing. Behavior: [U]. | Apple event error −1743 (not authorized). [S] |
| **Several parents** | One library per Mac user account. | Each parent installs the shortcut with their own token. [I] | One library. |

Design consequences, all [I]:

- Make the upload endpoint idempotent on a SHA-256 of the received bytes. Weekly re-sends then cost only bandwidth.
- If both the iPhone shortcut and the Mac helper are active, their bytes may differ for the same photo (transcoding unknown). Add a second key such as capture timestamp plus pixel dimensions.
- Issue one bearer token per contributor per device, so a single phone can be revoked and uploads can be attributed.
- **Date-window trap.** "Date Taken is in the last 8 days" filters on capture date, not on when the photo was put in the album. An older photo added this week is never sent. Neither Shortcuts nor PhotoKit exposes "date added to album". Options: drop the date filter and let the server dedupe, or treat the album as an outbox and remove items after a confirmed upload (Remove from Photo Album exists [S]; whether it prompts is [U]).

---

## 5. Findings by approach

### 5.1 The "Afterglow" album as the consent gesture

| Claim | Source | Tag |
|---|---|---|
| Albums (collections) sync through iCloud Photos: a cloud identifier "identifies an asset or collection that syncs through iCloud Photos". | https://developer.apple.com/documentation/photos/phcloudidentifier | [P] |
| iCloud Photos: changes made on one device change on the others. | https://support.apple.com/en-us/108782 | [P\*] |
| **Shortcuts** reads it with Find Photos and a filter such as "Album is Portrait". | https://support.apple.com/guide/shortcuts/add-filter-parameters-apdbdab3433f/ios | [P\*] |
| If the chosen album is missing, a shortcut stops with "The photo album that was selected does not exist". Shortcuts cannot reliably test for an album or avoid creating a duplicate one. | https://raw.githubusercontent.com/jsh9/photo-video-shortcuts/main/shortcuts/compress-photos/README.md | [S, fetched] |
| **PhotoKit** reads it with `fetchAssetCollections(with:subtype:options:)` (subtype `albumRegular`, "An album created in the Photos app") and a predicate on `localizedTitle` (or `title`), then `PHAsset.fetchAssets(in:options:)`. | https://developer.apple.com/documentation/photos/phfetchoptions ; https://developer.apple.com/documentation/photos/phassetcollectionsubtype | [P] |
| With **limited** library access "You can't create or fetch user albums". Full access is required. | https://developer.apple.com/documentation/photokit/delivering-an-enhanced-privacy-experience-in-your-photos-app | [P] |
| **AppleScript** reads it as `media items` of an `album`; the application object exposes "All user created albums in the library". | Hosted copy of Photos.sdef: https://raw.githubusercontent.com/JXA-userland/JXA/master/packages/%40jxa/types/tools/sdefs/Photos.sdef | [S, fetched; version unknown] |
| Two albums can share a name. Resolve once, then store the identifier. | – | [I] |

### 5.2 Shortcuts on iPhone

**Find Photos**

| Claim | Source | Tag |
|---|---|---|
| Add Filter shows a default string "Album is All Photos"; with several filters, All / Any appears. | https://support.apple.com/guide/shortcuts/add-filter-parameters-apdbdab3433f/ios | [P\*] |
| With no input, a Find action retrieves content from its app. A Nothing action between two Find actions stops the second from filtering the first's output. | https://support.apple.com/guide/shortcuts/intro-to-find-and-filter-actions-apd3c845e881/ios | [P\*] |
| Filter fields: Album, Width, Height, Date Taken, Time Taken, Media Type, Photo Type, Is a Screenshot, Duration, Frame Rate, Orientation, Is Hidden, Is Favorite. Sort and Limit are available. Page is about three years old. | https://matthewcassinelli.com/actions/find-photos/ | [S] |
| Date Taken offers "is in the last" with a number and unit. | https://ios.gadgethacks.com/how-to/make-your-iphone-auto-delete-old-screenshots-so-your-photos-app-doesnt-become-hot-mess-0384935/ | [S] |
| Live Photo is a **Photo Type** value, and a Live Photo's Media Type is Image. No "Is a Live Photo" label was found. | https://github.com/jsh9/photo-video-shortcuts/pull/8 | [S] |
| A "date added" filter. | – | [U] |
| The Find Photos filter list on iOS 27 specifically. | – | [U] |

**Get Contents of URL**

| Claim | Source | Tag |
|---|---|---|
| Show More reveals Method (GET, POST, PUT, PATCH, DELETE). POST, PUT and PATCH add Request Body: JSON, Form or File. | https://support.apple.com/guide/shortcuts/request-your-first-api-apd58d46713f/ios | [P\*] |
| Action text: "To make a multipart HTTP request, choose 'Form' as the request body type and add files as field values." Headers has "Add new header". | https://matthewcassinelli.com/actions/get-contents-of-url/ | [S] |
| Worked example: one file part, three text parts and a shared-secret header. Branching on the response was unreliable, so error handling moved to the server. Converting an image strips metadata, so read Date Taken first. | https://www.badgerworks.co.uk/posts/shortcuts-http-client/ | [S] |
| Documented size, time or memory limits. | No Apple statement found. | [U] |
| Unofficial request timeout "potentially around 60 seconds"; the time cannot be extended. | https://www.bryanwhiting.com/ai/2026-01-11-can-ios-send-payloads/ ; https://talk.automators.fm/t/get-contents-from-url/17822 | [S] |
| A manual transfer "stops as soon as iPhone screen goes off", and big batches need Allow Sharing Large Amounts of Data. | https://raw.githubusercontent.com/bariseksi/iphone-shortcuts-media-transfer/main/README.md | [S, fetched] |
| Settings → Shortcuts → Advanced has Allow Sharing Large Amounts of Data. | https://support.apple.com/guide/shortcuts/adjust-privacy-settings-apd961a4fc65/ios | [P\*] |
| First run asks to allow sending items to each new host: Don't Allow / Allow Once / Always Allow. Changeable later under the shortcut's Info → Privacy. | https://gist.github.com/sindresorhus/fbba65a774fb9da915e624807a02a6d2 ; https://git.mial.net/mokhtar/url-cleaner/src/commit/12101236849ccaea2af0299cc4ce0ac8b3a69c35/README.md | [S] |
| A malformed or empty header row can cause "The network connection was lost". | https://developer.apple.com/forums/thread/720728 | [S] |

**Convert Image**

| Claim | Source | Tag |
|---|---|---|
| Formats: JPEG, PNG, TIFF, GIF, JPEG-2000, BMP, PDF, HEIF, Match Input. Quality slider. Preserve Metadata toggle; when off, metadata such as GPS is removed. | https://matthewcassinelli.com/actions/convert-image/ | [S] |
| Preserve Metadata defaults to on; Quality applies to JPEG output. | https://docs.scpl.dev/actions/convertimage | [S] |

**Automations and the lock screen**

| Claim | Source | Tag |
|---|---|---|
| iOS 27: open a shortcut → Edit → Automation → choose a trigger. Time of Day is among the triggers that can run automatically. "You also may need to set individual actions to run automatically." | https://support.apple.com/guide/shortcuts/add-automations-apdfbdbd7123/10.0/ios/27 | [P\*] |
| iOS 27: Edit → Info → Privacy → Allow Running When Locked. | same | [P\*] |
| Time of Day options: Sunrise, Sunset, a specific time; Repeat Daily, Weekly, Monthly. | https://support.apple.com/guide/shortcuts/event-triggers-apd932ff833f/ios | [P\*] |
| iOS 26 and earlier: turn off Ask Before Running, then Don't Ask. | https://support.apple.com/guide/shortcuts/enable-or-disable-a-personal-automation-apd602971e63/9.0/ios/26 | [P\*] |
| iOS 17–26 labels Run Immediately and Notify When Run; iOS 27 label Confirm Before Run. | https://www.fwrdsms.com/blog/shortcuts-automation-not-running-when-locked | [S] |
| Time of Day automations sometimes do not fire on a locked or long-idle phone, even with the locked setting on. | https://discussions.apple.com/thread/254758430 ; https://talk.automators.fm/t/why-do-some-time-triggered-shortcuts-run-on-a-locked-iphone-and-others-fail/18608 ; https://developer.apple.com/forums/thread/665845 | [S] |
| File actions behave differently when locked (error −54). After a restart, protected data stays locked until the first unlock. | https://developer.apple.com/forums/thread/705079 ; https://www.fwrdsms.com/blog/shortcuts-automation-not-running-when-locked | [S] |
| **Whether Find Photos can read the library while the phone is locked.** | – | [U] |
| Low Power Mode delays automations. | https://getfinny.app/blog/ios-shortcuts-automations-flaky-fix | [S] |

**Still open**

| Question | Answer |
|---|---|
| Full-resolution originals when Optimize iPhone Storage is on? | [U]. No source addresses Shortcuts. |
| Can Find Photos read Shared Albums or the Shared Photo Library? | [U]. |
| Does Shortcuts need Full Access to Photos for the Album filter? | Probably, since limited access cannot fetch user albums in PhotoKit [P]; for Shortcuts itself [I]. |

**Distributing the shortcut**

| Claim | Source | Tag |
|---|---|---|
| Copy iCloud Link creates a link at icloud.com/shortcuts/…; stopping sharing kills the link. | https://support.apple.com/guide/shortcuts/share-shortcuts-apdf01f8c054/ios | [P\*] |
| Export as a file with Options → File. "Anyone" means anyone can run it; "Apple will receive a copy of your shortcut for validation". | same | [P\*] |
| Mac command line: `shortcuts sign --mode people-who-know-me` or `anyone`. `anyone` notarizes via iCloud. | https://support.apple.com/guide/shortcuts-mac/apd455c82f02/mac ; https://keith.github.io/xcode-man-pages/shortcuts.1.html | [P\*] / [S] |
| A saved rather than exported .shortcut file appears unsigned. | https://www.macscripter.net/t/signing-saved-shortcut-files/77766 | [S] |
| An unsigned file cannot be imported. | – | [U] |
| **Never put the bearer token in a shared shortcut.** Use an import question or have each parent paste their own. | – | [I] |

### 5.3 Shortcuts on macOS

| Claim | Source | Tag |
|---|---|---|
| `shortcuts run "<name>"`, with `-i` / `--input-path`, `-o` / `--output-path`, `--output-type`. Exits 0 on success, 1 on error. | https://support.apple.com/guide/shortcuts-mac/run-shortcuts-from-the-command-line-apd455c82f02/mac | [P\*] |
| If a shortcut asks for input, the command pauses waiting. Build it to need none. | same | [P\*] |
| Find Photos and filter parameters exist in Shortcuts for Mac. | https://support.apple.com/en-my/guide/shortcuts-mac/apd3c845e881/mac | [P\*] |
| macOS 26+: personal automations including Time of Day and Folder. Mac guide: open shortcut → Edit → Automation; Info → Privacy → Allow Running When Locked. | https://support.apple.com/en-us/125148 ; https://support.apple.com/guide/shortcuts-mac/add-automations-apdfbdbd7123/mac | [P\*] |
| Running from the command line raises the same permission prompts as the app; run once interactively and choose Always Allow. | https://blakecrosley.com/guides/shortcuts | [S] |
| `shortcuts run` reading Photos from a LaunchAgent with nobody at the screen. | – | [U] |
| Whether a Mac automation fires while the Mac sleeps, or catches up on wake. | – | [U] |

### 5.4 PhotoKit on macOS and iOS

**Authorization**

| Claim | Source | Tag |
|---|---|---|
| Access levels: `addOnly`, `readWrite`. Statuses: `notDetermined`, `restricted`, `denied`, `authorized`, `limited`. | https://developer.apple.com/documentation/photos/phaccesslevel ; https://developer.apple.com/documentation/photos/phauthorizationstatus | [P] |
| "Attempting to access the Photos library without a valid usage description causes your app to crash." Key: `NSPhotoLibraryUsageDescription` (macOS 10.14+). | https://developer.apple.com/documentation/photokit/delivering-an-enhanced-privacy-experience-in-your-photos-app ; https://developer.apple.com/documentation/bundleresources/information-property-list/nsphotolibraryusagedescription | [P] |
| The system remembers the choice; the user can change it at any time in Settings. | same article | [P] |

**Fetching and exporting**

| Claim | Source | Tag |
|---|---|---|
| `PHAsset` objects "contain only metadata. The underlying image or video data for any given asset might not be stored on the local device." | https://developer.apple.com/documentation/photos/phasset | [P] |
| `PHAssetResourceManager` (macOS 10.15+) gives "direct access to these underlying data resources"; `writeData(for:toFile:options:)` and `requestData(...)`. | https://developer.apple.com/documentation/photos/phassetresourcemanager | [P] |
| `isNetworkAccessAllowed`: if true and the data is not local, "Photos downloads that data from iCloud". Default false, which returns an error saying network access is required. Progress handler available. | https://developer.apple.com/documentation/photos/phassetresourcerequestoptions/isnetworkaccessallowed | [P] |
| Resource types include `photo` (original photo data), `video`, `pairedVideo` ("original video data component of a Live Photo"), `fullSizePhoto` and `fullSizeVideo` (modified versions), `adjustmentData`. | https://developer.apple.com/documentation/photos/phassetresourcetype | [P] |
| A Live Photo asset "contains both still photo and video resources"; an edited asset has before, after and adjustment resources. | https://developer.apple.com/documentation/photos/phassetresource | [P] |
| One library claims iCloud-only assets are invisible to `fetchAssets()` under Optimize Mac Storage. **This contradicts Apple's documentation above.** Test before trusting either. | https://raw.githubusercontent.com/tijs/ladder/main/README.md | [S, fetched] |

**Change tracking and identifiers**

| Claim | Source | Tag |
|---|---|---|
| `PHPersistentChangeToken`, `currentChangeToken`, `fetchPersistentChanges(since:)`: iOS 16, macOS 13. Details list inserted, updated and deleted local identifiers. | https://developer.apple.com/documentation/photos/phpersistentchangetoken ; https://developer.apple.com/documentation/photos/phpersistentobjectchangedetails | [P] |
| The token "is local to the device". Errors: expired token, and change details unavailable; Apple recommends refetching tracked objects. In limited mode only selected objects are reported. | https://developer.apple.com/videos/play/wwdc2022/10132/ | [P] |
| A local identifier is valid only on the local device. `PHCloudIdentifier` works across devices on the same iCloud account; mapping is "an expensive operation". `cloudIdentifierMappings(forLocalIdentifiers:)`: iOS 15, macOS 12. | https://developer.apple.com/documentation/photos/phcloudidentifier | [P] |
| `PHPhotoLibraryChangeObserver` reports changes made by the app, the Photos app, or other apps. | https://developer.apple.com/documentation/photos/phphotolibrarychangeobserver | [P] |

**Shared albums and Shared Photo Library**

| Claim | Source | Tag |
|---|---|---|
| Subtype `albumCloudShared` = "An iCloud Shared Photo Stream". Source type `typeCloudShared` = "originates from an iCloud Shared Album"; such assets cannot be edited. Include them with `includeAssetSourceTypes`. | https://developer.apple.com/documentation/photos/phassetcollectionsubtype ; https://developer.apple.com/documentation/photos/phassetsourcetype/typecloudshared | [P] |
| For shared-album images and Live Photos, `PHAssetResource` returned no resources (videos did). Old report. | https://developer.apple.com/forums/thread/129154 | [S] |
| Whether iOS 27 full-resolution shared albums appear as `albumCloudShared` and yield originals. | – | [U] |
| No API for iCloud Shared Photo Library membership appears in the Photos framework index, or in the `PHAsset` and `PHPhotoLibrary` reference. (The index heading "Shared photo library" refers to the `PHPhotoLibrary.shared()` object, not the iCloud feature.) A developer asking how to filter Shared Library assets got no answer in the excerpt found. | https://developer.apple.com/documentation/photos ; https://developer.apple.com/forums/thread/709805 | [P] for absence in those pages; conclusion [I] |
| Shared Library assets appear in ordinary fetches. | – | [U] |
| PhotoKit works against the System Photo Library, the only library that can use iCloud Photos. | https://support.apple.com/guide/photos/photo-library-overview-pht211de786/mac | [P\*] for the iCloud part; PhotoKit part [I] |

**Is an unsigned or ad hoc Swift command-line tool realistic?**

| Claim | Source | Tag |
|---|---|---|
| Xcode setting Create Info.plist Section in Binary embeds the Info.plist in `__TEXT,__info_plist`; it "only applies to command-line tool targets". | https://developer.apple.com/documentation/xcode/build-settings-reference | [P] |
| Bare executables need that embedded plist with the usage description to request Photos access. | https://raw.githubusercontent.com/chrischall/swift-photos-automation/main/README.md | [S, fetched] |
| macOS records the code's designated requirement with each privacy grant. "Ad hoc signed code … has a DR but it's tied to that specific version of the code." Rebuild and "macOS repeats that prompt". | https://developer.apple.com/documentation/technotes/tn3127-inside-code-signing-requirements | [P] |
| An Apple Development identity gives a stable requirement (identifier + Apple anchor + certificate common name). | same | [P] |
| A free Apple Account registration includes on-device testing with Xcode. Certificates, Identifiers & Profiles, notarization and TestFlight need paid membership. | https://developer.apple.com/support/compare-memberships/ | [P] |
| Xcode can create an Apple Development identity under Settings → Accounts → Manage Certificates; one project uses it for local builds so the app "keeps one stable macOS code identity across rebuilds". | https://raw.githubusercontent.com/albireo3754/photosindex-macos/main/README.md | [S, fetched] |
| A self-signed certificate also yields a stable requirement. | https://nick-liu.com/posts/tcc-cdhash-trap/ ; https://barkeepmac.com/macos-permissions-lost-after-rebuild.html | [S] |
| Run from Terminal, the Photos permission is attributed to Terminal. | https://raw.githubusercontent.com/rcarmo/PhotosExport/main/README.md | [S, fetched] |
| If the responsible host app has no usage description, the request is denied with no prompt. | https://github.com/anthropics/claude-code/issues/55345 ; https://github.com/penso/herdr-gpui/issues/430 | [S] |
| Apple DTS guidance in forum extracts: TCC looks for the nearest parent the user knows about; the algorithm "is complex and evolves over time"; a launchd job should be associated with an app (`AssociatedBundleIdentifiers`, or `SMAppService`), or you "create a minimal app that … exists primarily for the benefit of TCC". | https://developer.apple.com/forums/thread/698337 and related threads surfaced in search | [S] |
| Under launchd the request can go from not determined to denied instantly, with no prompt. Launch once by hand, or enable it in System Settings. | Apple Developer Forums threads surfaced in search (candidates: https://developer.apple.com/forums/thread/106534 , https://developer.apple.com/forums/thread/749286 ); https://github.com/RhetTbull/osxphotos/discussions/301 | [S] |
| The `photos-library` entitlement belongs to the Hardened Runtime, which is required only for notarization. | https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.security.personal-information.photos-library ; https://developer.apple.com/documentation/security/hardened-runtime | [P] |
| Whether a local, non-hardened build needs that entitlement. | – | [U] |

**Verdict, [I]:** realistic for a hobbyist without a paid account, on these conditions. Package the tool as a minimal `.app` with its own Info.plist. Sign it with a stable identity (free Apple Development certificate, or self-signed). Launch it once interactively to get the prompt. Point the LaunchAgent at the executable inside that bundle. An unsigned or ad hoc binary will work until the next rebuild and then lose its grant.

### 5.5 Photos.app AppleScript / JXA

| Claim | Source | Tag |
|---|---|---|
| `export` takes a list of media items, `to` (file), and `using originals` ("Export the original files if true, otherwise export rendered jpgs. defaults to false"). | Hosted Photos.sdef copy (URL in 5.1) | [S, fetched; version unknown] |
| Media item properties: `id` (read-only), `filename` (read-only), `date`, `name`, `description`, `keywords`, `favorite`, `height`, `width`, `altitude`, `location`. | same | [S] |
| Confirm on the target Mac with `sdef /System/Applications/Photos.app`. | https://keith.github.io/xcode-man-pages/sdef.1.html | [S] |
| Apple events wait two minutes by default; `with timeout` changes it. On timeout AppleScript stops the script but does **not** cancel the operation. | https://developer.apple.com/library/archive/documentation/AppleScript/Conceptual/AppleScriptLangGuide/reference/ASLR_control_statements.html | [P] |
| An app that sends Apple events needs `NSAppleEventsUsageDescription`; user consent is per sender and per target. | https://developer.apple.com/documentation/bundleresources/information-property-list/nsappleeventsusagedescription | [P] |
| "Photos' AppleScript interface is somewhat buggy and you may find that Photos crashes." | osxphotos README | [S, fetched] |
| Cloud-only items repeatedly fail to export on macOS 26.3.1; Photos froze during export on macOS 15.7.7 (report dated 2026-09-22). | https://github.com/anthropics/claude-code/issues/55345 ; https://github.com/RhetTbull/osxphotos/issues/2219 | [S] |
| Opposite claim: Photos downloads the original on demand during AppleScript export. | https://github.com/sweetrb/apple-photos-mcp ; ladder README | [S] |
| Error −1728 "Can't get media item" is typical for shared-album assets. | ladder README | [S, fetched] |
| **Still works on macOS 27 Golden Gate:** PhotoScript released "Support for macOS 27"; another project tested Photos 12.0 on macOS 27.0.1 through JXA. | https://github.com/RhetTbull/PhotoScript/releases/tag/v0.6.0 ; https://github.com/jablonkai/skills/pull/164 | [S] |
| Apple's own statement about Photos scripting on macOS 27. | Nothing in the macOS 27 release notes. | [U] |
| Live Photo video with `using originals`. | – | [U] |

### 5.6 iCloud Shared Albums and iCloud Shared Photo Library

| Claim | Source | Tag |
|---|---|---|
| **No official API** for Shared Albums beyond the on-device PhotoKit view in 5.4. | No Apple documentation found. | [U] for a definitive negative |
| Albums created on 26 or earlier: photos reduced to 2048 px on the long edge (panoramas up to 5400 px wide); videos up to fifteen minutes, delivered at up to 720p; up to 5000 items per album; do not count against iCloud storage. | https://support.apple.com/en-us/148868 ; https://support.apple.com/en-ie/108916 | [P\*] |
| Albums created on 27 or on the web: originals at full resolution, counted against the owner's storage (including other people's uploads); no item cap beyond storage; up to 100 participants including the owner. Temporary shared albums do not count and expire after 30 days. | https://support.apple.com/en-us/148868 ; https://www.macobserver.com/news/ios-27-shared-albums-others-uploads-count-toward-owners-icloud/ | [P\*] / [S] |
| Installing iOS 27 does not convert existing albums. | https://ente.com/articles/ios-27-shared-albums/ | [S] |
| **Public Website** toggle: documented for iOS 26 and earlier ("published to a website that anyone can see"). | https://support.apple.com/en-us/108314 ; https://support.apple.com/en-us/124160 | [P\*] |
| iOS 27 model: People You Choose or Anyone with the Link; web participants can join and contribute without an Apple device. | https://support.apple.com/en-gb/guide/icloud/mme985ae44d8/icloud ; https://support.apple.com/en-us/124160 | [P\*] |
| Whether the Public Website toggle survives in new iOS 27 albums. Sources conflict. | https://www.idropnews.com/ios-27/ios-27-icloud-shared-albums-overhaul/266144/ vs https://arsdigitech.com/how-to-create-a-shared-album-on-iphone-a-step-by-step-guide/ | [U] |
| Scraping the public web page is undocumented and out of bounds. | – | [I] |
| **Shared Photo Library:** organizer plus up to five others (six in total). Requires iOS 16.1 / macOS 13 or later and iCloud Photos. Content counts against the organizer's storage. | https://support.apple.com/en-us/118229 ; https://support.apple.com/guide/photos/set-up-or-join-a-shared-library-pht4dd77b3aa/mac | [P\*] |
| Shared Photo Library API. | None found (5.4). | [U] |
| Whether a personal album can hold Shared Library items. | – | [U] |

### 5.7 Official iCloud Photos web or cloud API

| Claim | Source | Tag |
|---|---|---|
| CloudKit JS and CloudKit Web Services give access to "your CloudKit app's containers and databases", not to Apple's Photos data. | https://developer.apple.com/documentation/cloudkitjs | [P] |
| A forum reply states there is no way to reach the user's photo library through CloudKit or a web API. | https://developer.apple.com/forums/thread/74434 | [S] |
| Unofficial tools use reverse-engineered iCloud.com endpoints that Apple changes without notice. **Out of bounds.** | https://icps.steiler.dev/dev/api/ | [S] |
| Official export paths that are not APIs: download from iCloud.com (Unmodified Originals or Highest Resolution); privacy.apple.com "request a copy" (files removed after 14 days); transfer a copy to Google Photos (Live Photos and some RAW may not carry over). | https://support.apple.com/en-us/111762 ; https://support.apple.com/en-us/118257 | [P\*] |
| New in 27: `CKAsset.ExportedAssetID`, from `PHAssetResourceManager.exportedAssetID(for:)`, lets an app create "a server-side copy of a CKAsset that already exists in iCloud, potentially in a different container". Valid only on the creating device; expires after a few days; library must use iCloud Photos. Still an on-device, permission-gated API. | https://developer.apple.com/documentation/cloudkit/ckasset/exportedassetid ; https://developer.apple.com/documentation/photos/phassetresourcemanager/exportedassetid(for:) | [P] |

**Conclusion:** no third-party cloud API to a user's iCloud Photos library was found in Apple's documentation. Apple does not publish a sentence saying so, hence the careful wording.

### 5.8 Synchronized local export folder

| Claim | Source | Tag |
|---|---|---|
| Photos for Mac has no continuous auto-export to a folder. Export is manual. Third-party apps fill the gap. | No Apple feature found; https://flaviocopes.com/apps/tutorials/export-photos-albums-to-folders-mac/ | [S]; Apple negative [U] |
| "Download Originals to this Mac" keeps originals on the Mac, inside the library package. Reading that package directly is undocumented and **out of bounds**. | https://support.apple.com/guide/photos/optimize-storage-in-photos-on-mac-phta9b4673b4/mac | [P\*]; out-of-bounds judgment [I] |
| Image Capture: transfers over a cable; a Live Photo downloads as two files (still and video); "Connecting this device opens" can auto-open an app; a locked Hidden album is skipped (macOS 15.4+). | https://support.apple.com/guide/image-capture/transfer-images-imgcp1003/mac | [P\*] |
| Image Capture sees only files stored on the phone, so Optimize Storage hides most of the library. It has no album awareness. | https://www.switchingtomac.com/transfer-photos-from-iphone-to-mac/ | [S] |
| iCloud for Windows 11.1+: optimized versions download automatically into an iCloud Photos folder; opening a file fetches the full version. Not relevant to a Mac household. | https://support.apple.com/guide/icloud-windows/download-and-view-photos-and-videos-icw2ed20ffd1/icloud | [P\*] |
| Folder Actions, or the macOS 26 Folder automation trigger, can react to files landing in a folder. Something must still put them there, which means a manual export. | https://support.apple.com/en-us/125148 | [P\*]; conclusion [I] |

### 5.9 Future native iOS companion app (brief)

| Claim | Source | Tag |
|---|---|---|
| **Background Resource Upload extension.** "The system manages uploads on your app's behalf, processing them in the background even when people switch to other apps or lock their devices." | https://developer.apple.com/documentation/photokit/uploading-asset-resources-in-the-background | [P] |
| iOS 26.1: `PHBackgroundResourceUploadExtension` (deprecated in 27). iOS 27 and macOS 27: async `PHBackgroundResourceUploadJobExtension`. Not available in Simulator. | same | [P] |
| Requires **full** library access. The extension's Info.plist needs `BackgroundUploadURLBase`. Each job is a `URLRequest` you build, so an Authorization header works. The system enforces an in-flight job limit. | same | [P] |
| Server must answer an `OPTIONS` preflight (200 with `Upload-Limit`, or 501 if resumable upload is unsupported) and, for resumable upload, send a `104` informational response per the draft IETF protocol. | same | [P] |
| Apple tells developers to track progress with `fetchPersistentChanges(since:)` and shared app-group storage. | same | [P] |
| Report: the extension is never scheduled when iCloud Photos is enabled (iOS 26.4). No Apple reply found. A second thread asks why iCloud-optimized photos are not uploaded. | https://developer.apple.com/forums/thread/822256 ; https://developer.apple.com/forums/thread/819034 | [S] |
| Not mentioned in the iOS 27 or 27.2 release notes, so no fix is confirmed. | https://developer.apple.com/documentation/ios-ipados-release-notes/ios-ipados-27-release-notes | [P] |
| Older tools: `BGAppRefreshTask` (short), `BGProcessingTask` (minutes; only when the device is idle; system may interrupt), `BGContinuedProcessingTask` (iOS 26; starts in the foreground), background `URLSession` (transfers continue after suspension; cancelled if the user force-quits). | https://developer.apple.com/documentation/backgroundtasks ; https://developer.apple.com/documentation/foundation/urlsessionconfiguration/background(withidentifier:) | [P] |
| Limited-library picker: `presentLimitedLibraryPicker(from:)`. Limited mode cannot fetch user albums, so an album-driven app needs full access. | privacy article in 5.4 | [P] |
| App Review: privacy policy required (5.1.1 i); clear purpose strings; data minimization, "use the out-of-process picker or a share sheet rather than requesting full access" where possible (5.1.1 iii); background services only for intended purposes (2.5.4); minimum functionality (4.2); demo account and live backend for review. | https://developer.apple.com/app-store/review/guidelines/ | [P] |
| Free Apple Account: installs expire after 7 days and may lose the App Group the extension needs. | https://raw.githubusercontent.com/jstdlee/shoebox/main/README.md | [S, fetched] |
| TestFlight and App Store Connect need paid membership. | https://developer.apple.com/support/compare-memberships/ | [P] |

---

## 6. How each approach handles the hard cases

**Multiple family contributors**

1. Simplest and verified in principle: each parent runs the iPhone shortcut on their own phone with their own token. [I]
2. The Mac helper only sees the library of the logged-in Mac user. [I]
3. Shared Photo Library might let one Mac see both parents' photos, but album membership and API visibility are [U].
4. A new-style iOS 27 Shared Album gives full-resolution pooling in iCloud [P\*], but reading it programmatically is [U].

**Offline periods**

- Mac asleep for a week: the helper catches up on next wake. Use the change token, and fall back to a full album reconcile if the token expired. [P] for the mechanism.
- Phone offline at run time: the shortcut's upload fails and nothing retries. A window wider than the schedule interval (8 days for a weekly run) covers one miss. Two misses lose photos unless the window is wider or absent. [I]

**Authorization changes**

- PhotoKit: check status at every start; treat `limited` as a failure for this use. [P]
- Shortcuts: Photos access for the Shortcuts app and the per-host send permission can both be revoked in Settings. Have the server alert when a contributor has been silent for longer than expected. [I]

---

## 7. Shortcut recipe: album "Afterglow", last 8 days, multipart POST

Action names are given as they appear in Apple's guide or in the cited references. **None of these steps was run on a device.** The verification column says what each step rests on.

### One-time setup on the iPhone

| Step | Verified against |
|---|---|
| Create an album named `Afterglow` in Photos. | – |
| Settings → Privacy & Security → Photos → Shortcuts → Full Access. | [I] from PhotoKit's limited-library rule |
| Settings → Shortcuts → Advanced → turn on **Allow Sharing Large Amounts of Data**. | [P\*] |
| For reliable originals, consider Settings → [name] → iCloud → Photos → **Download and Keep Originals**. | [I]; Shortcuts behavior with Optimize Storage is [U] |

### Actions

| # | Action | Configuration | Verified against |
|---|---|---|---|
| 1 | **Find Photos** | Add Filter → **Album** **is** **Afterglow**. | [P\*] Apple guide ("Album is Portrait") |
| | | Add Filter → **Date Taken** **is in the last** **8** **days**. Leave the combiner on **All**. | "is in the last": [S] only. All / Any: [P\*] |
| | | Sort by **Date Taken**. Limit off. | [S]. Exact order label [U] |
| 2 | **Repeat with Each** | Input: the Photos output of step 1. | [P\*] |
| 3 | **Get Contents of URL** (inside the loop) | URL: `https://<your-host>/<ingest-path>` | [P\*] |
| | | Tap **Show More**. **Method**: **POST**. | [P\*] |
| | | **Headers** → **Add new header**: Key `Authorization`, Value `Bearer <token>`. | Headers control: [S]. Not in Apple's guide extract |
| | | **Request Body**: **Form**. Add new field, key `file`, value **Repeat Item**. | Form and file values: [S] quoting the action's own description; Apple lists Form [P\*]. Exact label of the field-type picker [U] |
| | | Optional extra text fields, for example `taken_at` set to Repeat Item → Date Taken. | [S]. Property picker labels [U] |
| 4 | **End Repeat** | Added automatically with step 2. | [P\*] |

Notes on the recipe:

- Do not set a Content-Type header. Shortcuts sets multipart for a Form with file values. [S]
- Do not add Convert Image unless the server cannot take HEIC. Conversion changes the bytes and can drop metadata; read Date Taken before converting. [S]
- Keep success and failure logic on the server. Branching on the response inside Shortcuts is reported as unreliable. [S]
- One request per photo keeps each request small. A long video may still exceed the unofficial timeout. [S]
- Live Photos will probably arrive as stills. [S]
- The date filter misses older photos added to the album this week (section 4).

### First run, by hand

| Step | Verified against |
|---|---|
| Run the shortcut once from the Shortcuts app with the phone unlocked. | – |
| Answer the Photos access prompt, and the prompt to send items to your host with **Always Allow**. | [S] |

### Automation

| OS | Steps | Verified against |
|---|---|---|
| **iOS 27** | Open the shortcut → **Edit** → **Automation** → choose **Time of Day** → set the time and **Repeat** (Weekly, pick a day; or Daily). | [P\*] |
| | **Edit** → **Info** → **Privacy** → turn on **Allow Running When Locked**. | [P\*] |
| | If the trigger shows a **Confirm Before Run** switch, turn it off. | [S] only |
| | Check whether the automation also appeared on an iPad or Mac, and leave it enabled on one device only. | [P\*] sync; [S] arrives off; [I] advice |
| **iOS 18–26** | Automation tab → new automation → **Time of Day** → **Run Immediately**; turn off **Notify When Run**; action: run the shortcut. | [S]; Apple's older wording is Ask Before Running [P\*] |

Pick a time when the phone is usually unlocked, on Wi-Fi and charging, for example early evening. Reports of skipped runs concentrate on locked, long-idle phones. [S]

---

## 8. What must be tested on a real device before committing

1. Does the uploaded file from Find Photos arrive as HEIC or JPEG, and at full resolution, with Optimize iPhone Storage on?
2. Does a Live Photo arrive with or without its video?
3. Does the automation fire with the phone locked, and can Find Photos read the album then?
4. What is the largest video that uploads successfully?
5. On iOS 27, what are the exact labels (Confirm Before Run), and does the automation sync to other devices enabled or disabled?
6. On the Mac: does a LaunchAgent-launched helper keep its Photos grant across reboot and rebuild with an Apple Development signature?
7. Does PhotoKit on the Mac list iCloud-only assets in the album, and download them when network access is allowed? (Apple says yes; one library says no.)
8. How long after a photo is added to the album on the iPhone does it appear on a sleeping-then-woken MacBook?
9. Do iOS 27 shared albums appear through PhotoKit, and with which resources?

---

## 9. Sources

Apple, fetched directly:

- PhotoKit and Photos framework reference: https://developer.apple.com/documentation/photokit , https://developer.apple.com/documentation/photos
- Background upload article: https://developer.apple.com/documentation/photokit/uploading-asset-resources-in-the-background
- Privacy article: https://developer.apple.com/documentation/photokit/delivering-an-enhanced-privacy-experience-in-your-photos-app
- TN3127 code signing requirements: https://developer.apple.com/documentation/technotes/tn3127-inside-code-signing-requirements
- Xcode build settings: https://developer.apple.com/documentation/xcode/build-settings-reference
- Release notes: https://developer.apple.com/documentation/macos-release-notes/macos-27-release-notes , https://developer.apple.com/documentation/ios-ipados-release-notes/ios-ipados-27-release-notes
- WWDC22 change history: https://developer.apple.com/videos/play/wwdc2022/10132/
- App Review Guidelines: https://developer.apple.com/app-store/review/guidelines/
- Membership comparison: https://developer.apple.com/support/compare-memberships/
- AppleScript Language Guide: https://developer.apple.com/library/archive/documentation/AppleScript/Conceptual/AppleScriptLangGuide/reference/ASLR_control_statements.html
- CloudKit JS: https://developer.apple.com/documentation/cloudkitjs

Apple, seen only through search extracts:

- Shortcuts User Guide, iOS 27 automations: https://support.apple.com/guide/shortcuts/add-automations-apdfbdbd7123/10.0/ios/27
- Find and Filter: https://support.apple.com/guide/shortcuts/add-filter-parameters-apdbdab3433f/ios
- Request your first API: https://support.apple.com/guide/shortcuts/request-your-first-api-apd58d46713f/ios
- Share shortcuts: https://support.apple.com/guide/shortcuts/share-shortcuts-apdf01f8c054/ios
- Command line: https://support.apple.com/guide/shortcuts-mac/run-shortcuts-from-the-command-line-apd455c82f02/mac
- New in version 27: https://support.apple.com/en-us/149045 ; new in Shortcuts 26: https://support.apple.com/en-us/125148
- Shared Albums limits: https://support.apple.com/en-us/148868 ; Shared Albums how-to: https://support.apple.com/en-us/108314
- Shared Photo Library: https://support.apple.com/en-us/118229
- iCloud Photos: https://support.apple.com/en-us/108782 ; downloads: https://support.apple.com/en-us/111762 ; transfer: https://support.apple.com/en-us/118257
- Image Capture: https://support.apple.com/guide/image-capture/transfer-images-imgcp1003/mac

Secondary sources are linked inline next to each claim.
