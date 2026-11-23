import type { Scored } from './useScored'

export interface Pick {
  role: 'overall' | 'luxury' | 'value'
  title: string
  r: Scored
  alsoBest: string[]
}

/**
 * Picks three DIFFERENT cruises — best overall, best luxury, best value — from the
 * eligible shortlist using the current weights and budget. Over-budget sailings are
 * only considered for "luxury" when nothing within budget is meaningfully better.
 */
export function pickRecommendations(ranked: Scored[], cap: number): Pick[] {
  const pool = ranked.filter((r) => r.sailing.tier === 'shortlist' && r.eligible)
  const affordable = pool.filter((r) => r.scenarios.expected.cappedAmount <= cap * 1.08)
  if (!affordable.length) return []
  const used = new Set<string>()
  const picks: Pick[] = []

  const overall = [...affordable].sort((a, b) => b.total - a.total)[0]
  used.add(overall.sailing.id)
  picks.push({ role: 'overall', title: 'Best Overall Choice', r: overall, alsoBest: [] })

  const byShip = [...affordable].sort((a, b) => b.categoryScores.ship - a.categoryScores.ship || b.total - a.total)
  if (byShip[0]?.sailing.id === overall.sailing.id) picks[0].alsoBest.push('the most luxurious option within budget')
  const luxury = byShip.find((r) => !used.has(r.sailing.id))
  if (luxury) {
    used.add(luxury.sailing.id)
    picks.push({ role: 'luxury', title: 'Best Luxury Choice', r: luxury, alsoBest: [] })
  }

  const byValue = [...affordable].sort((a, b) => b.categoryScores.value - a.categoryScores.value || a.scenarios.expected.total - b.scenarios.expected.total)
  if (byValue[0]?.sailing.id === overall.sailing.id) picks[0].alsoBest.push('the best value for money')
  const value = byValue.find((r) => !used.has(r.sailing.id))
  if (value) {
    used.add(value.sailing.id)
    picks.push({ role: 'value', title: 'Best Value Choice', r: value, alsoBest: [] })
  }
  return picks
}

/** Fields on a sailing that are still estimates or need a quote. */
export function uncertainties(r: Scored): string[] {
  const s = r.sailing
  const out: string[] = []
  const p = s.pricing
  const fam = r.budget.cabins.family
  if (fam.perPersonDouble.status !== 'confirmed') out.push(`The ${fam.name} fare is ${fam.perPersonDouble.status === 'secondary' ? 'from a travel agency, not the line' : 'an estimate'}.`)
  if (p.infantFare.status !== 'confirmed') out.push(`Noah’s fare: ${p.infantFare.note}`)
  if (p.soloMultiplier.status !== 'confirmed') out.push(`Mom’s solo price: ${p.soloMultiplier.note}`)
  if (p.taxesPerGuest.status !== 'confirmed' && !p.taxesPerGuest.includedInFare) out.push(`Taxes & port fees: ${p.taxesPerGuest.note}`)
  if (fam.fitsCrib !== 'confirmed') out.push(`Whether a crib fits in the ${fam.name} needs confirming.`)
  if (s.itineraryStatus !== 'confirmed') out.push('Port times and tender/dock details come from an agency listing and may change.')
  return out
}
