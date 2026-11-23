import { useMemo } from 'react'
import { assumptions, lineById, sailings } from '../data'
import { computeAllScenarios } from './budget'
import { computeAwards, scoreSailing, type ScoredSailing, type Weights } from './scoring'
import { useStore } from './store'

export function useScored(weightsOverride?: Weights) {
  const { state } = useStore()
  const weights = weightsOverride ?? state.weights
  return useMemo(() => {
    const scored: (ScoredSailing & { scenarios: ReturnType<typeof computeAllScenarios> })[] = sailings.map((s) => {
      const scenarios = computeAllScenarios(s, assumptions, state.budget)
      const sc = scoreSailing(s, lineById[s.lineId], scenarios.expected, weights, state.budget.cap)
      return { ...sc, scenarios }
    })
    const ranked = [...scored].sort((a, b) => b.totalExact - a.totalExact)
    const awards = computeAwards(ranked, state.budget.cap)
    const byId = Object.fromEntries(ranked.map((r) => [r.sailing.id, r]))
    return { ranked, awards, byId }
  }, [state.budget, weights])
}

export type Scored = ReturnType<typeof useScored>['ranked'][number]
