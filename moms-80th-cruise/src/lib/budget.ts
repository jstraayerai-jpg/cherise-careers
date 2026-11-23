import type { BudgetAssumptions, CabinChoice, Range, Sailing } from '../types'

export type Scenario = 'low' | 'expected' | 'high'
export const SCENARIOS: Scenario[] = ['low', 'expected', 'high']
export const SCENARIO_LABEL: Record<Scenario, string> = {
  low: 'Optimistic',
  expected: 'Expected',
  high: 'Conservative',
}

export const PARTY = { adults: 5, toddlers: 1, travellers: 6 } as const

export interface BudgetSettings {
  cap: number
  capMode: 'whole-trip' | 'cruise-only'
  familyLayout: 'one-cabin' | 'two-cabins' // 3 or 4 cabins in total
  cabinTier: 'default' | 'entry' | 'upgrade' // applied to the family and couple cabins
  momTier: 'default' | 'entry' | 'upgrade'
  /** null = use each sailing's recommended plan */
  nightsBefore: number | null
  nightsAfter: number | null
  hotelTier: string
  transportStyle: 'private' | 'mixed'
  excursionPerAdultPortDay: number | null // null = assumption default
  includeBoatDay: boolean
  celebrationDinner: number | null
  miscPerPersonDay: number | null
  contingencyPct: number
  /** formal quotes the family has received: sailing id → USD for all fares + taxes for six */
  quotes: Record<string, number>
}

export const DEFAULT_SETTINGS: BudgetSettings = {
  cap: 40000,
  capMode: 'whole-trip',
  familyLayout: 'one-cabin',
  cabinTier: 'default',
  momTier: 'default',
  nightsBefore: null,
  nightsAfter: null,
  hotelTier: 'boutique',
  transportStyle: 'private',
  excursionPerAdultPortDay: null,
  includeBoatDay: true,
  celebrationDinner: null,
  miscPerPersonDay: null,
  contingencyPct: 5,
  quotes: {},
}

export interface LineItem {
  key: string
  label: string
  group: 'cruise' | 'trip'
  amount: number
  detail: string
  status: 'confirmed' | 'secondary' | 'estimated' | 'unknown' | 'quote-required'
}

export interface BudgetResult {
  scenario: Scenario
  items: LineItem[]
  cruiseTotal: number
  tripExtras: number
  contingency: number
  total: number
  cappedAmount: number // the amount the cap is compared against
  remaining: number
  perPerson: number
  nightsBefore: number
  nightsAfter: number
  cabins: { family: CabinChoice; mom: CabinChoice; couple: CabinChoice }
}

const pick = (r: Range, s: Scenario) => r[s]

/** Default hotel nights for a sailing: a two-night Amalfi stay before or after, plus a safety night before if the stay is after. */
export function recommendedNights(sailing: Sailing): { before: number; after: number } {
  const a = sailing.amalfi
  if (a.defaultNights) return a.defaultNights
  const wantsExtension = a.extensionAdvice === 'recommended' || a.extensionAdvice === 'essential'
  if (!wantsExtension) return { before: 1, after: 0 }
  if (a.extensionTiming === 'before') return { before: 2, after: 0 }
  if (a.extensionTiming === 'after') return { before: 1, after: 2 }
  return { before: 2, after: 0 }
}

/** Resolve the cabin used for a group given a tier preference. */
export function resolveCabin(
  sailing: Sailing,
  group: 'family' | 'mom' | 'couple',
  tier: BudgetSettings['cabinTier'],
): CabinChoice {
  const cabins = sailing.pricing.cabins
  const byId = (id: string) => cabins.find((c) => c.id === id)
  const def = byId(sailing.pricing.defaults[group]) ?? cabins[0]
  if (tier === 'default') return def
  // Only consider cabins that can actually hold the group.
  const eligible = cabins.filter((c) => (group === 'family' ? (c.maxGuests ?? 0) >= 3 || c.maxGuests === null : true))
  const sorted = [...eligible].sort((a, b) => a.perPersonDouble.amount.expected - b.perPersonDouble.amount.expected)
  const idx = sorted.findIndex((c) => c.id === def.id)
  if (tier === 'entry') return sorted[0] ?? def
  if (tier === 'upgrade') return sorted[Math.min(sorted.length - 1, idx + 1)] ?? def
  return def
}

export function portDays(sailing: Sailing): number {
  return sailing.itinerary.filter((d) => d.portId && d.access !== 'embark' && d.access !== 'disembark').length
}

export function computeBudget(
  sailing: Sailing,
  assumptions: BudgetAssumptions,
  settings: BudgetSettings,
  scenario: Scenario,
): BudgetResult {
  const p = sailing.pricing
  const n = sailing.nights
  const familyCabin = resolveCabin(sailing, 'family', settings.cabinTier)
  const coupleCabin = resolveCabin(sailing, 'couple', settings.cabinTier)
  const momCabin = resolveCabin(sailing, 'mom', settings.momTier)
  const items: LineItem[] = []

  const fareFamily = pick(familyCabin.perPersonDouble.amount, scenario)
  const fareCouple = pick(coupleCabin.perPersonDouble.amount, scenario)
  const fareMom = pick(momCabin.perPersonDouble.amount, scenario)
  const soloMult = pick(p.soloMultiplier, scenario)
  const infant = familyCabin.thirdGuest ? pick(familyCabin.thirdGuest.amount, scenario) : pick(p.infantFare, scenario)

  // Cabin 1 — family
  if (settings.familyLayout === 'one-cabin') {
    items.push({
      key: 'cabin-family',
      label: `Family cabin — ${familyCabin.short}`,
      group: 'cruise',
      amount: fareFamily * 2,
      detail: `2 adults × $${fmt(fareFamily)} per person (double occupancy)`,
      status: familyCabin.perPersonDouble.status,
    })
  } else {
    // Two connecting cabins: one adult + Noah in one, one adult in the other.
    // Most lines charge a single-occupancy fare for each cabin holding one adult.
    items.push({
      key: 'cabin-family',
      label: `Family — two connecting ${familyCabin.short} cabins`,
      group: 'cruise',
      amount: fareFamily * soloMult * 2,
      detail: `2 cabins × $${fmt(fareFamily)} × ${soloMult.toFixed(2)} single-occupancy factor (estimate — connecting cabins need a quote)`,
      status: 'estimated',
    })
  }
  items.push({
    key: 'infant',
    label: 'Noah’s fare (17–18 months)',
    group: 'cruise',
    amount: infant,
    detail: familyCabin.thirdGuest ? `${familyCabin.thirdGuest.basis} — ${p.infantFare.note}` : p.infantFare.note,
    status: familyCabin.thirdGuest ? familyCabin.thirdGuest.status : p.infantFare.status,
  })
  if (momCabin.soloPrice) {
    items.push({
      key: 'cabin-mom',
      label: `Mom’s cabin (solo) — ${momCabin.short}`,
      group: 'cruise',
      amount: pick(momCabin.soloPrice.amount, scenario),
      detail: `Published single-occupancy price for the whole cabin — ${momCabin.soloPrice.basis}`,
      status: momCabin.soloPrice.status,
    })
  } else {
    items.push({
      key: 'cabin-mom',
      label: `Mom’s cabin (solo) — ${momCabin.short}`,
      group: 'cruise',
      amount: fareMom * soloMult,
      detail: `$${fmt(fareMom)} per-person fare × ${soloMult.toFixed(2)} solo factor — ${p.soloMultiplier.note}`,
      status: p.soloMultiplier.status === 'confirmed' ? momCabin.perPersonDouble.status : p.soloMultiplier.status,
    })
  }
  items.push({
    key: 'cabin-couple',
    label: `Sister & Curtis — ${coupleCabin.short}`,
    group: 'cruise',
    amount: fareCouple * 2,
    detail: `2 adults × $${fmt(fareCouple)} per person`,
    status: coupleCabin.perPersonDouble.status,
  })

  const taxedGuests = PARTY.adults + (p.taxesPerGuest.appliesToInfant ? PARTY.toddlers : 0)
  const taxes = p.taxesPerGuest.includedInFare ? 0 : pick(p.taxesPerGuest, scenario) * taxedGuests
  items.push({
    key: 'taxes',
    label: 'Taxes & port fees',
    group: 'cruise',
    amount: taxes,
    detail: p.taxesPerGuest.includedInFare
      ? 'Included in the fare'
      : `${taxedGuests} guests × $${fmt(pick(p.taxesPerGuest, scenario))} — ${p.taxesPerGuest.note}`,
    status: p.taxesPerGuest.status,
  })

  const gratGuests = PARTY.adults + (p.gratuityPerGuestNight.appliesToInfant ? PARTY.toddlers : 0)
  const grat = pick(p.gratuityPerGuestNight, scenario) * n * gratGuests
  items.push({
    key: 'gratuities',
    label: 'Gratuities / service charges',
    group: 'cruise',
    amount: grat,
    detail:
      grat === 0
        ? 'Included in the fare'
        : `${gratGuests} guests × ${n} nights × $${fmt(pick(p.gratuityPerGuestNight, scenario))} — ${p.gratuityPerGuestNight.note}`,
    status: p.gratuityPerGuestNight.status,
  })

  const extras = pick(p.onboardExtrasPerAdultNight, scenario) * n * PARTY.adults
  items.push({
    key: 'onboard',
    label: 'Onboard extras not included (drinks, Wi-Fi, specialty dining)',
    group: 'cruise',
    amount: extras,
    detail: `${PARTY.adults} adults × ${n} nights × $${fmt(pick(p.onboardExtrasPerAdultNight, scenario))} — ${p.onboardExtrasPerAdultNight.note}`,
    status: 'estimated',
  })

  // A formal quote replaces our fare + tax estimates for this sailing.
  const quote = settings.quotes?.[sailing.id]
  if (quote && quote > 0) {
    const replaced = new Set(['cabin-family', 'infant', 'cabin-mom', 'cabin-couple', 'taxes'])
    for (let i = items.length - 1; i >= 0; i--) if (replaced.has(items[i].key)) items.splice(i, 1)
    items.unshift({
      key: 'quote',
      label: 'Formal quote — all three cabins, fares, Noah and taxes',
      group: 'cruise',
      amount: quote,
      detail: 'Entered by the family from a written quote; replaces our fare and tax estimates.',
      status: 'confirmed',
    })
  }

  const cruiseTotal = sum(items.map((i) => i.amount))

  // ---- Land portion ----
  const rec = recommendedNights(sailing)
  const nightsBefore = settings.nightsBefore ?? rec.before
  const nightsAfter = settings.nightsAfter ?? rec.after
  const hotelNights = nightsBefore + nightsAfter
  const tier = assumptions.hotelTiers.find((t) => t.id === settings.hotelTier) ?? assumptions.hotelTiers[0]
  const portTier = assumptions.hotelTiers.find((t) => t.id === 'comfortable') ?? tier
  const rooms = assumptions.roomsNeeded
  // Up to two nights are the Amalfi Coast stay (chosen hotel tier); other nights are a simple hotel near the port or airport.
  const wantsCoast = sailing.amalfi.extensionAdvice !== 'not-needed'
  const sideNights = sailing.amalfi.extensionTiming === 'after' ? nightsAfter : nightsBefore
  const coastNights = wantsCoast && sideNights >= 2 ? 2 : 0
  const portNights = hotelNights - coastNights
  const coastHotel = pick(tier.perRoomNightUSD, scenario) * rooms * coastNights
  const portRate = Math.min(pick(portTier.perRoomNightUSD, scenario), pick(tier.perRoomNightUSD, scenario))
  const portHotel = portRate * rooms * portNights
  items.push({
    key: 'hotels',
    label: `Amalfi Coast hotel — ${coastNights} nights, ${rooms} rooms (${tier.label})`,
    group: 'trip',
    amount: coastHotel,
    detail: `${rooms} rooms × ${coastNights} nights × $${fmt(pick(tier.perRoomNightUSD, scenario))} — ${tier.note}`,
    status: tier.status,
  })
  items.push({
    key: 'hotels-port',
    label: `Hotel near the port or airport — ${portNights} night${portNights === 1 ? '' : 's'}`,
    group: 'trip',
    amount: portHotel,
    detail: `${rooms} rooms × ${portNights} nights × $${fmt(portRate)} — arrival or departure night, so a delayed flight can’t make us miss the ship`,
    status: 'estimated',
  })
  const hotel = coastHotel + portHotel

  const styleFactor = settings.transportStyle === 'private' ? 1 : 0.6
  const transfers =
    (pick(sailing.transfers.toShip.costGroupUSD, scenario) + pick(sailing.transfers.fromShip.costGroupUSD, scenario)) * styleFactor
  items.push({
    key: 'transfers',
    label: settings.transportStyle === 'private' ? 'Ground transfers (private van for six)' : 'Ground transfers (mix of trains, ferries & taxis)',
    group: 'trip',
    amount: transfers,
    detail: `${sailing.transfers.toShip.from} → ${sailing.transfers.toShip.to}; ${sailing.transfers.fromShip.from} → ${sailing.transfers.fromShip.to}`,
    status: 'estimated',
  })

  const pd = portDays(sailing)
  const excPer = settings.excursionPerAdultPortDay ?? pick(assumptions.excursionPerAdultPortDayUSD, scenario)
  const excursions = excPer * pd * PARTY.adults
  items.push({
    key: 'excursions',
    label: `Shore excursions — ${pd} port days`,
    group: 'trip',
    amount: excursions,
    detail: `${PARTY.adults} adults × ${pd} days × $${fmt(excPer)} (Noah free) — ${assumptions.excursionPerAdultPortDayUSD.note}`,
    status: 'estimated',
  })

  const dinner = settings.celebrationDinner ?? pick(assumptions.celebrationDinnerUSD, scenario)
  const boat = settings.includeBoatDay ? pick(assumptions.boatDayUSD, scenario) : 0
  items.push({
    key: 'celebration',
    label: settings.includeBoatDay ? 'Birthday celebration — dinner + private boat day' : 'Birthday celebration dinner',
    group: 'trip',
    amount: dinner + boat,
    detail: `${settings.includeBoatDay ? `Boat day $${fmt(boat)} + ` : ''}dinner $${fmt(dinner)} — ${assumptions.celebrationDinnerUSD.note}`,
    status: 'estimated',
  })

  // Meals and spending on land days only (hotel nights + the travel day); cruise days are covered by the fare and onboard extras.
  const landDays = hotelNights + 1
  const miscPer = settings.miscPerPersonDay ?? pick(assumptions.miscPerPersonDayUSD, scenario)
  const misc = miscPer * PARTY.adults * landDays
  items.push({
    key: 'misc',
    label: `Meals & spending on land — ${landDays} days`,
    group: 'trip',
    amount: misc,
    detail: `${PARTY.adults} adults × ${landDays} land days × $${fmt(miscPer)} — ${assumptions.miscPerPersonDayUSD.note}`,
    status: 'estimated',
  })

  const tripExtras = hotel + transfers + excursions + dinner + boat + misc
  const subtotal = cruiseTotal + tripExtras
  const contingency = Math.round((subtotal * settings.contingencyPct) / 100)
  const total = subtotal + contingency
  const cappedAmount = settings.capMode === 'cruise-only' ? cruiseTotal : total

  return {
    scenario,
    items,
    cruiseTotal: Math.round(cruiseTotal),
    tripExtras: Math.round(tripExtras),
    contingency,
    total: Math.round(total),
    cappedAmount: Math.round(cappedAmount),
    remaining: Math.round(settings.cap - cappedAmount),
    perPerson: Math.round(total / PARTY.adults),
    nightsBefore,
    nightsAfter,
    cabins: { family: familyCabin, mom: momCabin, couple: coupleCabin },
  }
}

export function computeAllScenarios(sailing: Sailing, a: BudgetAssumptions, s: BudgetSettings) {
  return {
    low: computeBudget(sailing, a, s, 'low'),
    expected: computeBudget(sailing, a, s, 'expected'),
    high: computeBudget(sailing, a, s, 'high'),
  }
}

export type BudgetStatus = 'within' | 'stretch' | 'over'
export function budgetStatus(amount: number, cap: number): BudgetStatus {
  if (amount <= cap) return 'within'
  if (amount <= cap * 1.08) return 'stretch'
  return 'over'
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
export function fmt(n: number) {
  return Math.round(n).toLocaleString('en-US')
}
export function usd(n: number) {
  return `$${fmt(n)}`
}
export function usdK(n: number) {
  if (Math.abs(n) >= 1000) return `$${(n / 1000).toFixed(n >= 100000 ? 0 : 1).replace(/\.0$/, '')}k`
  return usd(n)
}
