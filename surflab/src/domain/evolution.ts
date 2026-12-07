// Objectives and skill states evolve from session evidence, but only by the
// surfer's hand. This module proposes; the UI asks; the surfer accepts.
import { outcomeHistory } from './briefing'
import { stateRank, weakPrerequisites } from './graph'
import type { Objective, RecordRef, Session, Skill, SkillState } from './types'
import { PROGRESSION_STATES, SKILL_STATE_LABEL } from './types'
import { formatDate } from './util'

export type SuggestionKind = 'advance_objective' | 'rethink_objective' | 'stale_objective' | 'raise_skill' | 'check_skill'

export interface Suggestion {
  key: string
  kind: SuggestionKind
  title: string
  detail: string
  objectiveId?: string
  skillId?: string
  toState?: SkillState
  evidence: RecordRef[]
}

export function nextState(s: SkillState): SkillState {
  if (s === 'unassessed') return 'attempting'
  const i = PROGRESSION_STATES.indexOf(s as Exclude<SkillState, 'unassessed'>)
  return PROGRESSION_STATES[Math.min(i + 1, PROGRESSION_STATES.length - 1)]
}

function newestFirst(sessions: Session[]): Session[] {
  return sessions.filter((s) => !s.deleted).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
}

export function computeSuggestions(input: { objectives: Objective[]; sessions: Session[]; skills: Skill[]; dismissed?: string[] }): Suggestion[] {
  const dismissed = new Set(input.dismissed ?? [])
  const skillById = new Map(input.skills.map((s) => [s.id, s]))
  const sessions = newestFirst(input.sessions)
  const latest = sessions[0]
  const out: Suggestion[] = []

  for (const o of input.objectives) {
    if (o.deleted || o.status !== 'active') continue
    const skill = skillById.get(o.skillId)
    const hist = outcomeHistory(o.id, sessions).filter((h) => h.outcome !== 'not_tried').slice(0, 3)
    const ev: RecordRef[] = hist.map((h) => ({ type: 'session', id: h.session.id }))
    if (hist.length === 3 && hist.every((h) => h.outcome === 'worked')) {
      const to = skill ? (stateRank(skill.state) < stateRank('consistent') ? 'consistent' : nextState(skill.state)) : undefined
      out.push({
        key: `advance:${o.id}:${hist[0].session.id}`,
        kind: 'advance_objective',
        title: `“${o.title}” worked three sessions running`,
        detail: `Sessions ${hist.map((h) => formatDate(h.session.date)).join(', ')}. Mark it achieved${skill && to ? ` and move ${skill.name} to ${SKILL_STATE_LABEL[to]}` : ''}?`,
        objectiveId: o.id,
        skillId: skill?.id,
        toState: to,
        evidence: ev,
      })
    } else if (hist.filter((h) => h.outcome === 'didnt').length >= 2) {
      const weak = skill ? weakPrerequisites(skill, input.skills)[0] : undefined
      out.push({
        key: `rethink:${o.id}:${hist[0].session.id}`,
        kind: 'rethink_objective',
        title: `“${o.title}” isn’t landing yet`,
        detail: weak
          ? `It didn't work in ${hist.filter((h) => h.outcome === 'didnt').length} of the last ${hist.length} sessions. It builds on ${weak.name} (${SKILL_STATE_LABEL[weak.state].toLowerCase()}): simplify the cue, or work on that first?`
          : `It didn't work in ${hist.filter((h) => h.outcome === 'didnt').length} of the last ${hist.length} sessions. Simplify the cue, or break it into a smaller piece?`,
        objectiveId: o.id,
        skillId: weak?.id,
        evidence: ev,
      })
    }
    const window = sessions.slice(0, 4)
    if (window.length === 4 && !window.some((s) => s.structured?.objectiveOutcomes.some((x) => x.objectiveId === o.id && x.outcome !== 'not_tried'))) {
      out.push({
        key: `stale:${o.id}:${latest.id}`,
        kind: 'stale_objective',
        title: `No sign of “${o.title}” in four sessions`,
        detail: 'Keep it, pause it, or swap it for something you are actually working on?',
        objectiveId: o.id,
        evidence: window.map((s) => ({ type: 'session', id: s.id })),
      })
    }
  }

  for (const skill of input.skills) {
    if (skill.deleted) continue
    const recent = sessions.slice(0, 5)
    const mentions = recent.flatMap((s) => (s.structured?.skillMentions ?? []).filter((m) => m.skillId === skill.id).map((m) => ({ s, m })))
    const positive = mentions.filter((x) => x.m.signal === 'positive')
    const negative = mentions.filter((x) => x.m.signal === 'negative')
    const r = stateRank(skill.state)
    if (r <= stateRank('attempting') && positive.length >= 3 && !negative.some((x) => sessions.slice(0, 2).includes(x.s))) {
      const to = nextState(skill.state === 'unassessed' ? 'attempting' : skill.state)
      out.push({
        key: `raise:${skill.id}:${skill.state}:${positive[0].s.id}`,
        kind: 'raise_skill',
        title: `${skill.name}: going well in ${positive.length} recent sessions`,
        detail: `Your map says ${SKILL_STATE_LABEL[skill.state]}. Move it to ${SKILL_STATE_LABEL[to]}?`,
        skillId: skill.id,
        toState: to,
        evidence: positive.map((x) => ({ type: 'session' as const, id: x.s.id })),
      })
    }
    const last3 = sessions.slice(0, 3)
    const neg3 = negative.filter((x) => last3.includes(x.s))
    if (r >= stateRank('consistent') && neg3.length >= 2) {
      out.push({
        key: `check:${skill.id}:${neg3[0].s.id}`,
        kind: 'check_skill',
        title: `${skill.name}: your map and your sessions disagree`,
        detail: `Your map says ${SKILL_STATE_LABEL[skill.state]}, but ${neg3.length} of your last 3 sessions describe it not working. Worth a look on video?`,
        skillId: skill.id,
        evidence: neg3.map((x) => ({ type: 'session' as const, id: x.s.id })),
      })
    }
  }
  return out.filter((s) => !dismissed.has(s.key))
}
