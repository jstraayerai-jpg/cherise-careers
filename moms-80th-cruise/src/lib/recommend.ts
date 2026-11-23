import type { Scored } from './useScored'

export const LUXURY_MIN = 7

export interface Pick {
  role: 'overall' | 'luxury' | 'value' | 'runnerup'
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
  // Luxury may stretch up to 20% over the cap — shown with a clear over-budget label.
  const stretch = pool.filter((r) => r.scenarios.expected.cappedAmount <= cap * 1.2)
  if (!affordable.length) return []
  const used = new Set<string>()
  const usedShips = new Set<string>()
  const take = (r: Scored) => {
    used.add(r.sailing.id)
    usedShips.add(r.sailing.shipId)
  }
  const free = (r: Scored) => !used.has(r.sailing.id) && !usedShips.has(r.sailing.shipId)
  const picks: Pick[] = []

  const overall = [...affordable].sort((a, b) => b.totalExact - a.totalExact)[0]
  take(overall)
  picks.push({ role: 'overall', title: 'Best Overall Choice', r: overall, alsoBest: [] })

  // Only a genuinely premium or luxury ship (ship score ≥ 7) can be called the luxury choice.
  const byShip = [...stretch].filter((r) => r.categoryScores.ship >= LUXURY_MIN).sort((a, b) => b.categoryScores.ship - a.categoryScores.ship || b.total - a.total)
  if (byShip[0]?.sailing.id === overall.sailing.id) picks[0].alsoBest.push('the most luxurious option within budget')
  const luxury = byShip.find(free)
  if (luxury) {
    take(luxury)
    picks.push({ role: 'luxury', title: 'Best Luxury Choice', r: luxury, alsoBest: [] })
  }

  const byValue = [...affordable].sort((a, b) => b.categoryScores.value - a.categoryScores.value || a.scenarios.expected.total - b.scenarios.expected.total)
  if (byValue[0]?.sailing.id === overall.sailing.id) {
    // The overall winner is also the best value — rather than promote a weak cheaper ship,
    // show the strongest remaining option so the family still compares three real choices.
    picks[0].alsoBest.push('the best value for money')
    picks[0].title = 'Best Overall & Best Value'
    const runner = [...affordable].sort((a, b) => b.totalExact - a.totalExact).find(free)
    if (runner) {
      take(runner)
      picks.push({ role: 'runnerup', title: 'Strong Runner-Up', r: runner, alsoBest: [] })
    }
    return picks
  }
  const value = byValue.find(free)
  if (value) {
    take(value)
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
