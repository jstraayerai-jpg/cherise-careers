# Printing and post

How a card gets from an approved design to a letterbox, what is real today, and what it
costs. The research behind these choices — with sources and what could not be verified —
is in [`research/fulfillment-providers.md`](research/fulfillment-providers.md).

## What works today

| Route | Status | Notes |
|---|---|---|
| **Simulated printer** | Working, tested | Default. Nothing is printed, mailed or charged. Ids start `SIM-`, orders are stored as `simulated` and wear a striped tag everywhere. Status advances on a short timer so the whole flow can be exercised. |
| **Lob, test mode** (`test_…` key) | Implemented; exercised against a stubbed API in tests. **Not yet run against Lob's servers** (this build environment could not reach them). | Lob validates the request and renders a proof PDF. Never prints or mails. |
| **Lob, live mode** (`live_…` key) | Implemented, same code path as test mode. **Never exercised** — by design nothing in development or the tests may place a paid order. | Prints in the US, mails USPS First-Class. Requires the server switch, consent, budget and your approval. |
| **Print it yourself** | Working, tested | Any card exports as a print-ready PDF (A6 or 4×6 in, 300 dpi, 3 mm / ⅛ in bleed, trim box set) with the address typeset and a stamp box. Take it to any print shop. |
| Print.one, EchtPost, Stannp | **Not built.** Researched only. | See "Denmark" below. |

## How an order is protected

- **One card per person per week.** The order's key is `afterglow:<household>:<ISO week>:<recipient>`
  and the database enforces it as unique. Approving twice, a retried job or a crash cannot
  create a second order. The same key is sent to Lob as its `Idempotency-Key`.
- **Unknown outcome ⇒ stop.** If a submission's result is unknown and the provider cannot
  de-duplicate, the order moves to *needs attention* instead of retrying blindly.
- **A real order needs all of:** a `live_` key, `AFTERGLOW_ALLOW_LIVE_ORDERS=true` on the
  server, parental consent recorded in Settings, room in the monthly spending limit,
  automations not paused, and your approval (with a confirmation that shows the cost).
- **Mode cannot change silently.** If the key changes between approval and submission
  (say, test → live), the order stops and asks you to approve again.
- **Cancel window.** Lob allows cancellation for about five minutes. After that the card
  is in production.

## Lob: what Afterglow sends

- `POST https://api.lob.com/v1/postcards`, HTTP Basic with the key, `Idempotency-Key` header.
- `size=4x6`, `mail_type=usps_first_class`, `use_type=operational`.
- Front and back as JPEG uploads, exactly 1875 × 1275 px (6.25 × 4.25 in at 300 dpi,
  including ⅛ in bleed). Nothing is hosted at a public URL.
- The back leaves Lob's ink-free zone white (3.2835 × 2.375 in, 0.275 in from the right and
  0.25 in from the bottom edge). Lob prints the address, barcode and postage there.
  **Check this against a test-mode proof before the first live card** — the dimensions come
  from Lob's help centre, not from a proof we rendered.
- Portrait designs are turned 90° to fit the landscape sheet.
- Lob does not return a price. Afterglow shows Lob's published list price as an *estimate*:
  about **$0.91** for a US card. International 4×6 carries a **$1.43** fee; whether that
  replaces or adds to the base price is not stated, so Afterglow assumes it adds (≈ $2.34).

## Florida

Use Lob. Printed in the US, so no border and no customs question; delivery is typically
7–11 days from approval (2 production days plus First-Class). Tracking events arrive only
in live mode.

One thing to check when you sign up: whether Lob accepts an account for a private
individual based in Portugal. The research could not confirm it either way. If it does not,
the researched fallbacks are Stannp US and thanks.io (adapters not built).

## Denmark — read this before you rely on it

1. **Who delivers.** PostNord stopped delivering letters in Denmark on 30 December 2025.
   Letters and postcards from abroad are now delivered by **dao** under a transitional
   arrangement. It works, but 2026 has seen documented delays and losses. **Do not expect a
   firm delivery date. Allow one to three weeks and expect the occasional card to go
   missing.** There is no delivery scan for an ordinary postcard; the only confirmation is
   your parents telling you.
2. **Today's working route: Lob international.** The same adapter mails 4×6 cards abroad
   from the US. Lob **requires a US return address** for international mail — add one in
   Settings → Printing & post. Your mother's Florida address is the obvious choice (ask her
   first; undeliverable cards return to it). Without a US return address Afterglow will not
   send to Denmark through Lob; it falls back to the simulator and says why on the card.
3. **The better route, not yet built: an EU printer.** Print.one (Netherlands, A6, EU-only
   data, 90-day deletion) is the best structural fit, but its price to Denmark and whether
   a private individual may hold an account are unverified. EchtPost (Germany, €3.81 all-in,
   verified) only accepts a front image — it typesets the back itself. Either would shorten
   the international leg; neither avoids dao.
4. **Always available:** export the A6 PDF and have it printed locally.

## Portugal

Same as Denmark: Lob international (with a US return address) today; an EU printer later;
or print the A6 PDF yourself.

## Routing

Settings → Printing & post chooses a printer per destination country (United States,
Denmark, Portugal, everything else). When the chosen printer cannot take a card — no key,
live orders switched off, no US return address — the card is simulated instead **and
carries a warning saying exactly why**. It never silently fails and never silently sends.

## What it costs

From Lob's published prices (November 2026), one US and one Danish card every week:

| | Per card | Per month (4.33 cards) | Per year |
|---|---|---|---|
| Florida, Lob | $0.91 | $3.94 | ≈ $47 |
| Denmark, Lob international (fee added) | $2.34 | $10.13 | ≈ $122 |
| Denmark, Lob international (if the fee is all-in) | $1.43 | $6.19 | ≈ $74 |

No monthly fee on Lob's Developer plan. AI curation adds cents per week; storage on your
own disk adds nothing. The Costs screen has a calculator for weekly / fortnightly / monthly
sending.

## Adding another printer

Implement `FulfillmentAdapter` (`server/src/fulfillment/adapter.ts`): `mode`, `available`,
`supports`, `specFor`, `quote`, `submit`, `status`, `cancel`. Register its print spec in
`shared/postcard/specs.ts` (trim, bleed, safe margin, the back's reserved zones) and add it
to `adapters()` in `registry.ts`. Templates are functions of geometry, so every design
already renders at the new size. Print.one would need the artwork wrapped in an HTML page
template rather than uploaded as an image, and — having no idempotency key — must rely on
Afterglow's own order record and stop for a human when an outcome is unknown.

## Privacy

Lob is a US company and processes data in the US; it offers a DPA. A card necessarily
discloses a photograph, a message and a postal address to the printer. Afterglow sends
nothing else: no original files, no metadata, no other photographs. Sending anything to a
real printer (test or live) requires parental consent to be recorded first.
