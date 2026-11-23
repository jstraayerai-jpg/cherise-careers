# Verification brief (shared by verification agents) — today is 2026-11-23

## Family
6 travellers: Mom (turns 80, own cabin, SOLO pricing), user + partner + Noah (born 2025-12-06 → 17–18 months in late May/June 2027; needs crib) in one cabin, sister + partner in a third cabin. Budget ceiling $40,000 USD excluding flights (ideal $25–35k). Depart after 2027-05-15; ideal departures 2027-05-18 … 2027-06-14; cruise ≤ 7 nights. Priorities: Amalfi Coast (#1 — Amalfi town / Positano calls are best; Salerno/Sorrento are nearby ports; Naples is NOT the Amalfi Coast), Croatia (Dubrovnik/Split), Montenegro, Sicily. They value food, rooms, lounges, service, calm; not shows/slides.

## Network access in this container (curl works for these; others are blocked)
Works (HTTP 200): www.crystalcruises.com, www.royalcaribbean.com, www.ncl.com, www.celebritycruises.com, www.letstalkmsc.com, www.ritzcarltonyachtcollection.com, www.cruisemapper.com, www.cruiseline.co.uk.
Blocked by the site's bot protection (403/401 — DO NOT try to bypass, no fake browser headers): www.cunard.com, www.oceaniacruises.com, www.rssc.com, www.msccruisesusa.com, www.cruisecritic.com, cruisesheet.com (403), gangwaze.com (429).
Possibly allowed but untested: www.silversea.com, www.seabourn.com, www.azamara.com, www.explorajourneys.com (proxy refused earlier; retry once).
Use: curl -sS -L -m 40 -A "Mozilla/5.0 (compatible; FamilyCruisePlanner/1.0)" "<url>" -o <file>  — save pages under /tmp/claude-0/-home-user-cherise-careers/e0f02dca-5eb6-5137-aa0b-0d5fe99b6a8d/scratchpad/pages/ and parse with python3 (many pages embed JSON: look for <script id="__NEXT_DATA__">, "window.__INITIAL_STATE__", application/ld+json, or large inline JSON). Print only the extracted fields you need — never dump whole pages into your context.
WebSearch is rate-limited (a shared quota across agents) — use it sparingly (≤ 12 searches), only to discover URLs you then fetch.

## Example of what good official data looks like (Crystal, already extracted)
crystalcruises.com/cruises/none-csy-007-270520 → __NEXT_DATA__.props.pageProps.result has `suites[]` (per currency: category, maxCapacity, priceDouble, priceDoubleEBB10 (current promo), priceSingle, priceChild, portCharge, availability) and `itineraries[]` (day, itineraryDate, arrivalTime, departTime, dockAnchor = Dock/Anchor, dressCode).

## Integrity
Never invent. Status per field: "confirmed" (read on the official page/terms yourself), "secondary" (agency page you read), "estimated", "unknown", "quote-required". Record source URL for each important claim; accessed 2026-11-23. Lead-in fares ≠ family quotes. Note promotions + their end dates. Note availability only if the page shows it (and say what the field means if unclear).

## Output format — write valid JSON to research/verified/<your-file>.json
{
 "lines":[{"lineId":"crystal","minimumAge":{"text":"","status":"","sources":[]},"childPrograms":[{"name":"","ages":"","dropOff":true,"cost":"","hours":"","availability":"","status":"","sources":[]}],"babysitting":{"text":"","status":"","sources":[]},"infantFare":{"text":"","status":"","sources":[]},"cribs":{"text":"","status":"","sources":[]},"pools":{"text":"","status":"","sources":[]},"solo":{"text":"","status":"","sources":[]},"included":[],"extra":[],"gratuities":{"text":"","status":"","sources":[]},"dressCode":"","diningTogether":{"text":"","status":"","sources":[]},"notes":""}],
 "sailings":[{"id":"crystal-symphony-2027-05-20","lineId":"","ship":"","voyageCode":"","title":"","departDate":"","returnDate":"","nights":0,"embark":"","disembark":"",
   "itinerary":[{"day":1,"date":"","port":"","country":"","arrive":"","depart":"","access":"dock|tender|sea|unknown","status":"","note":""}],
   "cabins":[{"name":"","maxGuests":0,"sizeSqFt":"","perPersonDoubleUSD":0,"promoPerPersonDoubleUSD":null,"promoName":"","promoEnds":"","soloUSD":null,"childOrThirdGuestUSD":null,"availabilityNote":"","status":"","source":""}],
   "portChargesPerGuestUSD":{"amount":null,"status":"","note":""},
   "gratuitiesPerGuestNightUSD":{"amount":null,"status":"","note":""},
   "includedHighlights":[],
   "officialUrl":"","otherUrls":[],"verdict":"strong|possible|weak|ineligible","verdictReason":"","notes":""}],
 "rejected":[{"what":"","reason":"","source":""}],
 "blockers":[],
 "sources":[{"url":"","title":"","accessed":"2026-11-23","kind":"official|agency|review|guide"}]
}
Validate: node -e "JSON.parse(require('fs').readFileSync(process.argv[1]))" <file>
Then reply with ≤ 300 words: what you verified, what changed vs earlier unverified notes, key prices, blockers.
