/* ------------------------------------------------------------------
   Data model. All research lives in src/data/*.json and is typed here.
   Every important claim carries a Status + source ids so the UI can
   show what is confirmed, estimated, unknown, or needs a quote.
   ------------------------------------------------------------------ */

export type Status = 'confirmed' | 'secondary' | 'estimated' | 'unknown' | 'quote-required'

export interface Source {
  id: string
  title: string
  url: string
  publisher?: string
  accessed: string // ISO date
  kind?: 'official' | 'agency' | 'review' | 'guide' | 'other'
}

export interface Fact {
  text: string
  status: Status
  sources?: string[] // Source ids
}

export interface Photo {
  id: string
  file: string // path under /photos (public)
  alt: string
  caption?: string
  author: string
  license: string
  licenseUrl?: string
  sourceUrl: string // Commons file page
  subject: 'ship' | 'suite' | 'dining' | 'place' | 'public-space'
  /** true only when the photo verifiably shows this exact ship */
  exactShip?: boolean
}

export interface ChildProgram {
  name: string
  ages: string
  dropOff: boolean | null
  cost: string
  hours: string
  availability: string
  status: Status
  sources?: string[]
}

export type NoahVerdict = 'yes' | 'yes-limited' | 'no'

export interface CruiseLine {
  id: string
  name: string
  tier: 'luxury' | 'upper-premium' | 'premium' | 'mainstream'
  officialSite: string
  minimumAge: Fact
  toddlerEligible: boolean
  noahVerdict: NoahVerdict
  childcareSummary: Fact
  programs: ChildProgram[]
  babysitting: Fact
  infantFare: Fact
  cribs: Fact
  pools: Fact
  solo: Fact
  included: string[]
  extra: string[]
  gratuities: Fact
  atmosphere: string
  dressCode: string
  dining: string
  diningTogether: Fact
  notes?: string
}

export interface Ship {
  id: string
  lineId: string
  name: string
  guests: number | null
  grossTonnage: number | null
  built: number | null
  refurbished?: string
  photos: string[] // Photo ids (ship exterior first)
  suitePhotos?: string[]
  highlights: string[]
  feel: string // one-paragraph sense of what it is like on board
  diningHighlights: string[]
  publicSpaces?: string[]
  officialShipUrl?: string
  suiteGalleryUrl?: string
}

export interface PortCall {
  day: number
  date: string // ISO
  portId: string | null // null = at sea
  label: string // display name as the cruise line lists it
  arrive?: string
  depart?: string
  access: 'dock' | 'tender' | 'unknown' | 'sea' | 'embark' | 'disembark'
  overnight?: boolean
  status: Status
  note?: string
}

export interface Range {
  low: number
  expected: number
  high: number
}

export interface PricePoint {
  /** USD, per person, double occupancy — the base cruise fare */
  amount: Range
  status: Status
  basis: string // e.g. "lead-in fare shown on official site"
  sources?: string[]
  originalCurrency?: string
  originalAmount?: number
}

export interface CabinChoice {
  id: string
  name: string
  short: string
  description: string
  sizeSqFt?: string
  maxGuests: number | null
  fitsCrib: Status
  perPersonDouble: PricePoint
  /** whole-cabin price when one person sails alone, if the line publishes it (USD) */
  soloPrice?: PricePoint
  /** what a third guest (Noah) pays in this category, if published (USD) */
  thirdGuest?: PricePoint
  availability?: string
  photo?: string
}

export interface SailingPricing {
  cabins: CabinChoice[]
  /** default cabin ids for each traveller group */
  defaults: { family: string; mom: string; couple: string }
  /** multiplier of the per-person double fare that a solo traveller pays for the whole cabin (2.0 = 100% supplement) */
  soloMultiplier: Range & { status: Status; note: string; sources?: string[] }
  /** what Noah (17–18 months, third guest) pays for the cruise fare, USD */
  infantFare: Range & { status: Status; note: string; sources?: string[] }
  /** government taxes / port fees per guest, USD (null if included in fare) */
  taxesPerGuest: Range & { status: Status; note: string; includedInFare: boolean; appliesToInfant: boolean }
  /** gratuities per guest per night, USD; 0 if included */
  gratuityPerGuestNight: Range & { status: Status; note: string; appliesToInfant: boolean }
  /** onboard spending we would realistically add per adult per night (drinks, wifi, specialty dining) */
  onboardExtrasPerAdultNight: Range & { status: Status; note: string }
  priceNote: string
  priceCheckedOn: string
  quoteUrl: string
}

export interface TransferPlan {
  /** before the cruise: airport/hotel to ship */
  toShip: { from: string; to: string; minutes: Range; costGroupUSD: Range; note: string }
  /** after the cruise: ship to airport/hotel */
  fromShip: { from: string; to: string; minutes: Range; costGroupUSD: Range; note: string }
  suggestedArrivalAirport: string
  suggestedDepartureAirport: string
  openJaw: boolean
}

export interface AmalfiPlan {
  shipCalls: 'amalfi-direct' | 'positano' | 'salerno' | 'sorrento' | 'naples' | 'none'
  summary: string
  hoursOnCoast: string
  extensionAdvice: 'not-needed' | 'nice-to-have' | 'recommended' | 'essential'
  extensionTiming: 'before' | 'after' | 'either' | 'n/a'
  extensionReason: string
  suggestedBase: string
  /** override the default hotel nights for this sailing (e.g. a late-arriving ship needs a night after) */
  defaultNights?: { before: number; after: number }
}

export interface ScoreDetail {
  score: number // 0–10
  why: string
  kind: 'objective' | 'editorial' | 'mixed'
}

export type CategoryKey = 'ship' | 'itinerary' | 'value' | 'noah' | 'logistics' | 'group'

export interface Sailing {
  id: string
  tier: 'shortlist' | 'archive'
  lineId: string
  shipId: string
  title: string
  voyageCode?: string
  departDate: string
  returnDate: string
  nights: number
  embarkPortId: string
  disembarkPortId: string
  embarkLabel: string
  disembarkLabel: string
  countries: string[]
  itinerary: PortCall[]
  itineraryStatus: Status
  itineraryNote?: string
  hasAmalfiCoast: 'direct' | 'nearby' | 'none'
  croatia: string[]
  montenegro: boolean
  atmosphere: string // short category label, e.g. "Quiet luxury"
  diningSummary: string
  noahStatus: string // short label
  pricing: SailingPricing
  transfers: TransferPlan
  amalfi: AmalfiPlan
  scores: Record<Exclude<CategoryKey, 'value'>, ScoreDetail> & { valueQuality?: string }
  /** value is computed from cost and quality; this text supplements it */
  valueNote: string
  keyAdvantage: string
  biggestDrawback: string
  whyLove: string[]
  whyNot: string[]
  verifyBeforeBooking: string[]
  officialUrl: string
  otherUrls?: { label: string; url: string }[]
  sources: string[]
  archiveReason?: string
  hardRequirementNotes?: string
}

export interface Place {
  id: string
  name: string
  country: string
  lat: number
  lng: number
  kind: 'town' | 'port' | 'city' | 'island' | 'airport'
  portType: 'dock' | 'tender' | 'none' | 'varies'
  portNotes: string
  enjoy: string[]
  toddler: string
  mom: string
  mobility?: string
  photo?: string
  sources?: string[]
}

export interface ExtensionBase {
  id: string
  name: string
  placeId: string
  summary: string
  pros: string[]
  cons: string[]
  toddlerFit: string
  momFit: string
  hotels: { name: string; url: string; setup: string; nightlyUSD: Range; status: Status; note?: string }[]
  sources?: string[]
}

export interface BudgetAssumptions {
  updated: string
  fx: { EURtoUSD: number; GBPtoUSD: number; note: string; source: string }
  hotelTiers: { id: string; label: string; perRoomNightUSD: Range; note: string; status: Status }[]
  roomsNeeded: number
  airportTransferGroupUSD: Range & { note: string }
  excursionPerAdultPortDayUSD: Range & { note: string }
  celebrationDinnerUSD: Range & { note: string }
  boatDayUSD: Range & { note: string }
  miscPerPersonDayUSD: Range & { note: string }
  contingencyPct: number
  sources: string[]
}
