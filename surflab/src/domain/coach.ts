// The offline coach. Answers common questions deterministically from the
// surfer's records, always separating what is recorded (with citations) from
// inference and from what is missing. It never writes a coach's words for them.
import { buildBriefing, outcomeHistory, rankObjectives, suggestStartingSkills } from './briefing'
import { downstreamImpact, isOpen } from './graph'
import { SearchIndex, buildCorpus } from './search'
import { matchSkills, normalize } from './text'
import type { CoachAnswer, KnowledgeItem, Objective, Profile, RecordRef, Session, Skill, Source, SurfContext } from './types'
import { EVIDENCE_LABEL, OUTCOME_LABEL, SKILL_STATE_LABEL } from './types'
import { clip, formatDate } from './util'

export interface CoachData {
  sources: Source[]
  items: KnowledgeItem[]
  skills: Skill[]
  objectives: Objective[]
  sessions: Session[]
  profile: Profile
  context?: SurfContext
}

export type CoachIntent =
  | 'today'
  | 'coach_said'
  | 'bottleneck'
  | 'implementing'
  | 'next_video'
  | 'changed'
  | 'discuss_with_coach'
  | 'search'

const live = <T extends { deleted?: boolean }>(xs: T[]) => xs.filter((x) => !x.deleted)

export function detectIntent(q: string): CoachIntent {
  const s = normalize(q)
  if (/(discuss|ask|bring up|talk about|raise).*(coach|lesson)|questions? for (my )?(coach|next lesson)|next (coaching|lesson|session with)/.test(s)) return 'discuss_with_coach'
  if (/(what|anything).*\b(told|said|say|tell|mentioned|flagged)\b|according to|\b(told|said) me\b/.test(s)) return 'coach_said'
  if (/bottleneck|holding me back|biggest (problem|limiter|weakness|issue)|downstream|greatest (impact|effect)|most important (technical|thing|fix)/.test(s)) return 'bottleneck'
  if (/implement|applying|apply(ing)? (the|that|this) advice|following (the |that )?advice|am i (doing|using|actually)/.test(s)) return 'implementing'
  if (/(look for|watch for|check|notice|film).*(video|footage|clip)|next video|what should i film/.test(s)) return 'next_video'
  if (/(changed|change|progress|different).*(last|past|recent) (\d+|two|three|four|five|six|few|couple)? ?sessions|what('s| has) changed/.test(s)) return 'changed'
  if (/(work on|focus on|practi[cs]e).*(today|next|now|this session)|what should i (work|focus)|today\b/.test(s)) return 'today'
  return 'search'
}

function itemRefLabel(it: KnowledgeItem, src?: Source): string {
  const who = it.attributedTo && it.evidence !== 'coach' ? `${EVIDENCE_LABEL[it.evidence]} (recalling ${it.attributedTo})` : src?.author ?? EVIDENCE_LABEL[it.evidence]
  return `${who}${src?.date ? ', ' + formatDate(src.date) : ''}`
}

function sessionsNewest(d: CoachData): Session[] {
  return live(d.sessions).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
}

function pointerGaps(d: CoachData, filter?: (s: Source) => boolean): string[] {
  return live(d.sources)
    .filter((s) => s.completeness === 'pointer' && (!filter || filter(s)))
    .map((s) => `${s.title}${s.missingNote ? ': ' + s.missingNote : ' is not in SurfLab yet.'}`)
}

/** Known coach names: authors of coach sources and anyone items are attributed to. */
export function coachNames(d: CoachData): string[] {
  const names = new Set<string>()
  for (const s of live(d.sources)) if (s.authorRole === 'coach') names.add(s.author)
  for (const i of live(d.items)) if (i.attributedTo) names.add(i.attributedTo)
  return [...names]
}

function findCoach(q: string, d: CoachData): string | undefined {
  const s = normalize(q)
  return coachNames(d).find((name) =>
    normalize(name)
      .split(/\s+/)
      .some((part) => part.length > 2 && new RegExp(`\\b${part.replace(/[^a-z]/g, '')}\\b`).test(s)),
  )
}

// ---------- intents ----------

function today(d: CoachData): CoachAnswer {
  const b = buildBriefing({ ...d, context: d.context ?? {} })
  if (!b) {
    const starts = suggestStartingSkills(d).slice(0, 3)
    return {
      answer: starts.length
        ? `You have no active objective yet. Your records point most strongly at ${starts.map((x) => x.skill.name).join(', ')}.`
        : 'You have no active objective and no coaching material linked to skills yet, so I cannot recommend a focus from your records.',
      known: starts.map((x) => ({
        text: `${x.skill.name}: ${x.coach} coach observation${x.coach === 1 ? '' : 's'}, ${x.self} of your own notes; it feeds ${x.impact} other skills.`,
        refs: [{ type: 'skill', id: x.skill.id }],
      })),
      inferred: starts.length ? ['Choosing among these is a judgement call; downstream impact favours the one that feeds the most skills.'] : [],
      gaps: ['Accept or create an objective to get a full briefing.'],
    }
  }
  const ranked = rankObjectives({ ...d, context: d.context ?? {} })
  return {
    answer: `Work on: ${b.objectiveTitle}.${b.cues.length ? ' Cues: ' + b.cues.map((c) => c.text).join(' · ') + '.' : ''}`,
    known: [
      { text: b.why, refs: [{ type: 'objective', id: b.objectiveId! }] },
      ...b.carryOver.map((c) => ({ text: c, refs: b.refs.filter((r) => r.type === 'session').slice(0, 1) })),
    ],
    inferred: ranked.length > 1 ? [`Ranked above ${ranked.slice(1, 3).map((r) => '“' + r.objective.title + '”').join(' and ')} by downstream impact and recent outcomes.`] : [],
    gaps: b.gaps,
  }
}

function coachSaid(q: string, d: CoachData): CoachAnswer {
  const name = findCoach(q, d)
  const topicSkills = matchSkills(q, d.skills)
  const srcById = new Map(d.sources.map((s) => [s.id, s]))
  if (!name) {
    const names = coachNames(d)
    return {
      answer: names.length
        ? `I couldn't tell which coach you mean. Coaches in your records: ${names.join(', ')}.`
        : 'There is no coaching material in SurfLab yet.',
      known: [],
      inferred: [],
      gaps: names.length ? [] : ['Import coaching feedback in Knowledge.'],
    }
  }
  const theirSources = live(d.sources).filter((s) => s.author === name)
  const theirItems = live(d.items).filter(
    (i) => i.review !== 'rejected' && (srcById.get(i.sourceId)?.author === name || i.attributedTo === name),
  )
  const onTopic = topicSkills.length ? theirItems.filter((i) => i.skillIds.some((id) => topicSkills.some((s) => s.id === id))) : theirItems
  const topicName = topicSkills[0]?.name
  const known = onTopic.slice(0, 6).map((i) => ({
    text: `${i.verbatim ? '“' + clip(i.text, 260) + '”' : clip(i.text, 260)} — ${itemRefLabel(i, srcById.get(i.sourceId))}${i.verbatim ? '' : ' (paraphrase)'}`,
    refs: [{ type: 'item', id: i.id } as RecordRef],
  }))
  const gaps = pointerGaps(d, (s) => s.author === name)
  const inferred: string[] = []
  let answer: string
  if (onTopic.length) {
    const direct = onTopic.filter((i) => i.evidence === 'coach').length
    const second = onTopic.length - direct
    answer = `${name}${topicName ? ` on ${topicName.toLowerCase()}` : ''}: ${direct} recorded observation${direct === 1 ? '' : 's'} in their own words${second ? `, and ${second} you recalled second-hand` : ''}.`
    if (second) inferred.push('Second-hand items are your recollection, not their words; treat them as weaker evidence.')
  } else if (topicName) {
    answer = `SurfLab has nothing from ${name} about ${topicName.toLowerCase()}.`
    const other = theirItems.slice(0, 3)
    if (other.length) {
      answer += ` What it does have from ${name}:`
      for (const i of other) known.push({ text: `${clip(i.text, 200)} — ${itemRefLabel(i, srcById.get(i.sourceId))}`, refs: [{ type: 'item', id: i.id }] })
    }
  } else {
    answer = `SurfLab holds ${theirSources.length} source${theirSources.length === 1 ? '' : 's'} from ${name}, but no extracted observations yet.`
  }
  return { answer, known, inferred, gaps }
}

function bottleneck(d: CoachData): CoachAnswer {
  const skills = live(d.skills)
  const items = live(d.items).filter((i) => i.review !== 'rejected')
  const rows = skills
    .filter(isOpen)
    .map((s) => {
      const its = items.filter((i) => i.skillIds.includes(s.id))
      return {
        s,
        impact: downstreamImpact(s.id, skills).count,
        coach: its.filter((i) => i.evidence === 'coach').length,
        self: its.filter((i) => i.evidence === 'self_report').length,
        negative: sessionsNewest(d).slice(0, 5).filter((x) => x.structured?.skillMentions.some((m) => m.skillId === s.id && m.signal === 'negative')).length,
      }
    })
    .filter((r) => r.coach + r.self + r.negative > 0)
    .sort((a, b) => b.impact + b.coach + b.self * 0.5 + b.negative - (a.impact + a.coach + a.self * 0.5 + a.negative))
  if (!rows.length)
    return {
      answer: 'Your records do not yet point at a bottleneck: no coaching material or session notes are linked to skills that are still open.',
      known: [],
      inferred: [],
      gaps: ['Import coaching material, or log a few sessions.'],
    }
  const top = rows[0]
  return {
    answer: `Most likely bottleneck: ${top.s.name}.`,
    known: rows.slice(0, 3).map((r) => ({
      text: `${r.s.name}: feeds ${r.impact} open skill${r.impact === 1 ? '' : 's'}; ${r.coach} coach observation${r.coach === 1 ? '' : 's'}, ${r.self} of your own notes, ${r.negative} recent session${r.negative === 1 ? '' : 's'} where it didn't work. Map: ${SKILL_STATE_LABEL[r.s.state]}.`,
      refs: [{ type: 'skill', id: r.s.id } as RecordRef],
    })),
    inferred: [
      'The ranking weighs how many other skills depend on it (generic surfing dependencies, editable in Progress) against how often it comes up in your coaching and sessions. It is a judgement, not a measurement.',
    ],
    gaps: pointerGaps(d).slice(0, 3),
  }
}

function implementing(d: CoachData): CoachAnswer {
  const active = live(d.objectives).filter((o) => o.status === 'active')
  const srcById = new Map(d.sources.map((s) => [s.id, s]))
  const known: CoachAnswer['known'] = []
  const inferred: string[] = []
  for (const o of active.slice(0, 4)) {
    const hist = outcomeHistory(o.id, d.sessions)
    const counts = hist.reduce<Record<string, number>>((acc, h) => ((acc[h.outcome] = (acc[h.outcome] ?? 0) + 1), acc), {})
    const coachRefs = o.refs.filter((r) => r.type === 'item' || r.type === 'source')
    known.push({
      text: hist.length
        ? `“${o.title}”: ${Object.entries(counts).map(([k, v]) => `${OUTCOME_LABEL[k as keyof typeof OUTCOME_LABEL]} ×${v}`).join(', ')} across ${hist.length} logged session${hist.length === 1 ? '' : 's'}.`
        : `“${o.title}”: no session has recorded an outcome for it yet.`,
      refs: [{ type: 'objective', id: o.id }, ...hist.slice(0, 3).map((h) => ({ type: 'session' as const, id: h.session.id }))],
    })
    if (coachRefs.length) {
      const who = [...new Set(coachRefs.map((r) => (r.type === 'source' ? srcById.get(r.id)?.author : srcById.get(d.items.find((i) => i.id === r.id)?.sourceId ?? '')?.author)).filter(Boolean))]
      if (who.length) inferred.push(`“${o.title}” is based on advice from ${who.join(', ')}; ${hist.length ? 'the outcomes above are the evidence of whether it is being applied.' : 'there is no session evidence yet that it is being applied.'}`)
    }
  }
  return {
    answer: active.length
      ? 'Here is what your session log records against your active objectives.'
      : 'You have no active objectives, so there is nothing to check implementation against.',
    known,
    inferred,
    gaps: active.length && !known.some((k) => !k.text.includes('no session')) ? ['Log sessions with outcomes to answer this properly.'] : [],
  }
}

function nextVideo(d: CoachData): CoachAnswer {
  const b = buildBriefing({ ...d, context: d.context ?? {} })
  const hyps = sessionsNewest(d)
    .slice(0, 5)
    .flatMap((s) => (s.structured?.hypotheses ?? []).map((h) => ({ h, s })))
    .slice(0, 3)
  const known: CoachAnswer['known'] = []
  if (b) {
    if (b.looksLike) known.push({ text: `For “${b.objectiveTitle}”, film for: ${b.looksLike}`, refs: [{ type: 'objective', id: b.objectiveId! }] })
    if (b.howToJudge) known.push({ text: `Your test: ${b.howToJudge}`, refs: [{ type: 'objective', id: b.objectiveId! }] })
    const skill = d.skills.find((s) => s.id === b.skillId)
    if (skill) {
      const feelVsReal = live(d.items).filter(
        (i) => i.skillIds.includes(skill.id) && /video|footage|look|looks|feel/i.test(i.text) && i.review !== 'rejected',
      )
      for (const i of feelVsReal.slice(0, 2)) known.push({ text: clip(i.text, 220), refs: [{ type: 'item', id: i.id }] })
    }
  }
  for (const { h, s } of hyps) known.push({ text: `Test your hypothesis from ${formatDate(s.date)}: ${clip(h, 200)}`, refs: [{ type: 'session', id: s.id }] })
  return {
    answer: b ? `Film your ${b.objectiveTitle.toLowerCase()} attempts, side-on if possible, and compare with the last clip of the same move.` : 'Set an objective first; then you can film against it.',
    known,
    inferred: ['Comparing like with like (same maneuver, same side, similar wave) makes the difference visible; mixed clips hide it.'],
    gaps: b ? [] : ['No active objective.'],
  }
}

function changed(q: string, d: CoachData): CoachAnswer {
  const m = normalize(q).match(/(\d+|two|three|four|five|six|few|couple)\s*sessions/)
  const words: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, few: 3, couple: 2 }
  const n = m ? Number(m[1]) || words[m[1]] || 5 : 5
  const recent = sessionsNewest(d).slice(0, n)
  if (!recent.length) return { answer: 'No sessions logged yet.', known: [], inferred: [], gaps: ['Log a session to start a history.'] }
  const skillName = new Map(d.skills.map((s) => [s.id, s.name]))
  const tally = new Map<string, { pos: number; neg: number }>()
  for (const s of recent)
    for (const mm of s.structured?.skillMentions ?? []) {
      const t = tally.get(mm.skillId) ?? { pos: 0, neg: 0 }
      if (mm.signal === 'positive') t.pos++
      if (mm.signal === 'negative') t.neg++
      tally.set(mm.skillId, t)
    }
  const known: CoachAnswer['known'] = []
  for (const [id, t] of [...tally].sort((a, b) => b[1].pos + b[1].neg - (a[1].pos + a[1].neg)).slice(0, 4))
    known.push({ text: `${skillName.get(id) ?? id}: went well ${t.pos}×, didn't ${t.neg}×`, refs: recent.filter((s) => s.structured?.skillMentions.some((x) => x.skillId === id)).map((s) => ({ type: 'session' as const, id: s.id })) })
  for (const s of recent) for (const disc of (s.structured?.discoveries ?? []).slice(0, 1)) known.push({ text: `${formatDate(s.date)}: ${clip(disc, 180)}`, refs: [{ type: 'session', id: s.id }] })
  const unstructured = recent.filter((s) => !s.structured).length
  return {
    answer: `Across your last ${recent.length} session${recent.length === 1 ? '' : 's'} (${formatDate(recent[recent.length - 1].date)} to ${formatDate(recent[0].date)}):`,
    known,
    inferred: recent.length < 3 ? ['Too few sessions to call a trend.'] : [],
    gaps: unstructured ? [`${unstructured} of these sessions have no structured interpretation yet.`] : [],
  }
}

function discussWithCoach(d: CoachData): CoachAnswer {
  const recent = sessionsNewest(d).slice(0, 8)
  const known: CoachAnswer['known'] = []
  for (const s of recent) for (const qq of s.structured?.questions ?? []) known.push({ text: `${clip(qq, 200)} (${formatDate(s.date)})`, refs: [{ type: 'session', id: s.id }] })
  for (const s of recent) for (const h of (s.structured?.hypotheses ?? []).slice(0, 1)) known.push({ text: `Hypothesis to check: ${clip(h, 200)} (${formatDate(s.date)})`, refs: [{ type: 'session', id: s.id }] })
  const stuck = live(d.objectives).filter((o) => o.status === 'active' && outcomeHistory(o.id, d.sessions).slice(0, 3).filter((h) => h.outcome === 'didnt').length >= 2)
  for (const o of stuck) known.push({ text: `“${o.title}” keeps not working: ask for a different cue or a drill.`, refs: [{ type: 'objective', id: o.id }] })
  const gaps = pointerGaps(d)
  return {
    answer: known.length || gaps.length ? 'Things to bring to your next coaching session:' : 'Nothing open in your records yet.',
    known: known.slice(0, 10),
    inferred: gaps.length ? ['Asking a coach to put missing feedback in writing would close the gaps listed below.'] : [],
    gaps,
  }
}

function searchAnswer(q: string, d: CoachData): CoachAnswer {
  const index = new SearchIndex(buildCorpus(d))
  const hits = index.search(q, { limit: 6 })
  if (!hits.length)
    return {
      answer: 'Nothing in your records matches that.',
      known: [],
      inferred: [],
      gaps: ['The offline coach only finds what is written in SurfLab. With AI connected, it can reason across records.'],
    }
  return {
    answer: 'Here is what your records say (offline search, no interpretation):',
    known: hits.map((h) => ({ text: `${h.snippet} — ${h.doc.author ?? ''}${h.doc.date ? ', ' + formatDate(h.doc.date) : ''}`, refs: [h.doc.ref] })),
    inferred: [],
    gaps: [],
  }
}

export function answerLocally(question: string, d: CoachData): CoachAnswer & { intent: CoachIntent } {
  const intent = detectIntent(question)
  const ans =
    intent === 'today'
      ? today(d)
      : intent === 'coach_said'
        ? coachSaid(question, d)
        : intent === 'bottleneck'
          ? bottleneck(d)
          : intent === 'implementing'
            ? implementing(d)
            : intent === 'next_video'
              ? nextVideo(d)
              : intent === 'changed'
                ? changed(question, d)
                : intent === 'discuss_with_coach'
                  ? discussWithCoach(d)
                  : searchAnswer(question, d)
  return { ...ans, intent }
}

/** Suggested questions built from the surfer's own data (no names hard-coded). */
export function suggestedQuestions(d: CoachData): string[] {
  const qs = ['What should I work on today?', 'What is my most important technical bottleneck?']
  const coach = coachNames(d)[0]
  const topSkill = suggestStartingSkills(d)[0]?.skill
  if (coach) qs.push(`What has ${coach.split(' ')[0]} told me${topSkill ? ` about my ${topSkill.name.toLowerCase().replace(/^forehand /, '')}` : ''}?`)
  qs.push('Am I implementing the advice I received?', 'What should I look for in my next video?', 'What has changed over the last five sessions?', 'What should I discuss with my surf coach next time?')
  return qs
}
