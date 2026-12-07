// Offline, rule-based structuring of a session entry. Used when no AI is
// configured. It only sorts the surfer's own sentences; it never invents.
import { matchSkills, splitSentences } from './text'
import type { Objective, ObjectiveOutcome, Skill, SkillMention, StructuredSession } from './types'
import { clip } from './util'

type Bucket = 'questions' | 'hypotheses' | 'discoveries' | 'didntWork' | 'worked' | 'improvements' | 'feltDifferent' | 'happened'

const RX = {
  question: /\?\s*$|\b(i wonder|wondering|not sure (why|how|if|whether)|no idea why|question is)\b/i,
  hypothesis: /\b(maybe|might be|might have|i think|i suspect|could be|probably because|my theory|hypothesis|perhaps|i bet|possibly)\b/i,
  discovery: /\b(reali[sz]ed|discovered|noticed|figured out|clicked|turns out|aha|learned|learnt|it hit me|finally got)\b/i,
  didnt: /\b(didn'?t|did not|couldn'?t|could not|can'?t|struggled|struggle|kept (on )?(falling|getting|catching)|fell|bogged|got caught|caught (the|my) rail|missed|too far|not enough|failed|wasn'?t|lost (my )?speed|blew|stiff|sluggish|late|standing (up )?tall|too (tall|stiff|upright|early|late|far forward)|wiped out|pearl(ed)?|nose[- ]?dived?)\b/i,
  worked: /\b(worked|landed|nailed|felt (good|great|right|solid)|better than|best|solid|stuck it|made it|smooth|clean|dialled|dialed|connected|clicked)\b/i,
  improve: /\b(next time|need to|needs to|should|want to|going to try|gonna try|try to|work on|focus on|plan to|must|remember to)\b/i,
  felt: /\b(felt|feel|feeling|sensation|different)\b/i,
  equipment: /\b(\d['’]\s?\d{1,2}|board|fins?|twin|quad|thruster|tri[- ]?fin|volume|\d{2}(\.\d)?\s?l\b|litres?|liters?|wetsuit|leash|wax|traction|pad)\b/i,
  conditions: /\b(swell|wind|tide|offshore|onshore|glassy|choppy|crowd|crowded|pool|wave mode|mode|feet|ft|head[- ]high|overhead|waist[- ]high|chest[- ]high|period|current|cold|warm|sets?)\b/i,
  review: /\b(video|footage|filmed|film|clip|recorded|watch (it|this|back)|review|replay|camera|go ?pro|\d+(st|nd|rd|th) wave)\b/i,
  workedOn: /\b(worked on|working on|focused on|focusing on|focus was|practi[cs]ed|practi[cs]ing|drilled|tried to|was trying)\b/i,
}

function primaryBucket(s: string): Bucket {
  if (RX.question.test(s)) return 'questions'
  if (RX.discovery.test(s)) return 'discoveries'
  if (RX.hypothesis.test(s)) return 'hypotheses'
  if (RX.improve.test(s) && !RX.didnt.test(s)) return 'improvements'
  if (RX.didnt.test(s)) return 'didntWork'
  if (RX.worked.test(s)) return 'worked'
  if (RX.felt.test(s)) return 'feltDifferent'
  return 'happened'
}

export function structureLocally(text: string, skills: Skill[], objectives: Objective[], focusObjectiveIds: string[] = []): StructuredSession {
  const sentences = splitSentences(text)
  const out: StructuredSession = {
    summary: '',
    workedOn: [],
    happened: [],
    feltDifferent: [],
    worked: [],
    didntWork: [],
    discoveries: [],
    questions: [],
    hypotheses: [],
    improvements: [],
    equipment: [],
    conditions: [],
    reviewMoments: [],
    skillMentions: [],
    objectiveOutcomes: [],
  }
  const mentions = new Map<string, { notes: string[]; pos: number; neg: number }>()
  for (const s of sentences) {
    const b = primaryBucket(s)
    out[b].push(s)
    if (RX.workedOn.test(s)) out.workedOn.push(s)
    if (RX.equipment.test(s)) out.equipment.push(s)
    if (RX.conditions.test(s) && matchSkills(s, skills).length === 0) out.conditions.push(s)
    if (RX.review.test(s)) out.reviewMoments.push(s)
    for (const sk of matchSkills(s, skills).slice(0, 2)) {
      const m = mentions.get(sk.id) ?? { notes: [], pos: 0, neg: 0 }
      m.notes.push(s)
      if (b === 'worked' || b === 'discoveries') m.pos++
      if (b === 'didntWork') m.neg++
      mentions.set(sk.id, m)
    }
  }
  for (const [skillId, m] of mentions) {
    const signal: SkillMention['signal'] = m.pos > m.neg ? 'positive' : m.neg > m.pos ? 'negative' : 'neutral'
    out.skillMentions.push({ skillId, note: clip(m.notes[0], 200), signal })
  }
  // Objective outcomes only where the entry gives a clear signal; the rest is left to the surfer.
  const relevant = objectives.filter((o) => !o.deleted && (o.status === 'active' || focusObjectiveIds.includes(o.id)))
  for (const o of relevant) {
    const m = mentions.get(o.skillId)
    if (!m || (m.pos === 0 && m.neg === 0)) continue
    const outcome: ObjectiveOutcome['outcome'] = m.pos > 0 && m.neg === 0 ? 'worked' : m.neg > 0 && m.pos === 0 ? 'didnt' : 'partly'
    out.objectiveOutcomes.push({ objectiveId: o.id, outcome, evidence: clip(m.notes[0], 200) })
  }
  out.summary = clip(sentences.slice(0, 2).join(' '), 220)
  return out
}

export function emptyStructured(): StructuredSession {
  return structureLocally('', [], [])
}

/** Count of non-empty lists, for "n observations" style labels. */
export function structuredCount(s: StructuredSession): number {
  return (
    s.workedOn.length +
    s.happened.length +
    s.feltDifferent.length +
    s.worked.length +
    s.didntWork.length +
    s.discoveries.length +
    s.questions.length +
    s.hypotheses.length +
    s.improvements.length
  )
}
