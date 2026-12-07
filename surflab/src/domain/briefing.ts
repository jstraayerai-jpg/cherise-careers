// Before I Surf: pick the one objective with the greatest likely downstream
// impact today, and say why in plain words. Deterministic and explainable;
// an AI note can be added on top but never changes the selection.
import { downstreamImpact, stateRank, weakPrerequisites } from './graph'
import { matchSkills } from './text'
import type {
  Briefing,
  KnowledgeItem,
  Objective,
  Outcome,
  Profile,
  RecordRef,
  Session,
  Skill,
  Source,
  SurfContext,
} from './types'
import { clip, formatDate } from './util'

export interface BriefingInput {
  skills: Skill[]
  objectives: Objective[]
  sessions: Session[]
  items: KnowledgeItem[]
  sources: Source[]
  profile: Profile
  context: SurfContext
}

export interface RankedObjective {
  objective: Objective
  score: number
  reasons: string[]
  /** False when today's wave direction rules it out. */
  practicable: boolean
}

export type BriefingDraft = Omit<Briefing, 'id' | 'createdAt' | 'updatedAt'>

/** Which side the surfer faces today, if knowable. */
export function facingToday(profile: Profile, ctx: SurfContext): 'forehand' | 'backhand' | 'both' | undefined {
  if (!ctx.direction) return undefined
  if (ctx.direction === 'both') return 'both'
  if (!profile.stance) return undefined
  const forehand = (profile.stance === 'regular' && ctx.direction === 'right') || (profile.stance === 'goofy' && ctx.direction === 'left')
  return forehand ? 'forehand' : 'backhand'
}

/** Outcomes recorded for an objective, newest session first. */
export function outcomeHistory(objectiveId: string, sessions: Session[]): { session: Session; outcome: Outcome; evidence: string }[] {
  return sessions
    .filter((s) => !s.deleted)
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
    .flatMap((s) =>
      (s.structured?.objectiveOutcomes ?? [])
        .filter((o) => o.objectiveId === objectiveId)
        .map((o) => ({ session: s, outcome: o.outcome, evidence: o.evidence })),
    )
}

export function coachItemsFor(skillId: string, items: KnowledgeItem[]): KnowledgeItem[] {
  return items.filter((i) => !i.deleted && i.review !== 'rejected' && i.evidence === 'coach' && i.skillIds.includes(skillId))
}

export function rankObjectives(input: BriefingInput): RankedObjective[] {
  const skillById = new Map(input.skills.map((s) => [s.id, s]))
  const facing = facingToday(input.profile, input.context)
  const recentSessions = input.sessions.filter((s) => !s.deleted).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3)
  const out: RankedObjective[] = []
  for (const o of input.objectives) {
    if (o.deleted || o.status !== 'active') continue
    const skill = skillById.get(o.skillId)
    const reasons: string[] = []
    let score = 0
    let practicable = true
    if (o.pinned) {
      score += 100
      reasons.push('You pinned it.')
    }
    if (skill) {
      const impact = downstreamImpact(skill.id, input.skills)
      score += impact.count
      if (impact.count > 0) reasons.push(`It feeds ${impact.count} skill${impact.count === 1 ? '' : 's'} you are still building.`)
      const r = stateRank(skill.state)
      score += r <= 2 ? 1 : r === 3 ? 0.5 : r === 4 ? -1 : r === 5 ? -3 : 0
      const coach = coachItemsFor(skill.id, input.items).length
      if (coach) {
        score += Math.min(coach, 3) * 0.5
        reasons.push(`${coach} coach observation${coach === 1 ? '' : 's'} on it.`)
      }
      if (facing && facing !== 'both' && skill.side !== 'both') {
        if (skill.side === facing) {
          score += 1
          reasons.push(`Today's wave puts you on your ${facing}.`)
        } else {
          score -= 4
          practicable = false
          reasons.push(`Today's wave puts you on your ${facing}; this is a ${skill.side} skill.`)
        }
      }
    }
    const hist = outcomeHistory(o.id, input.sessions).slice(0, 3)
    if (hist.length === 3 && hist.every((h) => h.outcome === 'worked')) {
      score -= 5
      reasons.push('It worked in each of the last three sessions: time to move on?')
    } else if (hist.filter((h) => h.outcome === 'didnt' || h.outcome === 'partly').length >= 2) {
      score += 1.5
      reasons.push('Still not landing reliably in recent sessions.')
    }
    if (recentSessions.length >= 3 && !recentSessions.some((s) => s.structured?.objectiveOutcomes.some((x) => x.objectiveId === o.id && x.outcome !== 'not_tried'))) {
      score += 0.5
      reasons.push('Not worked on in the last three sessions.')
    }
    out.push({ objective: o, score, reasons, practicable })
  }
  return out.sort((a, b) => (a.practicable === b.practicable ? b.score - a.score : a.practicable ? -1 : 1))
}

function sessionsMentioning(skill: Skill, sessions: Session[]): Session[] {
  return sessions
    .filter((s) => !s.deleted)
    .filter(
      (s) =>
        s.structured?.skillMentions.some((m) => m.skillId === skill.id) ||
        matchSkills(s.originalText, [skill]).length > 0,
    )
    .sort((a, b) => b.date.localeCompare(a.date))
}

export function buildBriefing(input: BriefingInput, engine = 'rules'): BriefingDraft | null {
  const ranked = rankObjectives(input)
  const top = ranked[0]
  if (!top) return null
  const o = top.objective
  const skill = input.skills.find((s) => s.id === o.skillId)
  const gaps: string[] = []
  const refs: RecordRef[] = [{ type: 'objective', id: o.id }, ...o.refs]

  // Why: lead with downstream impact, then the most relevant recent signal.
  let why = top.reasons.filter((r) => !r.startsWith('You pinned')).slice(0, 2).join(' ')
  if (skill) {
    const impact = downstreamImpact(skill.id, input.skills)
    if (impact.count > 0) {
      const names = impact.names.slice(0, 3).join(', ')
      why = `${skill.name} feeds ${impact.count} skill${impact.count === 1 ? '' : 's'} you are still building (${names}${impact.count > 3 ? '…' : ''}).`
      const rest = top.reasons.filter((r) => !r.startsWith('It feeds') && !r.startsWith('You pinned'))
      if (rest.length) why += ' ' + rest[0]
    }
  }
  if (!why) why = 'Your only active objective.'
  if (top.objective.pinned) why = 'Pinned by you. ' + why

  // Carry-over from recent sessions.
  const carryOver: string[] = []
  const hist = outcomeHistory(o.id, input.sessions)
  if (hist[0]) {
    carryOver.push(`Last time (${formatDate(hist[0].session.date)}): ${labelOutcome(hist[0].outcome)}${hist[0].evidence ? ' — ' + clip(hist[0].evidence, 140) : ''}`)
    refs.push({ type: 'session', id: hist[0].session.id })
  }
  if (skill) {
    const recent = sessionsMentioning(skill, input.sessions)[0]
    const imp = recent?.structured?.improvements.find((x) => matchSkills(x, [skill]).length > 0) ?? recent?.structured?.improvements[0]
    if (recent && imp && !carryOver.some((c) => c.includes(clip(imp, 60)))) {
      carryOver.push(`Your note from ${formatDate(recent.date)}: ${clip(imp, 160)}`)
      if (!refs.some((r) => r.id === recent.id)) refs.push({ type: 'session', id: recent.id })
    }
    const weak = weakPrerequisites(skill, input.skills).filter((p) => stateRank(p.state) > 0 && stateRank(p.state) < stateRank(skill.state))
    if (weak[0]) carryOver.push(`It builds on ${weak[0].name}, which is behind it on your map.`)
  }

  if (!o.cues.length) gaps.push('No cues yet. Add one to three words you can remember on the wave.')
  if (!o.howToJudge.trim()) gaps.push('No way to judge success yet. Add one simple check.')
  if (skill) {
    if (!coachItemsFor(skill.id, input.items).length) gaps.push(`No coach observation on ${skill.name} in SurfLab yet.`)
    const pointers = input.sources.filter(
      (s) => !s.deleted && s.completeness === 'pointer' && input.items.some((i) => i.sourceId === s.id && i.skillIds.includes(skill.id)),
    )
    for (const p of pointers.slice(0, 2)) gaps.push(`${p.title} is not in SurfLab yet.`)
  }
  const facing = facingToday(input.profile, input.context)
  if (input.context.direction && input.context.direction !== 'both' && !input.profile.stance)
    gaps.push('Set your stance in Settings so the briefing can match today’s wave direction.')
  if (!top.practicable)
    gaps.push(`Nothing active suits your ${facing} today; this is the closest. Consider a ${facing} objective.`)

  return {
    objectiveId: o.id,
    objectiveTitle: o.title,
    skillId: o.skillId,
    cues: o.cues.slice(0, 3),
    looksLike: o.looksLike,
    feelsLike: o.feelsLike,
    howToJudge: o.howToJudge,
    why,
    carryOver: carryOver.slice(0, 3),
    refs,
    context: input.context,
    gaps,
    engine,
  }
}

export function labelOutcome(o: Outcome): string {
  return o === 'worked' ? 'it worked' : o === 'partly' ? 'it partly worked' : o === 'didnt' ? "it didn't work" : 'not tried'
}

/**
 * With no active objective: which skills does the evidence point to as a starting
 * point? Ranked by coach and self-reported material, weighted by downstream impact.
 */
export function suggestStartingSkills(input: Pick<BriefingInput, 'skills' | 'items'>): { skill: Skill; coach: number; self: number; impact: number }[] {
  return input.skills
    .filter((s) => !s.deleted)
    .map((skill) => {
      const its = input.items.filter((i) => !i.deleted && i.review !== 'rejected' && i.skillIds.includes(skill.id))
      return {
        skill,
        coach: its.filter((i) => i.evidence === 'coach').length,
        self: its.filter((i) => i.evidence === 'self_report').length,
        impact: downstreamImpact(skill.id, input.skills).count,
      }
    })
    .filter((x) => x.coach + x.self > 0)
    .sort((a, b) => b.coach * 2 + b.self + b.impact * 0.5 - (a.coach * 2 + a.self + a.impact * 0.5))
}
