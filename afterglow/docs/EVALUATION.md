# Self-evaluation

Scored 1–10 against the brief's fourteen criteria, from evidence gathered in the build
environment on 28 November 2026. A score of 9 means "I would defend this to a critic";
anything a real photograph, a real printer or a real iPhone has not yet touched is capped
below that, whatever the screenshots look like.

## The evidence

| Check | Result |
|---|---|
| Automated tests (`npm test`) | **354 tests in 19 files, all passing**, about 55 s. No network; the Lob and Claude adapters run against stubs |
| Type check (`npm run typecheck`) | Clean |
| Browser walk-through (`npm run test:e2e`), phone size, dev and production builds | **20 of 20 steps pass**, no console errors, no failed requests, no sideways scrolling on any screen |
| Accessibility audit (`npm run test:a11y`: axe-core, WCAG 2.1 A/AA, 11 screens × 2 sizes) | **0 violations** (14 groups found on the first run, all fixed) |
| Load time, production build, phone, throttled "fast 4G", cold cache | Largest paint: Home **0.8 s**, Review 2.2 s, Inbox 2.1 s, Timeline 2.7 s. First script 118 KB compressed |
| Weekly run, 37 photographs, 3 recipients, no AI | Under 1 s |
| Print-ready render of one card (both sides + PDF) | About 1 s |
| Demonstration seed (37 scenes, 9 weeks of history) | 14 s |
| Scripted review: open, turn over, edit message, replace a photograph, approve all | 3.3 s of interaction |

Things that could **not** be exercised here: Anthropic's API (no key), Lob's API (host not
reachable, no key), anything on macOS or iOS, a real deployment.

## Scores

| # | Criterion | Score | Why not higher |
|---|---|---|---|
| 1 | Visual design | **9** | One coherent system across eleven screens; the postcards are the same renderer on screen and in print. Unproven on real phone photographs — only illustrations and flat test images have been through it. |
| 2 | User experience | **8** | The week is one sentence on Home and one button in Review; failures say what happened and offer a retry. Settings is long; toasts can sit over controls; there is no undo once a card is with the printer beyond Lob's five minutes. |
| 3 | Mobile usability | **8** | Bottom tab bar, 44 px targets, 16 px inputs, safe-area insets, no sideways scroll (asserted by the walk-through). All of it in an emulated 390 × 844 viewport — never on a physical iPhone. |
| 4 | Actual functionality | **7** | The whole loop works end to end with the simulated printer and the local or demonstration curator. The two integrations that make it *real* — Claude and Lob — are complete and tested against stubs but have never made a live call, and the PhotoKit exporter has never been compiled. |
| 5 | Automation reliability | **8** | Durable jobs, backoff, de-duplication, catch-up after downtime, DST-correct scheduling and idempotent orders are all covered by tests. It has not run for real weeks, and nothing outside the process watches it. |
| 6 | Technical architecture | **9** | Small, legible, each stage behind an interface, one renderer, one process. The seams for more households, other storage and other printers exist without being built out. |
| 7 | Privacy and security | **8** | Private by default, explicit eligibility, consent gate, scoped ingest tokens, metadata stripped, fail-closed AI flags, export and deletion — with tests on the gates. No second factor, no encryption at rest, no independent review. |
| 8 | Accessibility | **8** | Landmarks, labels, focus trapping in sheets, a keyboard-operable crop control, reduced-motion support, contrast fixed after the audit. Not tested with VoiceOver; a postcard preview is exposed as a labelled image rather than readable structure. |
| 9 | Performance | **8** | Fast on a throttled phone after adding compression and smaller screen images; the inbox pages and the timeline loads nine photographs a week. The font engine now loads in its own chunk beside the first script. The review and timeline still take 2.2–2.7 s to show their first card on a cold phone connection, because a card needs fonts, engine and photographs before it can draw. |
| 10 | Maintainability | **8** | Strict TypeScript, shared domain types, tests, a context document. Several screen components are 30–55 KB single files; there is no linter configuration and no CI. |
| 11 | Cost efficiency | **9** | No monthly fees. AI sees ≤ 512 px thumbnails once each — cents a week. Storage is local. A US card is about $0.91. |
| 12 | Emotional value | **7** | The object is right: a numbered card, a message in the recipient's language, a timeline that reads like a yearbook. But nobody has received one. This cannot honestly score higher until a card arrives. |
| 13 | Frictionlessness | **7** | After setup it is one look a week. Setup is not frictionless: accounts to open, a Shortcut to build by hand or a Mac helper to compile, a server to keep awake. |
| 14 | Production readiness | **6** | Builds, serves, migrates, backs up as a folder. Never deployed; live integrations unverified; single account; no monitoring. |

## What was found and fixed along the way

Each of these came from a test, an audit or a measurement, not from inspection.

1. **Withdrawing parental consent silently did nothing.** The settings merge treated
   `null` as "leave alone". Found by browser testing of Settings. Fixed; `null` now clears.
2. **The spending limit counted an order against itself**, blocking a card that fitted.
   Found by tests. Fixed; blocked orders no longer count as spent.
3. **Re-running a week overwrote a photograph the parent had swapped in.** Found by tests.
   Fixed with an explicit "edited by a parent" marker on the card.
4. **Forcing a re-run of a week already sent marked it "nothing to send".** Found by tests. Fixed.
5. **Lob files were 1876 × 1276 px, not 1875 × 1275.** Bleed was rounded before doubling.
   Found by checking the exported file. Fixed; trim and bleed stay fractional.
6. **Postcard text was cut off mid-word in print.** The font library's path optimiser
   emitted `NaN`. Found by looking at rendered cards. Replaced with our own serialiser, and
   a test now scans every template for `NaN`.
7. **Resetting the demonstration signed a guest out.** Found by the walk-through. Fixed.
8. **A Live Photo's video could be imported twice from a second device.** Found while
   testing the sync script. Fixed by recording the clip's hash on its still.
9. **Danish and Portuguese date lines were wrong** ("16–22. november"; digits and slashes
   in Portuguese). Found by tests. Fixed.
10. **Last week's design could repeat** when a good alternative existed. Found by tests. Fixed.
11. **Small grey labels and the accent button failed WCAG contrast**; a tab control carried
    an invalid ARIA attribute; several buttons' accessible names omitted their visible text.
    Found by calculation and by axe. Fixed.
12. **Pages were 2 MB and 2.7 s to paint on a phone connection.** Responses were not
    compressed, card previews used 2560 px images and the font engine sat in the first
    script. Fixed: Home paints in 0.8 s.
13. **Approve, reopen to fix a typo, approve again — and the card was never sent.** The
    cancelled order was found and returned untouched. Found by tests. Fixed: the same order
    is revived (still exactly one per person per week).
14. **A malformed `Origin` header produced a server error instead of a refusal.** Found by
    tests. Fixed.
15. **The timeline silently stopped at 500 photographs.** Found by reading my own query
    while scoring performance. Fixed: every week is counted, and each week's nine strongest
    photographs are loaded.
16. **Recipients created in the same instant could change order between requests.** Found
    in a screenshot. Fixed with a stable sort.
17. **A name such as "Michał" printed as "Micha".** The card typefaces lack the letter and
    it was dropped. Reported by the test author. Fixed by transliterating ("Michal").
18. **A Sunday card's date line read Sunday to Sunday — eight days.** Reported by the test
    author. Fixed: the card names the seven days ending on the day it was prepared.

## What stands between each score and a 9

Every item here needs something this environment does not have.

| Criterion | Needs | Blocked by |
|---|---|---|
| Visual design (hold at 9) | A week of real photographs through curation and crop; adjust the attention-based crop if faces are cut | Real photographs |
| User experience | A fortnight of actual use, then cut whatever was never touched | Time and a real user |
| Mobile usability | A physical iPhone: home-screen install, Photos picker, HEIC upload, thumb reach | Hardware |
| Actual functionality | First live Claude call (check descriptions stay restrained); Lob test-mode proof checked against the address zone; first live card | Credentials |
| Automation reliability | Four unattended Sundays; an external uptime check on `/api/health` | A deployment and time |
| Privacy and security | Second factor; encrypted volume; someone else reading the auth and file-serving code | A deployment; review |
| Accessibility | A VoiceOver pass on iPhone | Hardware |
| Performance | Server-rendered card thumbnails for lists, so only the card being edited needs the font engine; render timeline months as they scroll into view | Nothing — next on the list |
| Maintainability | Split the largest screens; add ESLint and CI | Nothing — next on the list |
| Emotional value | A card on a grandmother's fridge | The first real order |
| Frictionlessness | Compile the Mac helper once; or build the Shortcut once | macOS / iOS |
| Production readiness | Deploy; backups; a month without touching it | A server |
