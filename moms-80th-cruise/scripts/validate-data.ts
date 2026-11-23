/* Data integrity + budget reconciliation checks. Run: npm run validate-data */
import { assumptions, lineById, lines, photoById, placeById, sailings, shipById, ships, sourceById } from '../src/data'
import { DEFAULT_SETTINGS, SCENARIOS, computeBudget, type BudgetSettings } from '../src/lib/budget'
import { DEFAULT_WEIGHTS, scoreSailing } from '../src/lib/scoring'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

const errors: string[] = []
const warns: string[] = []
const STATUSES = new Set(['confirmed', 'secondary', 'estimated', 'unknown', 'quote-required'])
const err = (m: string) => errors.push(m)
const warn = (m: string) => warns.push(m)
const pub = join(process.cwd(), 'public')

for (const p of Object.values(photoById)) {
  const rel = p.file.replace(/^\//, '')
  if (!p.file.startsWith('http') && !existsSync(join(pub, rel))) err(`photo ${p.id}: file missing ${rel}`)
  if (!p.author || !p.license || !p.sourceUrl) err(`photo ${p.id}: missing credit/licence/source`)
}
for (const sh of ships) {
  if (!lineById[sh.lineId]) err(`ship ${sh.id}: unknown line ${sh.lineId}`)
  for (const ph of [...sh.photos, ...(sh.suitePhotos ?? [])]) if (!photoById[ph]) err(`ship ${sh.id}: unknown photo ${ph}`)
  if (!sh.photos.length) warn(`ship ${sh.id}: no photos`)
}
for (const l of lines) {
  for (const f of ['minimumAge', 'childcareSummary', 'babysitting', 'infantFare', 'cribs', 'pools', 'solo', 'gratuities', 'diningTogether'] as const) {
    if (!STATUSES.has(l[f].status)) err(`line ${l.id}.${f}: bad status ${l[f].status}`)
  }
}
const ids = new Set<string>()
for (const s of sailings) {
  if (ids.has(s.id)) err(`duplicate sailing id ${s.id}`)
  ids.add(s.id)
  if (!lineById[s.lineId]) err(`${s.id}: unknown line`)
  if (!shipById[s.shipId]) err(`${s.id}: unknown ship`)
  if (!placeById[s.embarkPortId]) err(`${s.id}: unknown embark port ${s.embarkPortId}`)
  if (!placeById[s.disembarkPortId]) err(`${s.id}: unknown disembark port ${s.disembarkPortId}`)
  if (!placeById[s.amalfi.suggestedBase]) err(`${s.id}: unknown Amalfi base ${s.amalfi.suggestedBase}`)
  const nights = Math.round((Date.parse(s.returnDate) - Date.parse(s.departDate)) / 864e5)
  if (nights !== s.nights) err(`${s.id}: nights ${s.nights} but dates give ${nights}`)
  if (s.itinerary.length !== s.nights + 1) warn(`${s.id}: itinerary has ${s.itinerary.length} days for ${s.nights} nights`)
  s.itinerary.forEach((d, i) => {
    if (d.portId && !placeById[d.portId]) err(`${s.id} day ${d.day}: unknown port ${d.portId}`)
    if (d.day !== i + 1) err(`${s.id}: day numbering off at index ${i}`)
    const expectDate = new Date(Date.parse(s.departDate) + i * 864e5).toISOString().slice(0, 10)
    if (d.date !== expectDate) err(`${s.id} day ${d.day}: date ${d.date} expected ${expectDate}`)
  })
  for (const src of s.sources) if (!sourceById[src]) err(`${s.id}: unknown source ${src}`)
  const p = s.pricing
  for (const g of ['family', 'mom', 'couple'] as const) if (!p.cabins.find((c) => c.id === p.defaults[g])) err(`${s.id}: default ${g} cabin missing`)
  const fam = p.cabins.find((c) => c.id === p.defaults.family)
  if (fam && fam.maxGuests !== null && fam.maxGuests < 3) err(`${s.id}: family cabin ${fam.id} sleeps only ${fam.maxGuests}`)
  for (const c of p.cabins) {
    const a = c.perPersonDouble.amount
    if (!(a.low <= a.expected && a.expected <= a.high)) err(`${s.id}/${c.id}: price range not ordered`)
    if (!STATUSES.has(c.perPersonDouble.status)) err(`${s.id}/${c.id}: bad status`)
  }
  for (const r of [p.soloMultiplier, p.infantFare, p.taxesPerGuest, p.gratuityPerGuestNight, p.onboardExtrasPerAdultNight]) {
    if (!(r.low <= r.expected && r.expected <= r.high)) err(`${s.id}: a pricing range is not ordered (${JSON.stringify(r)})`)
  }
  if (s.tier === 'archive' && !s.archiveReason) err(`${s.id}: archived without a reason`)
  if (!s.officialUrl.startsWith('http')) err(`${s.id}: missing official URL`)

  // Budget reconciliation: line items must add up to totals in every scenario, and a quote must replace — not add to — fares.
  const settingsList: BudgetSettings[] = [
    DEFAULT_SETTINGS,
    { ...DEFAULT_SETTINGS, capMode: 'cruise-only', familyLayout: 'two-cabins', cabinTier: 'upgrade', momTier: 'entry', hotelTier: 'luxury', nightsBefore: 3, nightsAfter: 0, transportStyle: 'mixed' },
    { ...DEFAULT_SETTINGS, quotes: { [s.id]: 20000 } },
  ]
  for (const st of settingsList) {
    for (const sc of SCENARIOS) {
      const b = computeBudget(s, assumptions, st, sc)
      const cruise = b.items.filter((i) => i.group === 'cruise').reduce((x, i) => x + i.amount, 0)
      const trip = b.items.filter((i) => i.group === 'trip').reduce((x, i) => x + i.amount, 0)
      if (Math.abs(Math.round(cruise) - b.cruiseTotal) > 1) err(`${s.id} ${sc}: cruise items ${cruise} ≠ cruiseTotal ${b.cruiseTotal}`)
      if (Math.abs(Math.round(trip) - b.tripExtras) > 1) err(`${s.id} ${sc}: trip items ${trip} ≠ tripExtras ${b.tripExtras}`)
      if (Math.abs(b.cruiseTotal + b.tripExtras + b.contingency - b.total) > 2) err(`${s.id} ${sc}: total does not reconcile`)
      if (b.items.some((i) => !Number.isFinite(i.amount) || i.amount < 0)) err(`${s.id} ${sc}: negative or NaN item`)
      if (st.quotes[s.id] && b.items.some((i) => ['cabin-family', 'cabin-mom', 'cabin-couple', 'taxes', 'infant'].includes(i.key))) err(`${s.id}: quote did not replace fare items`)
      const keys = b.items.map((i) => i.key)
      if (new Set(keys).size !== keys.length) err(`${s.id} ${sc}: duplicate line items (double counting)`)
      if (p.taxesPerGuest.includedInFare && (b.items.find((i) => i.key === 'taxes')?.amount ?? 0) !== 0) err(`${s.id}: taxes included in fare but also charged`)
    }
    const lo = computeBudget(s, assumptions, st, 'low').total
    const ex = computeBudget(s, assumptions, st, 'expected').total
    const hi = computeBudget(s, assumptions, st, 'high').total
    if (!(lo <= ex && ex <= hi)) err(`${s.id}: scenarios not ordered ${lo} / ${ex} / ${hi}`)
  }
  const sc = scoreSailing(s, lineById[s.lineId], computeBudget(s, assumptions, DEFAULT_SETTINGS, 'expected'), DEFAULT_WEIGHTS, 40000)
  if (!(sc.total >= 0 && sc.total <= 100)) err(`${s.id}: score out of range ${sc.total}`)
}

const rows = sailings.map((s) => {
  const e = computeBudget(s, assumptions, DEFAULT_SETTINGS, 'expected')
  const sc = scoreSailing(s, lineById[s.lineId], e, DEFAULT_WEIGHTS, 40000)
  return { id: s.id, tier: s.tier, cruise: e.cruiseTotal, trip: e.total, score: Math.round(sc.totalExact * 10) / 10 }
})
console.table(rows.sort((a, b) => b.score - a.score))
warns.forEach((w) => console.warn('WARN', w))
if (errors.length) {
  errors.forEach((e) => console.error('ERROR', e))
  console.error(`\n${errors.length} error(s)`)
  process.exit(1)
}
console.log(`\nData OK — ${sailings.length} sailings, ${ships.length} ships, ${lines.length} lines, ${Object.keys(placeById).length} places, ${Object.keys(photoById).length} photos, ${Object.keys(sourceById).length} sources.`)
