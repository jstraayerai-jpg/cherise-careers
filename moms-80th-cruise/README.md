# Mom’s 80th — A Mediterranean Celebration

A research-driven website that helps the family choose a Mediterranean cruise for Mom’s 80th birthday (late May / early June 2027): six travellers, including Noah at 17–18 months, three cabins, a $40,000 ceiling excluding flights, the Amalfi Coast first and Croatia hoped for.

The research comes first: 20 cruise lines and 19 real 2027 sailings were checked (23 November 2026). The site shows every number with its status — **Confirmed** (cruise line’s own site), **Agency source**, **Estimate**, **Unknown** or **Needs quote** — and its source link. See **[RESEARCH.md](./RESEARCH.md)** for the written summary.

## Run it

```bash
cd moms-80th-cruise
npm install
npm run dev          # http://localhost:5173  (also on your home network)
```

Production build (static files, works from any folder or web host):

```bash
npm run build        # outputs dist/
npm run preview      # serves dist/ at http://localhost:4173
```

## What’s in the site

| Page | What it does |
|---|---|
| Home | The essentials, the short answer, the top three |
| Cruise Options | Shortlist cards (filters, sorting, awards), the set-aside archive, and lines that can’t take Noah |
| Cruise pages | Ship & experience, photo gallery, day-by-day route with map, Amalfi plan, dining, rooms for our party, Noah facts, inclusions, pros & cons, three-scenario budget, score breakdown, notes, sources |
| Map | Leaflet map of each route in order (schematic straight lines), our own travel legs, optional Amalfi stay, synced day timeline and port details |
| Compare | Up to three cruises side by side, with real differences highlighted |
| Budget | Every assumption adjustable (cap scope, cabin level, Mom’s room, cabins, hotel nights and quality, transport, excursions, celebration, spending, buffer); optimistic/expected/conservative; a chart of every option; “what an extra $5,000 buys”; enter a real quote to replace estimates |
| Amalfi Coast | Amalfi vs Positano vs Salerno vs Sorrento vs Naples explained, per-cruise extension advice, both “Amalfi first / cruise first” day plans with real dates, bases, hotels, transfer times, celebration day |
| Decide Together | Six guided questions that re-rank the cruises live, adjustable weights, favourites & notes, share link / file export |
| Our Recommendation | Best overall, best luxury and best value (or runner-up), computed from the data and the family’s priorities, with uncertainties and what to verify; plain-English answers to the family’s questions |
| Checklist, Printable Summary, Presentation Mode, Research & Sources | Booking steps, a print-ready one-pager (Print → Save as PDF), a one-cruise-at-a-time slideshow (arrow keys), and the full method, line policies, sources and photo credits |

Favourites, notes, answers, weights and budget settings are saved **in this browser only** (localStorage). “Copy share link” puts a snapshot of them in the URL — opening it loads that snapshot into another browser. There is no server, so changes are not synced live between people.

## Updating prices and sailings

All research lives in `src/data/` as JSON. The pages read only from these files.

| File | Contents |
|---|---|
| `sailings.json` | Each sailing: dates, ports (day by day), cabin choices and prices, Noah/solo/tax/gratuity assumptions, transfers, Amalfi plan, scores with reasons, pros/cons, sources. `tier` is `shortlist` or `archive` |
| `lines.json` | Cruise-line policies: minimum age, childcare programmes, babysitting, cribs, pools, solo pricing, inclusions, dress code |
| `ships.json` | Ship facts, highlights, dining, photo ids |
| `places.json` | Ports and towns with coordinates, port type (dock/tender), what to do, toddler and mobility notes |
| `assumptions.json` | Hotel rates, excursions, celebration, spending, exchange rates |
| `extension.json` | Amalfi Coast bases, hotels, transfers, restaurants, climate |
| `sources.json` | Every source with URL and date checked |
| `photos.json` | Photo files with author, licence and Commons page |

**To update a fare:** in `sailings.json`, find the sailing → `pricing.cabins[]` → `perPersonDouble.amount` (`low`, `expected`, `high`, USD per person, two sharing). Update `status` (`confirmed`, `secondary`, `estimated`, `unknown`, `quote-required`), `basis` and `pricing.priceCheckedOn`. Solo and third-guest prices go in `soloPrice` / `thirdGuest` when the line publishes them.

**Got a formal quote?** You don’t need to edit anything: on the Budget page, choose the cruise and type the quoted total into “Got a real quote?”. It replaces the fare and tax estimates everywhere.

**To add a sailing:** copy an existing entry in `sailings.json`, give it a new `id`, and make sure every `portId` exists in `places.json` and the `shipId`/`lineId` exist. Then run:

```bash
npm run validate-data   # checks references, dates, price ranges and that every budget reconciles
```

## Photos

All photos come from Wikimedia Commons under free licences (credited on every image and on the Research page). Ship photos are only used when Commons files them under that exact ship.

Wikimedia heavily rate-limits the shared cloud machine this site was built on, so some photos are still **linked directly from Wikimedia** rather than saved in `public/photos/`. They load normally in a regular browser; if one ever fails, the page shows a neutral placeholder instead of a broken image. To save the rest locally from a normal internet connection:

```bash
python3 scripts/fetch-photos.py   # slow and polite: one request at a time, backs off when asked
python3 scripts/sync-photos.py    # rebuilds src/data/photos.json and links photos to ships and places
```

To hide a photo you don’t like, add its id (e.g. `"ship-norwegian-sun-1"`) to `research/raw/photo-rejects.json` and re-run `sync-photos.py`.

## Testing

```bash
npm run build
npm run test:e2e        # Playwright: desktop, iPad and iPhone layouts, filters, compare, budget maths, favourites, share link, map, presentation mode, print
```

Screenshots are written to `tests/screenshots/`.

## Sharing with the family

`dist/` is a fully static site (relative paths, hash-based URLs), so it can be hosted anywhere:

- **Netlify Drop:** drag the `dist` folder onto https://app.netlify.com/drop for an instant private URL.
- **GitHub Pages / Vercel / any static host:** publish the `dist` folder.
- **Locally:** `npm run preview -- --host` and open the shown network address on an iPad on the same Wi-Fi.

## Tech

React 19, TypeScript, Vite, Tailwind CSS 4, Leaflet (OpenStreetMap tiles over a bundled Natural Earth coastline, so the map still works if tiles fail), Recharts, Playwright. No paid APIs or keys.

## Credits

Photos: Wikimedia Commons contributors under the licences listed on the Research page. Map data © OpenStreetMap contributors. Coastline: Natural Earth (public domain). Fonts: Fraunces and Source Sans 3 (SIL Open Font License).
