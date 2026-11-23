import type { CategoryKey, CruiseLine, Sailing } from '../types'
import type { BudgetResult } from './budget'

export const CATEGORIES: { key: CategoryKey; label: string; short: string; help: string }[] = [
  {
    key: 'ship',
    label: 'Ship quality, atmosphere & dining',
    short: 'Ship & dining',
    help: 'How special the ship feels: food, service, space, calm. Editorial judgement informed by line tier, ship size, inclusions and reviews.',
  },
  {
    key: 'itinerary',
    label: 'Itinerary — Amalfi & Croatia',
    short: 'Itinerary',
    help: 'Points for a real Amalfi Coast day (Amalfi or Positano call > Salerno/Sorrento > Naples), Croatian ports, Montenegro/Sicily, and few sea days.',
  },
  {
    key: 'value',
    label: 'Total value for the money',
    short: 'Value',
    help: 'Calculated: quality (ship, itinerary, Noah) minus one point for every $3,000 the expected full-trip cost sits above $30,000.',
  },
  {
    key: 'noah',
    label: 'Noah & family suitability',
    short: 'Noah',
    help: 'Whether a 17–18-month-old is welcome, real drop-off childcare vs. parent-supervised play, cabin space, crib, tender ports, stroller ease.',
  },
  {
    key: 'logistics',
    label: 'Travel dates & logistics',
    short: 'Dates & logistics',
    help: 'Fits the late-May/early-June window after graduation, sensible start/end ports, flights and transfers.',
  },
  {
    key: 'group',
    label: 'Group comfort & dining together',
    short: 'Group comfort',
    help: 'Can all six eat together every night, cabins near each other, easy shared spaces.',
  },
]

export type Weights = Record<CategoryKey, number>
export const DEFAULT_WEIGHTS: Weights = { ship: 25, itinerary: 25, value: 20, noah: 15, logistics: 10, group: 5 }

/** Value: quality index minus 1 point per $3,000 above $30,000 (expected full-trip cost). */
export function valueScore(s: Sailing, expected: BudgetResult): { score: number; why: string } {
  const quality = s.scores.ship.score * 0.5 + s.scores.itinerary.score * 0.3 + s.scores.noah.score * 0.2
  const penalty = (expected.total - 30000) / 3000
  const raw = quality - penalty
  const score = Math.max(0, Math.min(10, raw))
  const dir = penalty >= 0 ? `minus ${penalty.toFixed(1)}` : `plus ${Math.abs(penalty).toFixed(1)}`
  return {
    score: round1(score),
    why: `Quality index ${quality.toFixed(1)} (ship 50%, itinerary 30%, Noah 20%) ${dir} for an expected full trip of $${Math.round(expected.total).toLocaleString('en-US')}. ${s.valueNote}`,
  }
}

export interface ScoredSailing {
  sailing: Sailing
  categoryScores: Record<CategoryKey, number>
  total: number // 0–100, rounded for display
  totalExact: number // unrounded, used for ranking
  valueWhy: string
  hard: HardCheck[]
  eligible: boolean
  budget: BudgetResult
}

export interface HardCheck {
  key: 'toddler' | 'nights' | 'date' | 'real' | 'budget'
  label: string
  pass: boolean | 'warn'
  note: string
}

export function hardChecks(s: Sailing, line: CruiseLine, expected: BudgetResult, cap: number): HardCheck[] {
  const checks: HardCheck[] = []
  checks.push({
    key: 'toddler',
    label: 'Noah (17–18 months) may sail',
    pass: line.toddlerEligible,
    note: line.minimumAge.text,
  })
  checks.push({ key: 'nights', label: 'Seven nights or fewer', pass: s.nights <= 7, note: `${s.nights} nights` })
  const dep = s.departDate
  const pass = dep > '2027-05-15' ? (dep < '2027-05-18' ? 'warn' : true) : false
  checks.push({
    key: 'date',
    label: 'Departs after the May 15 graduation',
    pass,
    note: pass === 'warn' ? 'Possible, but means flying out right after graduation' : `Departs ${dep}`,
  })
  checks.push({ key: 'real', label: 'Real published sailing', pass: s.itineraryStatus !== 'unknown', note: s.itineraryNote ?? 'Listed on the cruise line’s website' })
  const b = expected.cappedAmount
  checks.push({
    key: 'budget',
    label: 'Budget realistically achievable',
    pass: b <= cap ? true : b <= cap * 1.08 ? 'warn' : false,
    note: b <= cap ? `Expected $${b.toLocaleString('en-US')} vs $${cap.toLocaleString('en-US')} cap` : `Expected $${b.toLocaleString('en-US')} — over the $${cap.toLocaleString('en-US')} cap`,
  })
  return checks
}

export function scoreSailing(
  s: Sailing,
  line: CruiseLine,
  expected: BudgetResult,
  weights: Weights,
  cap: number,
): ScoredSailing {
  const v = valueScore(s, expected)
  const categoryScores: Record<CategoryKey, number> = {
    ship: s.scores.ship.score,
    itinerary: s.scores.itinerary.score,
    value: v.score,
    noah: s.scores.noah.score,
    logistics: s.scores.logistics.score,
    group: s.scores.group.score,
  }
  const wSum = Object.values(weights).reduce((a, b) => a + b, 0) || 1
  const total = (Object.keys(weights) as CategoryKey[]).reduce((acc, k) => acc + categoryScores[k] * weights[k], 0) / wSum
  const hard = hardChecks(s, line, expected, cap)
  const eligible = hard.every((h) => h.pass !== false || h.key === 'budget')
  return { sailing: s, categoryScores, total: Math.round(total * 10), totalExact: total * 10, valueWhy: v.why, hard, eligible, budget: expected }
}

export function round1(n: number) {
  return Math.round(n * 10) / 10
}

/** Awards are only given when a sailing is meaningfully ahead, so not every ship "wins" something. */
export type AwardKey = 'overall' | 'luxury' | 'value' | 'itinerary' | 'noah'
export const AWARD_LABEL: Record<AwardKey, string> = {
  overall: 'Best Overall Fit',
  luxury: 'Best Luxury Experience',
  value: 'Best Value',
  itinerary: 'Best Amalfi & Croatia Itinerary',
  noah: 'Best With Noah',
}

export function computeAwards(scored: ScoredSailing[], cap: number): Partial<Record<AwardKey, string>> {
  const pool = scored.filter((s) => s.eligible && s.sailing.tier === 'shortlist')
  const within = pool.filter((s) => s.budget.cappedAmount <= cap * 1.08)
  const stretch = pool.filter((s) => s.budget.cappedAmount <= cap * 1.2) // luxury & itinerary awards may be a stretch
  const awards: Partial<Record<AwardKey, string>> = {}
  const top = (list: ScoredSailing[], f: (s: ScoredSailing) => number, margin = 0) => {
    const sorted = [...list].sort((a, b) => f(b) - f(a))
    if (!sorted.length) return undefined
    if (sorted.length > 1 && f(sorted[0]) - f(sorted[1]) < margin) return sorted[0] // tie → still award the leader
    return sorted[0]
  }
  awards.overall = top(within, (s) => s.totalExact)?.sailing.id
  awards.luxury = top(stretch.filter((s) => s.categoryScores.ship >= 7), (s) => s.categoryScores.ship * 10 + s.categoryScores.group)?.sailing.id
  awards.value = top(within, (s) => s.categoryScores.value * 10 + s.total / 100)?.sailing.id
  awards.itinerary = top(stretch, (s) => s.categoryScores.itinerary * 10 + s.total / 100)?.sailing.id
  awards.noah = top(within, (s) => s.categoryScores.noah * 10 + s.total / 100)?.sailing.id
  return awards
}
