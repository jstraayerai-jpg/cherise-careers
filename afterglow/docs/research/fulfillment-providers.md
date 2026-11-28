# Afterglow — postcard fulfillment providers (print + mail by API)

Research date: **2026-11-28**. Scope: a private household in Portugal sending ~2–3 photo postcards a week by API to (1) Florida, USA, (2) Denmark, and occasionally (3) Portugal.

## 0. How to read this document

### Verification markers

Every claim carries one of these markers. They are deliberately stricter than "I found it somewhere".

| Marker | Meaning |
|---|---|
| **[P]** | **Vendor-primary, read directly.** I opened the vendor's own machine-readable source in this session: the vendor's OpenAPI spec on GitHub, or the vendor's official SDK package on npm/PyPI. |
| **[V]** | **Vendor page, via search.** The fact comes from a page on the vendor's own domain (URL given), but I could only see it through the web-search tool's summary/quotes. I did **not** open the page myself. Treat as "very likely right, re-check before relying on an exact number". |
| **[S]** | **Secondary source** (news outlet, regulator-adjacent body, review site, forum), via search. |
| **[CNV]** | **Could not verify.** Nothing reliable found. Not a guess — a known gap. |

### Important limitation of this research

Direct page fetches (`WebFetch`, `curl`) to vendor sites were **blocked by this session's network allowlist** (the environment only allows a fixed list of unrelated hosts plus package registries). What did work: the web-search tool (server-side), `raw.githubusercontent.com`, the npm registry and PyPI. Consequences:

- API shapes for **Lob, PostGrid, Print.one, ClickSend, Pingen, thanks.io, Intelliprint** are **[P]** (read from vendor spec/SDK).
- **Prices, artwork specs on help pages, plan terms, privacy terms** are mostly **[V]**.
- Nothing here was confirmed by signing up or placing an order (per instructions).

To upgrade the [V] items to directly verified, these hosts would need to be allowed in the session's network settings: `docs.lob.com`, `help.lob.com`, `www.lob.com`, `s3-us-west-2.amazonaws.com` (Lob template PDFs), `print.one`, `help.print.one`, `docs.print.one`, `api.echtpost.de`, `echtpost.de`, `www.stannp.com`, `knowledge.stannp.com`, `docs.postgrid.com`, `www.postgrid.com`, `thanks.io`, `docs.thanks.io`, `info.thanks.io`, `www.upu.int`, `www.ctt.pt`, `dao.as`, `www.trafikstyrelsen.dk`, `about.usps.com`.

---

## 1. Recommendation in brief

| Question | Answer |
|---|---|
| **First real postcard to Florida, least friction** | **Lob**, Developer plan ($0/month), 4x6 First-Class postcard, printed in the US, about **$0.91** per card. Fallback if Lob onboarding is awkward for a non-US individual: **Stannp US** (Free plan, $1.00/card, `test=true` flag). |
| **Denmark (printed in Europe)** | **Print.one** (Netherlands; A6; fully custom front and back; test keys; EU-only data; 90-day deletion) — **provided** its international price and private-individual sign-up check out at registration (both [CNV]). Verified-price fallback: **EchtPost** (Germany; **€3.81 incl. VAT** per card worldwide, real stamp, sandbox keys). |
| **Portugal** | Same as Denmark: Print.one, fallback EchtPost. |
| **One provider for everything (stopgap)** | Lob can mail a 4x6 from the US to Denmark/Portugal (about $2.34 if the international fee is additive), but it needs a **US return address** and adds ~5–9 business days. |
| **Monthly cost, 1 US + 1 DK per week** | About **$3.94** (US via Lob) + **€16.51** (DK via EchtPost, the only EU option with a verified all-in price) per month. With Lob for both: about **$14.07** per month. No monthly fees on any recommended plan. See §6.4. |

Two things affect feasibility more than vendor choice:

- **Denmark:** inbound postcards are delivered, but by **dao** (not PostNord) under a transitional arrangement, and dao's 2026 reliability record is poor. Treat delivery dates as soft. See §3.
- **USA:** the 2025 de minimis change hit **goods**, not letters or postcards. A US-printed card sidesteps it completely. See §4.

---

## 2. Comparison table

Prices are per single postcard including postage, lowest-volume tier, in the vendor's currency.

| Provider | Self-serve for an individual? | Fixed fee | To US | To DK | To PT | Printed in | Postcard formats | Price per card | Test mode | Idempotency | Verdict |
|---|---|---|---|---|---|---|---|---|---|---|---|
| **Lob** | API keys self-serve; payment method needed for live [P]. Non-US individual eligibility [CNV] | $0 (Developer) [V] | Yes, domestic | Yes, 4x6 only [P] | Yes, 4x6 only [P] | USA only | 4x6, 6x9, 6x11 [P] | US **$0.909**; international fee **$1.429** [V] | `test_` keys, renders PDF + thumbnails, never mails [P] | `Idempotency-Key` header, 24 h [P] | **Pick for US** |
| **Print.one** | Free account, no subscription, no minimum [V]. Consumer eligibility [CNV] | €0 [V] | Yes (from NL) [V] | Yes [V] | Yes [V] | Netherlands | A6, A5, square 15 [P] | From €0.74 excl. VAT (NL). International: [CNV] | TEST keys, never printed [V] | None found [CNV] | **Pick for DK/PT** (conditional) |
| **EchtPost** | Free account, key in account, no minimum, no subscription [V] | €0 [V] | Yes [V] | Yes [V] | Yes [V] | Germany [CNV for exact site] | One postcard format; motif 1795×1287 px [V] | DE €3.45; **rest of world €3.81**, incl. VAT [V] | `ep_test_` sandbox keys [V] | [CNV] | **Fallback for DK/PT** |
| **Stannp** | Free plan exists [V]; top-up minimum [CNV] | $0 Free / $12 Starter [V] | Yes (US account) | Via UK/EU account; price [CNV] | [CNV] | US, UK, Canada by account region; EU site [CNV] | US: 4x6, 6x9, 6x11. UK: A6, A5 [V] | US 4x6 **$1.00** on Free [V]; UK A6 £0.96 [V] | `test=true` returns sample PDF, no charge [V] | [CNV] | **Fallback for US** |
| **PostGrid** | Free Starter plan; live needs payment method [V] | $0 Starter [V] | Yes | International supported; route/price [CNV] | [CNV] | US, plus partner network [CNV by country] | 6x4, 9x6, 11x6 [P] | US 4x6 $0.902 [V] ($0.862 [S]) | `test_sk` keys; status simulation endpoint [P] | `Idempotency-Key` [V] | Viable US alternative |
| **thanks.io** | Free account, PAYG [P][V] | $0 PAYG [V] | Yes | Yes, international supported [V] | Yes [V] | USA [CNV] | 4x6, 6x9, 6x11 [P] | US $1.13; international **$2.28** [V] | Dashboard toggle, orders auto-cancelled [P] | [CNV] | Viable; handwriting-style back |
| **ClickSend** | **Postcards closed to new customers** [V] | — | — | — | — | AU, US, UK [V] | A5 only [V] | n/a | — | — | **Ruled out** |
| **Pingen** | Yes, no approval [V] | — | — | — | — | CH + local partners [V] | **Letters only, no postcards** [P] | n/a | Staging environment [P] | — | **Ruled out** |
| **Intelliprint** | Yes [V] | [CNV] | [CNV] | [CNV] | [CNV] | UK [V] | A6, A5 [V] | UK A6 from £0.89 [V]; international [CNV] | `testmode: true` [P] | [CNV] | UK-focused; not preferred |
| **Click2Mail** | Yes [V] | $0 | Yes | 4.25x6 "qualifies for non-US addresses" [V] | [CNV] | USA | 4.25x6 and larger [V] | From $1.07; intl ~$1.25 (old page) [V] | [CNV] | [CNV] | Not preferred |
| **Postalytics** | Subscription-oriented | [CNV] | Yes | **No** — US and Canada only [V] | **No** | USA/Canada | — | — | — | — | **Ruled out** |
| **Handwrytten** | Yes, API keys self-serve [P] | — | Yes | ~190 countries [S] | [S] | USA | Folded/flat **cards in envelopes**, not postcards | Intl +$0.10 surcharge + postage [V]; base price [CNV] | [CNV] | [CNV] | Different product |
| **Simply Noted** | [CNV] | [CNV] | Yes | Portal mails within US only [V] | No | USA | Handwritten cards | [CNV] | [CNV] | [CNV] | **Ruled out** |
| **MyPostcard** | **No** — B2B account + API access request [V] | [CNV] | Yes | Yes | Yes | "International printing network" [V] | [CNV] | [CNV] | [CNV] | [CNV] | Not self-serve |
| **POKAmax** | **No** — live key only after agreeing prices [V] | — | Worldwide [S] | [S] | [S] | Germany | [CNV] | Contract | Test mode by default [V] | — | Not self-serve |
| **Postando / Popcarte / Fizzer** | No public developer API found [V]/[CNV] | — | — | — | — | DE / FR / FR | — | — | — | — | **Ruled out** |
| **Prodigi** (POD) | Yes | $0 | Yes | Yes | Yes | Classic postcard: **UK only** [V] | Classic postcard mailed bare; fine-art postcards in packs | [CNV] | Sandbox exists [CNV] | [CNV] | Mails direct, but you render the address and stamp yourself |
| **Gelato** (POD) | Yes | $0 | — | — | — | Global network | Postcards sold as **packs**, shipped with tracking [V] | — | — | — | Parcels only |
| **Cloudprinter / Peecho** (POD) | B2B | — | — | — | — | Global networks | Postcards listed as products [S]; mailing mode [CNV] | — | — | — | [CNV]; assume parcels |

---

## 3. Condition A — Denmark in late 2026

### What happened

- **PostNord delivered its last letter in Denmark on 30 December 2025** and left the letter market to focus on parcels. [V] [PostNord press release](https://group.postnord.com/news-media/2025/postnord-to-discontinue-handling-mail-in-denmark-in-2026--focusing-exclusively-on-parcels/); [S] [UPU, Aug 2026](https://www.upu.int/en/news/2026/august/denmarks-postal-reform-letters-legislation-and-lessons-learned)
- **dao (Dansk Avis Omdeling A/S)** has delivered letters in Denmark since 1 January 2026. [S] [UPU](https://www.upu.int/en/news/2026/august/denmarks-postal-reform-letters-legislation-and-lessons-learned); [S] [Copenhagen Post, Nov 2025](https://cphpost.dk/2025-11-04/news/round-up/dao-takes-over-mail-delivery-from-postnord/)

### Who delivers a postcard arriving from abroad

- **dao delivers letters received from abroad.** DR: if you send or receive letters from abroad, dao now delivers them; it has an agreement with the Transport Ministry to do so in 2026, described as a transitional arrangement. [S] [DR](https://www.dr.dk/nyheder/indland/postnord-omdeler-deres-sidste-brev-saadan-kan-du-fremover-sende-breve)
- The Danish Transport Authority says dao takes over responsibility for letters to and from abroad. [S, government page via search] [Trafikstyrelsen](https://www.trafikstyrelsen.dk/post-og-koerekort/landsdaekkende-omdeling-af-breve/hvordan-sender-du-et-brev-fra-1-januar-2026)
- The UPU describes the split: **"DAO handles letters containing documents, while PostNord Denmark handles items containing goods"**, under a transitional arrangement. A postcard is a document item, so it goes to dao. [S] [UPU](https://www.upu.int/en/news/2026/august/denmarks-postal-reform-letters-legislation-and-lessons-learned)
- **PostNord still runs the international postal terminal at Kastrup.** [S] [Copenhagen Post](https://cphpost.dk/2025-11-04/news/round-up/dao-takes-over-mail-delivery-from-postnord/); [S] [Lovguiden](https://www.lovguiden.dk/det-offentlige/transportministeriet/2025-11-04-prisen-for-udlandsbreve-falder-til-46-kroner)
- International mail handling is to be put out to tender, with a new arrangement from **1 January 2028**. Reported in one search summary of the UPU article; a second pass did not reconfirm it. [S, weak]
- Denmark remains bound by UPU obligations to exchange international mail. [S] [UPU](https://www.upu.int/en/news/2026/august/denmarks-postal-reform-letters-legislation-and-lessons-learned)

### Is it working normally?

Inbound delivery **functions**, but "normally" overstates it:

- January 2026: dao delivered 4.5 million letters and received about **15,000 enquiries about late or missing letters**; its director apologised. [S] [Copenhagen Post, 30 Jan 2026](https://cphpost.dk/2026-01-30/news/round-up/15000-contacted-dao-about-delayed-letters/)
- February 2026: Region South Denmark reported delayed or missing patient letters after the switch. [S] [The Local, 3 Feb 2026](https://www.thelocal.dk/20260203/danish-health-authority-says-patient-letters-delayed-after-switch-to-new-service)
- September 2026: Democrats Abroad Denmark warned voters **not to rely on dao** for ballots to the US; their test letters took **more than 30 days** to reach the US. This is the outbound direction, but it is the most recent evidence about dao's international handling. [S] [Copenhagen Post, 23 Sep 2026](https://cphpost.dk/2026-09-23/life-in-denmark/americans-voting-from-denmark-could-face-postal-problems-and-other-internationals-may-be-next/)
- dao's own stated transit time for international letters is **4–16 working days depending on country** (outbound). [V] [dao.as](https://dao.as/privat-breve/)
- **No statistics specific to inbound international letters in autumn 2026 were found.** [CNV]
- **USPS:** no 2026 USPS service alert suspending letters or postcards to Denmark was found. The USPS Denmark alert page shows no disruptions, but looks stale. [V, weak] [USPS international alerts](https://about.usps.com/newsroom/service-alerts/international/)
- **Provider notices about Denmark as a destination:** none found for Lob, Stannp, PostGrid, Print.one, EchtPost or thanks.io. Absence of a notice is not confirmation. [CNV]

### What this means for Afterglow

- A postcard to a Danish home address is feasible from both the US and the EU. The last mile is dao either way.
- Printing in the EU (Netherlands or Germany) shortens the international leg. It does not avoid dao.
- **Do not show the grandparents-in-Denmark flow a hard delivery date.** Budget 1–3 weeks and expect occasional losses.
- There is no delivery scan for an ordinary postcard to Denmark from any provider. Lob's tracking stops at "International Exit" [P]. The only confirmation is the recipient.
- A Danish-printed alternative exists only for **letters**, not postcards: Postly.dk prints and hands to dao, **89 DKK** per letter including postage and VAT. [V] [postly.dk/priser](https://postly.dk/priser). Too expensive for weekly use; noted as a contingency.

---

## 4. Condition B — United States and the 2025 customs changes

- Executive Order 14324 (30 July 2025) suspended duty-free de minimis treatment for all countries from **29 August 2025**. The suspension was written into customs regulations on **24 June 2026**, with a new postal informal entry process effective 24 July 2026. It is still in force. [S, US government] [Federal Register 2026-12669](https://www.federalregister.gov/documents/2026/06/24/2026-12669/indefinite-suspension-of-the-de-minimis-exemption-for-mail-shipments-and-new-postal-informal-entry)
- Around 88 postal operators suspended US-bound **parcels/goods** at some point. [S] [Ship24 summary citing UPU](https://www.ship24.com/blog/which-postal-operators-now-ship-to-the-us-and-how)
- **Letters, documents and postcards were carved out by the operators that matter here:**
  - **CTT (Portugal):** goods to the US suspended from 26 August 2025; simple correspondence — letters, documents and postcards — **not affected**. [V] [ctt.pt](https://www.ctt.pt/particulares/enviar/regras-cuidados-envios/suspensao-envios-estados-unidos-da-america)
  - **Deutsche Post / DHL:** "no changes for the shipping of documents in letters". [V] [DHL Group, 22 Aug 2025](https://group.dhl.com/en/media-relations/press-releases/2025/new-us-customs-regulations-temporary-restrictions-on-postal-goods-shipping-to-the-us-for-private-and-business-customers.html)
  - **PostNord (Denmark/Sweden):** goods paused from 23 August 2025; "letters without goods will not be affected". [V] [PostNord](https://group.postnord.com/news-media/2025/postnord-is-temporarily-pausing-certain-goods-to-the-united-states-and-puerto-rico/)
  - **Posti (Finland), page updated 28 Oct 2026:** letters, cards and documents "can still be sent as usual". [V] [posti.fi](https://www.posti.fi/en/latest-news-at-posti/trump-administration-decision)
- A few operators outside Europe did pause all mail briefly; one tracker notes letter/document services "restored" in September 2025 without naming the operator. [S] [Global Trade Alert](https://globaltradealert.org/reports/Global-Suspensions-Parcel-Shipments-US)
- **Status now:** most major operators have resumed goods on duty-paid or business-only terms. CTT reportedly resumed goods to the US on 29 May 2026. [S, single source] [Parcelrush](https://parcelrush.com/pt/blog/expedicao-ecommerce-eua-ctt-bloqueio-solucoes). PostNL's letter policy specifically (relevant to Print.one) was not checked. [CNV]
- **Conclusion:** an ordinary postcard from Europe to the US is a document item, needs no customs declaration, and was not the target of the suspensions. **A card printed in the US (Lob, Stannp US, PostGrid, thanks.io) never crosses a border and avoids the question entirely** — one more reason to print the Florida card in the US.

---

## 5. Provider details

### 5.1 Lob — recommended for the US

Sources: [P] [Lob OpenAPI spec v1.22.0 on GitHub](https://raw.githubusercontent.com/lob/lob-openapi/main/dist/lob-api-bundled.yml) (read in full for the postcard resource); [V] help-centre and pricing pages as linked.

**Access and plans**
- Test and live API keys per account; "a payment method must be added to your account to make live API requests". [P]
- Developer plan: **$0/month**; Startup $260/month; Growth $550/month. [V] [lob.com/pricing](https://www.lob.com/pricing)
- Developer mailing cap: help centre (dated 11/01/2026) says **500 mailings/month**; the pricing page says "up to 6,000 mailings". Either is far above Afterglow's volume. [V, conflicting]
- Developer plan gets **1 live webhook**; unlimited in test mode. [V] [lob.com/pricing](https://www.lob.com/pricing), [P] spec
- Whether a non-US private individual can complete sign-up without business details: **[CNV]**. The Terms only require accurate account info and no sanctions exposure. [V] [lob.com/terms](https://www.lob.com/terms)

**Destinations, print location, delivery**
- Printed in the US, carrier USPS (`carrier: "USPS"` is the only enum value). [P]
- **"Only `4x6` postcards can be sent to international destinations."** [P]
- International mail **requires a US return address**: `from` is "*Required* if `to` address is international" and is typed as a US address. [P] Help centre: "US-based return addresses are required on all outbound international mail". [V] [International mail](https://help.lob.com/print-and-mail/building-a-mail-strategy/international-mail)
- `usps_standard` cannot be used for 4x6 or for international. First-Class is the only class for Afterglow. [P]
- Production: `print_speed: core` = 2 production business days. [P]
- Delivery: domestic First-Class 5–7 business days; international adds 5–7 (one page) or 7–9 (another page) business days. [V, conflicting] [Mailing classes](https://help.lob.com/print-and-mail/building-a-mail-strategy/mailing-classes-and-postage), [Tracking](https://help.lob.com/print-and-mail/getting-data-and-results/tracking-your-mail)

**Artwork (4x6)**
- PDF, PNG and JPG "must be sized at 4.25"x6.25" ... at 300 DPI"; HTML is rendered to the size. [P]
- Full-bleed file: **6.25 × 4.25 in = 1875 × 1275 px at 300 DPI**. Trim: 6 × 4 in (1800 × 1200 px). Bleed: 0.125 in (37.5 px) per side. [P] for inches; pixels are my arithmetic.
- Safe zone: keep critical content at least **1/8 in inside the trim** = 0.25 in (75 px) from the file edge → safe area 1725 × 1125 px. [V] [Postcard specs](https://help.lob.com/print-and-mail/designing-mail-creatives/mail-piece-design-specs/postcards)
- **Back: Lob prints the address and postage in an ink-free zone.** Size **3.2835 in wide × 2.375 in tall**, positioned **0.275 in from the right edge and 0.25 in from the bottom edge**, offsets stated as including bleed. [V] same page
  - In pixels on the 1875 × 1275 back canvas (origin top-left; my arithmetic): about **985 × 713 px**, spanning **x ≈ 807 → 1793, y ≈ 488 → 1200**.
  - Conservative rule: keep the bottom-right **1075 × 795 px** corner free of anything that matters.
  - Verify against the official template before production: [4x6 template PDF](https://s3-us-west-2.amazonaws.com/public.lob.com/assets/templates/postcards/4x6_postcard.pdf) (linked from the spec, not opened), and by rendering a test-mode proof.
- You supply the whole back; Lob overprints the zone. Postcards must not show PII outside the ink-free zone. [V]
- Whether the zone differs for international addresses: **[CNV]**.
- Artwork input, four ways [P]:
  - HTML string, under 10,000 characters.
  - Saved template id (`tmpl_…`).
  - Remote URL: HTTPS, **5 MB limit, must download within 40 s**. The spec's pattern only allows `.html`, `.htm`, `.pdf`, `.png`, `.jpg` and **no `?` or `&`** — so a signed URL with a query string, or a `.jpeg` extension, does not match. Use a clean public URL or upload instead.
  - Local file via `multipart/form-data`.

**Price** [V] [help.lob.com pricing details, table dated 11/01/2026](https://help.lob.com/print-and-mail/ready-to-get-started/pricing-details)
- 4x6 First-Class: **$0.909** (the column appears to be Developer; lob.com/pricing still shows "$0.905").
- **International 4x6 Postcard Fee: $1.429**, same at every tier. Whether this is added to the base price or replaces it is **[CNV]**. Additive reading: **$2.338**.

**Sandbox, idempotency, webhooks, cancellation** [P]
- Test keys (`test_…`) "always validate request arguments, simulate live environment behavior ... never print, mail". A test postcard returns a rendered PDF `url` and `thumbnails`. `tracking_events` are not populated in test mode.
- `Idempotency-Key` header (or `idempotency_key` query parameter). Keys expire after 24 hours; unique per mode and resource.
- Cancellation window: **5 minutes** by default; not editable on Developer [V]. Cancel with `DELETE /v1/postcards/{id}`.
- `send_date` scheduling (up to 180 days) is "exclusive to certain customers" — may not be on Developer.
- Webhook event types: `postcard.created`, `postcard.rendered_pdf`, `postcard.rendered_thumbnails`, `postcard.deleted`, `postcard.mailed` (Enterprise only), `postcard.in_transit`, `postcard.in_local_area`, `postcard.processed_for_delivery`, `postcard.delivered`, `postcard.re-routed`, `postcard.returned_to_sender`, `postcard.international_exit`, `postcard.failed`, `postcard.rejected`, `postcard.viewed`.
- Rate limit: 150 requests / 5 s per endpoint.

**API basics** [P]
- Base URL `https://api.lob.com/v1`. Auth: HTTP Basic, API key as username, empty password.
- Create: `POST /postcards`. Body as JSON, form-urlencoded or multipart.
  - Required: `to`, `front`, `back`, `use_type` (`marketing` or `operational`; null only if an account default is set).
  - `to` inline: `name` (or `company`), `address_line1`, `address_line2`, `address_city`, `address_state`, `address_zip`, `address_country`. Name max 40 characters. Non-US addresses are only upper-cased, not verified.
  - Optional: `from`, `size` (default `4x6`), `mail_type` (default `usps_first_class`), `description`, `metadata`, `merge_variables`, `send_date`.
- Status: `GET /postcards/{id}`. List: `GET /postcards`.
- Response fields: `id` (`psc_…`), `url` (signed PDF link, expires in 30 days), `thumbnails[]` (small/medium/large), `expected_delivery_date` (YYYY-MM-DD), `send_date`, `carrier`, `status` (`processed` → `rendered` | `failed` — this is the render status), `failure_reason`, `tracking_events[]`, `to`, `from`, `date_created`, `metadata`. **Price is not returned.**

**Privacy**
- US company; customer data may be processed outside the customer's country. [V] [Terms](https://www.lob.com/terms)
- A DPA exists (dated Sept/Nov 2025). [V] [Lob DPA PDF](https://cdn.prod.website-files.com/5e1e5c62fa3d4447af417098/69126262249fa17cdac41d98_11.2025.Lob_Data_Processing_Agreement.pdf)
- Returned asset links expire after 30 days [P]; how long Lob retains the artwork itself: **[CNV]**.

### 5.2 Print.one — recommended for Denmark and Portugal (conditional)

Sources: [P] official client [`@print-one/print-one-js` 1.5.0](https://github.com/Print-one/print-one-js) (read from the npm tarball); [V] [help.print.one](https://help.print.one/api/documentation), [print.one/pricing](https://print.one/pricing/).

**Access and plans**
- "Create your free account"; no subscription, no monthly cost, no minimum spend. [V] [How it works](https://print.one/how-it-works/)
- Billing: prepaid balance top-up, then one consolidated monthly invoice (printing, postage, VAT). [V] [help.print.one (NL)](https://help.print.one/nl/facturering/maandelijkse-facturen)
- Print.one BV, Zwolle, NL. Marketing addresses business customers. No clause excluding consumers was found, and none confirming them. **[CNV]** [Terms](https://print.one/terms-and-conditions/)

**Destinations, print location, delivery**
- Sends "to all countries in the world". [V] [print.one](https://print.one/)
- Printed in the Netherlands: every working day at 06:00 incoming orders are printed and handed to the postal service. [V]
- Delivery: ~48 h for 95% of Dutch mail; **2–4 days within Europe; 4–14 days outside Europe**. [V] [Destinations](https://help.print.one/mailing/destinations)
- The API reports a `definitiveCountryId` and `deliverySpeed` per order. [P]

**Artwork** [V] [Specifications](https://help.print.one/designs/specifications), [Design guides](https://help.print.one/designs/design-guides)
- Formats: `POSTCARD_A6`, `POSTCARD_A5`, `POSTCARD_SQ15`, `GREETINGCARD_SQ14`. [P] Finish: `GLOSSY` or `MATTE`. [P]
- **A6: 1819 × 1311 px including a 35 px (3 mm) bleed on every side** → trim 1749 × 1241 px (148 × 105 mm, ≈300 DPI). A5: 2551 × 1819 px. SQ15: 1819 × 1819 px.
- Safe zone: shown as a green line in the editor; width in mm **[CNV]**.
- **Back: the right-hand part is reserved** for address, postal barcodes and postage mark and cannot be used. Exact rectangle **[CNV]** — it is in the downloadable A6 design guide, which I could not open.
- Artwork is supplied as **HTML template pages** (one per side), not as an uploaded PDF/PNG. Images are referenced from the HTML; there is also a `customfiles` upload endpoint. [P] Merge variables are supported, so one template with an image-URL variable can serve every weekly card.

**Price**
- "From €0.74 excl. VAT" — a Netherlands figure. [V] [print.one/register](https://print.one/register/)
- **International price per card: [CNV].** It exists only in the dynamic calculator on the pricing page. Check it before committing.

**Sandbox, webhooks, cancellation**
- TEST and LIVE API keys. "Orders created with a TEST key are never printed or sent"; that is the only difference. Live orders are printed and sent right away. [V] [Authentication and API keys](https://help.print.one/api/authentication-and-api-keys)
- Orders carry `isBillable`. A rendered PDF preview can be downloaded per order. [P]
- Idempotency support: none in the client. **[CNV]**
- Webhooks: events `order_status_update`, `template_preview_rendered`, `batch_status_update`, `coupon_code_used`, `qr_code_scanned`; signature header `x-webhook-hmac-sha256`. [P]
- Cancel: `POST /orders/{id}/cancel`. [P] The help page says Print.one itself cannot stop an order once submitted with a live key [V] — so the cancel window is short and not documented. **[CNV]**

**API basics** [P]
- Base URL `https://api.print.one/v2` (a `v3` exists for campaigns). Auth header: `x-api-key`.
- `POST /templates` — `name`, `format`, `labels[]`, `pages[]` of `{ content: "<html>" }`.
- `POST /orders` — `recipient` { `name`, `address`, `addressLine2?`, `postalCode`, `city`, `country` (2-letter) }, `templateId`, optional `sender`, `finish`, `mergeVariables`, `billingId`, `sendDate`, `sendDateOffset`, `metadata`.
- `GET /orders/{id}`; `GET /storage/order/preview/{id}` (PDF).
- Order fields: `id`, `status`, `friendlyStatus`, `errors[]`, `sendDate`, `isBillable`, `definitiveCountryId`, `deliverySpeed`, `format`, `finish`, `createdAt`, `updatedAt`, `anonymizedAt`, `metadata`. **No expected delivery date and no price.**
- `status` values: `order_created`, `order_pdf_created`, `order_pdf_queued`, `order_scheduled`, `order_pdf_delivered`, `order_cancelled`, `order_failed`. `friendlyStatus`: Processing, Success, Sent, Scheduled, Cancelled, Failed.

**Privacy** [V] [Processing agreement](https://print.one/processing-agreement/)
- "All your data remains within the borders of the European Union."
- Personal data is **deleted after 90 days by default**; a shorter period is available on request. Orders expose `anonymizedAt`. [P]
- A processing agreement is accepted at registration. This is the strongest privacy position of the providers reviewed.

### 5.3 EchtPost — verified-price fallback for Denmark and Portugal

Sources: all [V] — [API v2 docs](https://api.echtpost.de/v2/docs), [Postkarten-API](https://echtpost.de/postkarten-api), [Zahlung und Versand](https://echtpost.de/zahlung-und-versand), [AVV](https://echtpost.de/avv).

- **Access:** free account; API key available directly in the account; no minimum, no subscription. Marketing, support and contract are in German; the API docs are in English.
- **Destinations:** Germany and "rest of the world" at one flat rate. Print site and delivery estimate abroad: **[CNV]**.
- **Price, single card with a real stamp:** Germany **€2.90 net / €3.45 incl. VAT**; rest of world **€3.20 net / €3.81 incl. VAT**. Business rebate from 10 cards/month. The surcharge is the same for every foreign country.
  - Deutsche Post's international postcard rate is €1.25 in 2026 and is planned to rise to €1.45 on 1 Jan 2027, subject to the regulator. [S] EchtPost's price may follow.
- **Artwork:** motif image **1795 × 1287 px** (landscape) or 1287 × 1795 (portrait). The back carries a **text field of 72 × 91 mm** rendered by EchtPost in a chosen font, plus the address. A fully custom back does not appear to be supported. Bleed and safe margins: **[CNV]**.
- **Sandbox:** choose Live or Sandbox when creating a key; sandbox keys start with **`ep_test_`**; sandbox cards are stored separately, not billed, not printed.
- **API basics:** base `https://api.echtpost.de/v2`. Auth: `X-Api-Key` header or `Authorization: Bearer`; keys in the URL are rejected. OAuth 2.1 with PKCE also offered.
  - Flow: check balance → `POST /v2/cards/preview_fit` (422 `text-does-not-fit` as RFC 7807) → `POST /v2/cards`.
  - `POST /v2/cards` fields seen: `motive_id`, `content`, optional `font`, `deliver_at`, and `recipient_ids` / `group_ids` / inline `recipients`. `POST /v2/cards/from_template` also exists. How a motif image is uploaded: **[CNV]**.
  - Status: fetch by id; `GET /v2/cards` filters by `pending`, `scheduled`, `sent`, `canceled`.
  - Cancel: `DELETE` on the card, asynchronous; 409 once past the cancellable window ("until printing").
  - Webhook: `card.sent`. Rate limit: 10 creates/minute. OpenAPI 3.1 at `api.echtpost.de/v2/openapi.json`.
  - Idempotency: **[CNV]**.
- **Privacy:** published AVV (GDPR processing agreement); processing **exclusively in the EU/EEA**; hosting by Hetzner; data destroyed on termination or on request. Retention period for images and addresses: **[CNV]**.

### 5.4 Stannp — fallback for the US

Sources: all [V] — [Postcards API](https://www.stannp.com/us/direct-mail-api/postcards), [US detailed pricing](https://www.stannp.com/us/detailed-pricing), [knowledge base](https://knowledge.stannp.com/us/how-to-send-a-postcard-through-api).

- **Plans (US):** Free $0/month, Starter $12, Growth $48, Premium $315; no minimum order quantities. Whether the API is available on Free is implied ("API tools/log" listed) but not confirmed. Top-up minimum: **[CNV]**.
- **Price:** US 4x6 on Free **$1.00**, on Starter $0.94 (up to 1,000). A marketing page shows $0.80 — conflicting. UK A6 **£0.96** pay-as-you-go. International surcharge: **[CNV]**.
- **Regions:** the API host depends on the account region — `https://api-us1.stannp.com/v1`, `https://api-eu1.stannp.com/v1`, `api-ca1`. An older host `us.stannp.com/api/v1` also appears. A US account and a UK/EU account are separate. Whether the EU region prints in the EU or in the UK: **[CNV]**.
- **Create:** `POST /v1/postcards/create`, HTTP Basic with the API key as username. Fields: `test` (boolean), `size` (`4x6` default, `6x9`, `6x11` on US; A6/A5 on UK), `front`, `back` (URL or file; JPG, PNG or PDF), recipient fields including ISO alpha-2 `country`. By default the front gets a white border unless `padding=0`.
- **Test:** `test=true` → "a sample PDF file will be produced but the item will never be dispatched and no charge will be taken".
- **Response:** `{ success, data: { pdf, id, created, format, cost, status } }` — **cost is returned**. Status: `GET /v1/postcards/get/{id}`. Cancel endpoint, webhook events, idempotency: **[CNV]**.
- **Artwork:** at least 3 mm bleed; Stannp adds a white overlay over the address clear zone by default. Pixel dimensions and the clear-zone rectangle are only in the downloadable design guide: **[CNV]**.
- **Privacy:** UK company; GDPR policy says no transfer outside the EEA without safeguards and retention as instructed by the controller. [GDPR policy PDF](https://www.stannp.com/assets/pdfs/trust/uk-policies/policies/P-26_Stannp_GDPR_and_Data_Protection_Policy_.pdf). DPA availability: **[CNV]**.

### 5.5 PostGrid

Sources: [P] official SDK [`postgrid-node` 0.6.1](https://github.com/postgrid/postgrid-node); [V] [pricing](https://www.postgrid.com/pricing-print-mail/), [postcard guide](https://guides.postgrid.com/print-and-mail/api/sending-postcards-using-the-api/).

- **Plans:** Starter free, up to 500 mailings/month. Live mode needs a payment method attached (403 `org_missing_payment_method_error` otherwise). No sales-approval step found. [V]
- **Price:** US 4x6 First-Class **$0.902** on the pricing page; other sources $0.862 [S]. "Local printing ... UK to UK or Europe to Europe" from $0.82; sending from the US abroad adds international postage. Country-level print locations and the Denmark price: **[CNV]**.
- **API** [P]: base `https://api.postgrid.com`, header `X-API-Key`.
  - `POST /print-mail/v1/postcards`. Artwork: `frontHTML` + `backHTML`, or `frontTemplate` + `backTemplate`, or `pdf` as a URL, or `pdf` as an uploaded file — a **2-page PDF, page 1 front, page 2 back "where the address will be stamped"**.
  - `size`: `6x4`, `9x6`, `11x6`. `to` inline contact: `firstName` or `companyName`, `addressLine1`, `city`, `provinceOrState`, `postalOrZip`, `countryCode`. `from` is optional for postcards. `mailingClass` defaults to `first_class`. `sendDate`, `metadata`, `mergeVariables`.
  - Response: `id` (`postcard_…`), `status` (`ready`, `printing`, `processed_for_delivery`, `completed`, `cancelled`), `sendDate`, `url` (signed PDF preview), `live`, `imbStatus` (US only), `trackingNumber`.
  - `GET /print-mail/v1/postcards/{id}`; `POST …/{id}/cancellation` (only while `ready`); `POST …/{id}/progressions` (**test mode only**, simulates status progression).
- **Keys:** `test_sk…` / `live_sk…`. `Idempotency-Key` header supported. Webhooks delivered as JWT, verifiable with HMAC SHA-256, 3 retries. [V]
- **Artwork specs:** guidelines "vary by size and country"; exact bleed and address zone: **[CNV]**.
- **Privacy:** **[CNV]**.

### 5.6 thanks.io

Sources: [P] official [n8n node](https://github.com/thanks-io/n8n-nodes-thanks-io); [V] [pricing](https://info.thanks.io/pricing), [API guide](https://thanks.io/postcard-api/direct-mail-api-guide).

- **Plans:** Pay As You Go $0/month. 4x6 **$1.13 domestic, $2.28 international** (another vendor page says $1.18). Webhooks only on the $49 Business plan. [V]
- **International:** supported for all mailer types, with an exclusion list (Australia, India and others named; Denmark not named in what I saw). [V] [Postage FAQ](https://help.thanks.io/faqs/postage-and-shipping/)
- **API** [P]: base `https://api.thanks.io/api/v2`, `Authorization: Bearer <token>`. `POST /send/postcard`. Fields include `size`, `front_image_url`, `message`, `handwriting_style_id`, `handwriting_color`, `handwriting_realism`, `custom_background_image`, `use_custom_background`, recipients (`name`, `address`, `city`, `province`, `postal_code`, `country`), return-address fields, `preview`.
- **Artwork** [P]: 4x6 front image and custom background **1875 × 1275 px**; 6x9 2738 × 1838 px. The back is designed around a handwriting-style message.
- **Test mode** [P]: a dashboard toggle ("API/Zapier Test Mode") — orders are accepted then automatically cancelled. With test mode off there is a **one-hour** manual cancel window.
- Idempotency key on send: **[CNV]**. Privacy: **[CNV]**.

### 5.7 ClickSend — ruled out

- "We're no longer offering Postcards to new customers." [V] [developers.clicksend.com](https://developers.clicksend.com/docs/post/postcards)
- For the record: `POST https://rest.clicksend.com/v3/post/postcards/send` with `file_urls[]` and `recipients[]`, HTTP Basic [P] [clicksend-php docs](https://raw.githubusercontent.com/ClickSend/clicksend-php/master/docs/Api/PostPostcardApi.md). A5 only, 2480 × 1748 px, 5 mm bleed. Print centres in Australia, USA, UK; Europe 11–16 business days. [V]

### 5.8 Pingen — ruled out

- The official SDK exposes Organisations, Letters, Batches, Events, Webhooks, Ebills & Emails. **No postcard resource.** [P] [`pingen2-sdk-js` 0.4.0](https://github.com/pingencom/pingen2-sdk-js)
- OAuth client credentials; a staging environment exists. [P] Letters from about USD 1.82. [V] [pingen.com/en/prices](https://www.pingen.com/en/prices/)

### 5.9 Other providers

- **Intelliprint (UK):** A6 and A5 postcards; A6 from £0.89 with UK 2nd Class postage; address panel applied at print time on the right-hand side, indicia pre-printed top-right. [V] [postcards](https://www.intelliprint.net/postcards), [design specs](https://www.intelliprint.net/design-specs). Base `https://api.intelliprint.net/v1`, `testmode: true`. [P] [SDK](https://www.npmjs.com/package/intelliprint). International rates **[CNV]**; UK-focused. A UK print also means a non-EU leg to Denmark.
- **Click2Mail (US):** 4.25 × 6 postcard "qualifies for non-US addresses"; from $1.07; an older page lists international picture postcards at $1.25, 7–30 days. [V] [click2mail.com](https://click2mail.com/postcard-4-25x6). API details not reviewed.
- **Postalytics:** US and Canada only. [V] [postalytics.com](https://www.postalytics.com/tools/direct-mail-api/). Ruled out for Denmark and Portugal.
- **Handwrytten:** official SDK and self-serve API keys [P]; robot-handwritten **cards in envelopes**, not postcards; international surcharge $0.10 per card plus postage. [V] [pricing](https://www.handwrytten.com/pricing/). Base price **[CNV]**.
- **Simply Noted:** online portal mails within the US; Canada/UK only as custom offline orders. [V] API pricing **[CNV]**.
- **MyPostcard:** an API exists but requires a B2B account and an access request; documentation is a download behind that request. [V] [print-api](https://www.mypostcard.com/en/print-api). Pricing and endpoints **[CNV]**.
- **POKAmax (DE):** partner API; a new key works in test mode only (orders cancelled immediately) and goes live "when both sides agree to the prices and conditions". [V] [API PDF](https://pokamax.com/docs/Reseller-Api-Documentation-V1-EN.pdf). Not self-serve.
- **Postando (DE):** mentions an API on its site; no public documentation found. **Popcarte, Fizzer (FR):** no developer API found. **[CNV]**
- **Swiss Post PostCard Creator API:** exists [V] [developer.post.ch](https://developer.post.ch/en/technical-specifications-of-postcard-api); eligibility and destinations outside Switzerland **[CNV]**.
- **Denmark-local letter services:** Postly.dk (89 DKK/letter, API for business customers) and sendbrevonline.dk (REST API). Letters only. [V]
- **Seen but not evaluated:** DocuPost, PostKnock, Sincerely (trysincerely.com), Merci Facteur, MySendingBox.

### 5.10 Print-on-demand networks — do they mail a stamped postcard?

| Network | Finding |
|---|---|
| **Prodigi** | **Yes, mails direct with no packaging** — "Classic postcard", printed and shipped within 24 h. But **you** must supply a back image that already contains the recipient address, your own stamp image and Prodigi's postage-paid mark, and it ships **from the UK only**. Fine-art postcards are for self-sending and come with or without envelopes. [V] [classic postcards](https://www.prodigi.com/products/cards-and-stationery/postcards/classic-postcards/), [product sheet](https://www.prodigi.com/download/product-range/Prodigi%20Classic%20postcards.pdf). Price **[CNV]**. |
| **Gelato** | **No.** Postcards are sold as packs — "every pack is printed and shipped automatically" — with tracked shipping. [V] [gelato.com postcards](https://www.gelato.com/print-on-demand/postcards) |
| **Cloudprinter** | Postcards exist as a print product; no evidence of single stamped mailing. **[CNV]**, assume parcel shipment. |
| **Peecho** | Postcards listed among products; delivery 2–10 days. Mailing mode **[CNV]**, assume parcel shipment. [V] [peecho.com](https://www.peecho.com/solutions/print-api) |

None of the POD networks is a better fit than a mail API for this use case.

---

## 6. Recommendation

### 6.1 First real postcard to Florida — Lob

Why Lob:

- **No fixed cost** and the lowest verified per-card price among providers with a published spec (~$0.91).
- **The best-documented integration.** The full OpenAPI spec is public, so an adapter can be written without an SDK.
- **A real sandbox.** Test keys return a rendered proof PDF and thumbnails without mailing or charging.
- **Idempotency built in** (`Idempotency-Key`), which matters for a weekly unattended job.
- **Exact artwork contract** — file size, DPI and the address zone rectangle are published.
- **US print, USPS First-Class** — no border, no customs question.

What to check on day one:

1. Whether sign-up accepts a Portugal-based individual and a non-US card. **[CNV]**
2. Choose `use_type: operational` (personal correspondence is not marketing) or set an account default.
3. The cancellation window is only 5 minutes — render and review in test mode, not in live.
4. Host the artwork at a clean URL ending in `.png`/`.jpg`/`.pdf` with no query string, or upload as multipart.

If Lob onboarding fails: **Stannp US** (Free plan, $1.00, `test=true`), then **thanks.io** ($1.13, handwriting-style back).

### 6.2 Denmark — Print.one, with EchtPost as the verified fallback

- **Print.one** is the best structural fit: printed in the EU, A6 with a fully custom front and back, test keys, an official client to copy call shapes from, EU-only processing and 90-day deletion.
- **Two facts must be confirmed at sign-up**, because I could not: the per-card price to Denmark, and that a private individual may hold an account.
- **Decision rule:** if Print.one's Denmark price is at or below about €3.80 incl. VAT and the account is allowed, use Print.one. Otherwise use **EchtPost** at €3.81 incl. VAT.
- EchtPost's limitation is design freedom: a motif image on the front, EchtPost-rendered text on the back.
- **Stopgap with zero extra integration:** Lob international 4x6. It needs a US return address — the Florida grandmother's address is the obvious candidate — and travels USPS → Denmark → dao.

### 6.3 Routing table

| Destination | Primary | Printed in | Fallback | Stopgap |
|---|---|---|---|---|
| **United States** | Lob, 4x6 First-Class | USA | Stannp US, thanks.io | — |
| **Denmark** | Print.one, A6 | Netherlands | EchtPost (Germany) | Lob international 4x6 |
| **Portugal** | Print.one, A6 | Netherlands | EchtPost (Germany) | Lob international 4x6 |
| **Any other EU country** | Print.one, A6 | Netherlands | EchtPost | Lob international 4x6 |
| **Rest of world** | Lob international 4x6 | USA | EchtPost | — |

Design consequence: the two primaries use **different canvases** — Lob 4x6 at 1875 × 1275 px (ratio 1.47) and Print.one A6 at 1819 × 1311 px (ratio 1.39) — and different address zones. The weekly design needs two renders, not one resized file.

### 6.4 Realistic monthly cost — 1 US + 1 Denmark card per week

52 weeks ÷ 12 = **4.33 cards per destination per month**. No recommended plan has a monthly fee.

| Leg | Provider | Per card | Per month |
|---|---|---|---|
| US | Lob Developer | $0.909 [V] | **$3.94** |
| Denmark, option A | EchtPost | €3.81 incl. VAT [V] | **€16.51** |
| Denmark, option B | Lob international, fee additive | $2.338 [V, stacking CNV] | $10.13 |
| Denmark, option B′ | Lob international, fee all-in | $1.429 [V, stacking CNV] | $6.19 |
| Denmark, option C | Print.one | **[CNV]** | **[CNV]** |
| Denmark, option D | thanks.io international | $2.28 [V] | $9.88 |

- **US + Denmark via EchtPost:** $3.94 + €16.51 per month.
- **Both via Lob:** $10.13 to $14.07 per month depending on how the international fee applies.
- A third weekly card (for example to Portugal) adds another €16.51 via EchtPost.
- Expect movement in January 2027: Deutsche Post's planned international postcard increase (€1.25 → €1.45 [S]) and the usual USPS adjustments.

---

## 7. Adapter notes for the two primaries

These are call shapes for planning, not code.

### Lob [P]

```
POST https://api.lob.com/v1/postcards
Authorization: Basic base64("<API_KEY>:")
Idempotency-Key: <uuid, stable per card>
Content-Type: application/json   (or multipart/form-data to upload files)

{
  "description": "afterglow 2026-W48 US",
  "to": { "name", "address_line1", "address_line2", "address_city",
          "address_state", "address_zip", "address_country": "US" },
  "from": { ... }            // optional for US; required and US-based for international
  "front": "https://…/front.png",   // 1875x1275 px, 300 DPI
  "back":  "https://…/back.png",    // 1875x1275 px, address zone left blank
  "size": "4x6",
  "mail_type": "usps_first_class",
  "use_type": "operational",
  "metadata": { "week": "2026-W48" }
}

→ 200 { "id": "psc_…", "url": "<proof PDF>", "thumbnails": [...],
        "expected_delivery_date": "YYYY-MM-DD", "send_date": "...",
        "status": "processed|rendered|failed", "carrier": "USPS", ... }

GET    /v1/postcards/{id}     status + tracking_events (live only)
DELETE /v1/postcards/{id}     cancel, within 5 minutes
```

### Print.one [P]

```
All requests: x-api-key: <TEST or LIVE key>     Base: https://api.print.one/v2

POST /templates
{ "name": "afterglow-a6", "format": "POSTCARD_A6", "labels": [],
  "pages": [ { "content": "<html front, 1819x1311 px incl. 35 px bleed>" },
             { "content": "<html back, right-hand part left empty>" } ] }

POST /orders
{ "templateId": "<id>",
  "recipient": { "name", "address", "addressLine2", "postalCode", "city", "country": "DK" },
  "sender":    { ... },                  // optional
  "finish": "GLOSSY" | "MATTE",
  "mergeVariables": { "image_url": "https://…" },
  "metadata": { "week": "2026-W48" } }

→ { "id", "status": "order_created", "friendlyStatus": "Processing",
    "isBillable", "sendDate", "definitiveCountryId", "deliverySpeed", ... }

GET  /orders/{id}                   poll, or webhook "order_status_update"
GET  /storage/order/preview/{id}    rendered PDF proof
POST /orders/{id}/cancel
```

### Differences the adapter interface has to absorb

| Concern | Lob | Print.one |
|---|---|---|
| Artwork input | Image/PDF URL, upload, or HTML | HTML template pages only |
| Canvas | 1875 × 1275 px | 1819 × 1311 px |
| Idempotency | Native header | None found — keep your own "already sent this week" record |
| Expected delivery date | Returned | Not returned |
| Price in response | No | No |
| Delivery tracking | USPS scans (US only; stops at border) | Status ends at "sent" |
| Test mode | Separate `test_` key | Separate TEST key |

---

## 8. Privacy summary (photos of a child, home addresses)

| Provider | Where processed | DPA | Artwork retention |
|---|---|---|---|
| Print.one | EU only [V] | Processing agreement accepted at sign-up [V] | Personal data deleted after 90 days by default [V] |
| EchtPost | EU/EEA only; Hetzner hosting [V] | AVV published [V] | Destroyed on termination or request; period [CNV] |
| Lob | US; may process outside customer's country [V] | DPA published [V] | Asset links expire in 30 days [P]; retention [CNV] |
| Stannp | UK/EEA with safeguards [V] | [CNV] | "As instructed by the controller" [V] |
| PostGrid, thanks.io | [CNV] | [CNV] | [CNV] |

- The Florida card necessarily involves US processing; the Danish and Portuguese cards need not.
- Whatever the provider, put no child's name or other identifying text in `description`/`metadata` fields — those are stored and shown in dashboards.
- If artwork is passed by URL, the URL must be publicly fetchable at least briefly. Use an unguessable path and remove the file after the provider has rendered the proof.

---

## 9. Open items to close before going live

1. **Lob:** does sign-up accept a Portugal-based individual and card? Is the $1.429 international fee additive? Confirm the ink-free zone against the 4x6 template PDF and a test proof.
2. **Print.one:** price per A6 card to Denmark and to Portugal; private-individual eligibility; exact address-zone rectangle from the A6 design guide; cancel window.
3. **EchtPost:** how a motif image is uploaded via v2; delivery estimate abroad; whether price changes in January 2027.
4. **Denmark:** send one test card early and time it. There is no other way to learn dao's current inbound performance.
5. **Network access:** allow the hosts listed in §0 if any [V] figure needs to be read directly.

---

## 10. Sources

**Vendor-primary, read directly**
- Lob OpenAPI spec v1.22.0 — https://raw.githubusercontent.com/lob/lob-openapi/main/dist/lob-api-bundled.yml
- PostGrid official SDK 0.6.1 — https://github.com/postgrid/postgrid-node (npm `postgrid-node`)
- Print.one official client 1.5.0 — https://github.com/Print-one/print-one-js (npm `@print-one/print-one-js`)
- ClickSend official PHP SDK docs — https://raw.githubusercontent.com/ClickSend/clicksend-php/master/docs/Api/PostPostcardApi.md
- Pingen official JS SDK 0.4.0 — https://github.com/pingencom/pingen2-sdk-js (npm `pingen2-sdk-js`)
- thanks.io official n8n node 0.3.0 — https://github.com/thanks-io/n8n-nodes-thanks-io
- Intelliprint official Node SDK 1.0.1 — npm `intelliprint`
- Handwrytten official SDK 1.9.1 — https://github.com/handwrytten/handwrytten-js-sdk

**Vendor pages, via search**
- Lob: https://help.lob.com/print-and-mail/ready-to-get-started/pricing-details · https://www.lob.com/pricing · https://help.lob.com/print-and-mail/designing-mail-creatives/mail-piece-design-specs/postcards · https://help.lob.com/print-and-mail/designing-mail-creatives/artboard-layout · https://help.lob.com/print-and-mail/building-a-mail-strategy/international-mail · https://help.lob.com/print-and-mail/building-a-mail-strategy/mailing-classes-and-postage · https://help.lob.com/print-and-mail/getting-data-and-results/tracking-your-mail · https://www.lob.com/terms
- Print.one: https://print.one/pricing/ · https://print.one/register/ · https://print.one/how-it-works/ · https://help.print.one/api/authentication-and-api-keys · https://help.print.one/designs/specifications · https://help.print.one/designs/design-guides · https://help.print.one/mailing/destinations · https://print.one/processing-agreement/ · https://print.one/terms-and-conditions/ · https://docs.print.one/v2
- EchtPost: https://api.echtpost.de/v2/docs · https://echtpost.de/postkarten-api · https://echtpost.de/zahlung-und-versand · https://echtpost.de/postkarten-mailing-preisrechner · https://hilfe.echtpost.de/article/453/postkartenversand-uber-api-programmierschnittstelle · https://echtpost.de/avv · https://echtpost.de/datenschutz
- Stannp: https://www.stannp.com/us/direct-mail-api/postcards · https://www.stannp.com/us/detailed-pricing · https://www.stannp.com/us · https://www.stannp.com/uk/direct-mail-postcards · https://www.stannp.com/uk/direct-mail-api/guide · https://knowledge.stannp.com/us/how-to-send-a-postcard-through-api · https://knowledge.stannp.com/us/what-are-clear-zones-bleed-margins-and-safe-zones
- PostGrid: https://www.postgrid.com/pricing-print-mail/ · https://guides.postgrid.com/print-and-mail/api/sending-postcards-using-the-api/ · https://postgrid.readme.io/docs/overview · https://www.postgrid.com/send-postcards-online/ · https://docs.postgrid.com/
- thanks.io: https://info.thanks.io/pricing · https://thanks.io/postcard-api · https://thanks.io/postcard-api/direct-mail-api-guide · https://help.thanks.io/faqs/postage-and-shipping/ · https://docs.thanks.io/updates
- ClickSend: https://developers.clicksend.com/docs/post/postcards · https://help.clicksend.com/en/articles/44239-postcard-format-and-template · https://help.clicksend.com/en/articles/42993-print-network-and-delivery-times
- Others: https://www.pingen.com/en/prices/ · https://www.intelliprint.net/postcards · https://www.intelliprint.net/design-specs · https://click2mail.com/postcard-4-25x6 · https://www.postalytics.com/tools/direct-mail-api/ · https://www.handwrytten.com/pricing/ · https://www.mypostcard.com/en/print-api · https://pokamax.com/docs/Reseller-Api-Documentation-V1-EN.pdf · https://www.postando.de/ · https://developer.post.ch/en/technical-specifications-of-postcard-api · https://postly.dk/priser · https://sendbrevonline.dk/da · https://www.prodigi.com/products/cards-and-stationery/postcards/classic-postcards/ · https://www.gelato.com/print-on-demand/postcards · https://www.peecho.com/solutions/print-api

**Denmark**
- https://www.upu.int/en/news/2026/august/denmarks-postal-reform-letters-legislation-and-lessons-learned
- https://www.dr.dk/nyheder/indland/postnord-omdeler-deres-sidste-brev-saadan-kan-du-fremover-sende-breve
- https://www.trafikstyrelsen.dk/post-og-koerekort/landsdaekkende-omdeling-af-breve/hvordan-sender-du-et-brev-fra-1-januar-2026
- https://group.postnord.com/news-media/2025/postnord-to-discontinue-handling-mail-in-denmark-in-2026--focusing-exclusively-on-parcels/
- https://cphpost.dk/2025-11-04/news/round-up/dao-takes-over-mail-delivery-from-postnord/
- https://cphpost.dk/2026-01-30/news/round-up/15000-contacted-dao-about-delayed-letters/
- https://www.thelocal.dk/20260203/danish-health-authority-says-patient-letters-delayed-after-switch-to-new-service
- https://cphpost.dk/2026-09-23/life-in-denmark/americans-voting-from-denmark-could-face-postal-problems-and-other-internationals-may-be-next/
- https://www.lovguiden.dk/det-offentlige/transportministeriet/2025-11-04-prisen-for-udlandsbreve-falder-til-46-kroner
- https://dao.as/privat-breve/
- https://about.usps.com/newsroom/service-alerts/international/

**United States customs**
- https://www.federalregister.gov/documents/2026/06/24/2026-12669/indefinite-suspension-of-the-de-minimis-exemption-for-mail-shipments-and-new-postal-informal-entry
- https://www.ctt.pt/particulares/enviar/regras-cuidados-envios/suspensao-envios-estados-unidos-da-america
- https://group.dhl.com/en/media-relations/press-releases/2025/new-us-customs-regulations-temporary-restrictions-on-postal-goods-shipping-to-the-us-for-private-and-business-customers.html
- https://group.postnord.com/news-media/2025/postnord-is-temporarily-pausing-certain-goods-to-the-united-states-and-puerto-rico/
- https://www.posti.fi/en/latest-news-at-posti/trump-administration-decision
- https://globaltradealert.org/reports/Global-Suspensions-Parcel-Shipments-US
- https://www.ship24.com/blog/which-postal-operators-now-ship-to-the-us-and-how
- https://parcelrush.com/pt/blog/expedicao-ecommerce-eua-ctt-bloqueio-solucoes

**Secondary pricing cross-checks**
- https://frontdeskreview.com/software/direct-mail-automation/lob/ · https://pricingsaas.com/companies/lob/diffs/2026W29 · https://trysincerely.com/guides/lob-pricing · https://frontdeskreview.com/software/direct-mail-automation/postgrid/ · https://shop.deutschepost.de/postkarte-international-1-25-euro
