import { describe, expect, it } from 'vitest'
import { importAnalyzerJson } from './analyzerImport'
import { makeBackup, parseBackup, planMerge } from './backup'
import { buildBriefing, facingToday, rankObjectives, suggestStartingSkills } from './briefing'
import { answerLocally, detectIntent, suggestedQuestions } from './coach'
import { computeSuggestions, nextState } from './evolution'
import { downstream, downstreamImpact } from './graph'
import { sampleItems, sampleObjectives, sampleSession, sampleSources } from './sample'
import { SearchIndex, buildCorpus } from './search'
import { seedData } from './seed'
import { structureLocally } from './structurer'
import { canonicalize, containsVerbatim, matchSkills, splitSentences, tokenize } from './text'
import type { Session, Skill, StructuredSession } from './types'

const NOW = '2026-06-01T10:00:00.000Z'
const seed = () => seedData(NOW)
const skillsWith = (states: Record<string, Skill['state']> = {}) =>
  seed().skills.map((s) => (states[s.id] ? { ...s, state: states[s.id] } : s))

function structured(partial: Partial<StructuredSession>): StructuredSession {
  return { ...structureLocally('', [], []), ...partial }
}

describe('text', () => {
  it('canonicalizes surf synonyms', () => {
    expect(canonicalize('Roundhouse cut back off the lip')).toContain('cutback')
    expect(canonicalize("did a few reo's")).toContain('reentry')
    expect(tokenize('Bottom turns were better')).toContain('bottomturn')
  })
  it('matches skills by keyword, backhand only when named', () => {
    const skills = seed().skills
    expect(matchSkills('my cutback was flat', skills)[0].id).toBe('cut-fh')
    expect(matchSkills('bottom turn felt tall', skills).map((s) => s.id)).toContain('bt-fh')
    expect(matchSkills('bottom turn felt tall', skills).map((s) => s.id)).not.toContain('bt-bh')
    expect(matchSkills('backhand bottom turn', skills).map((s) => s.id)).toContain('bt-bh')
  })
  it('checks verbatim quotes ignoring case and whitespace', () => {
    expect(containsVerbatim('Bend at the knees\nand waist.', 'bend at the knees and waist')).toBe(true)
    expect(containsVerbatim('Bend at the knees', 'bend the knees')).toBe(false)
  })
  it('splits dictated prose into sentences', () => {
    expect(splitSentences('First wave was fun. Then I fell? Yes!\n- list item')).toEqual(['First wave was fun.', 'Then I fell?', 'Yes!', 'list item'])
  })
})

describe('graph', () => {
  it('computes transitive dependents', () => {
    const skills = seed().skills
    const ids = downstream('ce-compress', skills).map((s) => s.id)
    expect(ids).toEqual(expect.arrayContaining(['bt-fh', 'tt-fh', 'snap-fh', 'cut-fh', 'combo-linking', 'flow-style']))
    expect(ids).not.toContain('ce-compress')
  })
  it('impact ignores skills already consistent', () => {
    const before = downstreamImpact('ce-compress', skillsWith()).count
    const after = downstreamImpact('ce-compress', skillsWith({ 'bt-fh': 'consistent', 'bt-bh': 'automatic' })).count
    expect(after).toBe(before - 2)
  })
})

describe('briefing', () => {
  const base = {
    skills: skillsWith(),
    objectives: sampleObjectives,
    sessions: [] as Session[],
    items: sampleItems,
    sources: sampleSources,
    profile: { homeBreaks: [], boards: [] },
    context: {},
  }
  it('picks the objective with the greatest downstream impact', () => {
    const b = buildBriefing(base)!
    // bottom turn feeds more open skills than cutback
    expect(b.objectiveId).toBe('obj_sample_bt')
    expect(b.why).toMatch(/Forehand bottom turn feeds \d+ skills/)
    expect(b.cues.length).toBeLessThanOrEqual(3)
  })
  it('reports pointer sources as gaps', () => {
    const b = buildBriefing(base)!
    expect(b.gaps.join(' ')).toMatch(/Sample video analysis \(fictional\) is not in SurfLab yet/)
  })
  it('respects wave direction and stance', () => {
    expect(facingToday({ homeBreaks: [], boards: [], stance: 'regular' }, { direction: 'right' })).toBe('forehand')
    expect(facingToday({ homeBreaks: [], boards: [], stance: 'goofy' }, { direction: 'right' })).toBe('backhand')
    const backhandDay = { ...base, profile: { homeBreaks: [], boards: [], stance: 'regular' as const }, context: { direction: 'left' as const } }
    const ranked = rankObjectives(backhandDay)
    expect(ranked.every((r) => !r.practicable)).toBe(true)
    expect(buildBriefing(backhandDay)!.gaps.join(' ')).toMatch(/Nothing active suits your backhand/)
  })
  it('asks for stance when direction is given without it', () => {
    const b = buildBriefing({ ...base, context: { direction: 'right' } })!
    expect(b.gaps.join(' ')).toMatch(/Set your stance/)
  })
  it('moves on from an objective that worked three times', () => {
    const worked = (id: string, date: string) =>
      sampleSession(id, date, 'bottom turn worked', structured({ objectiveOutcomes: [{ objectiveId: 'obj_sample_bt', outcome: 'worked', evidence: 'x' }] }))
    const sessions = [worked('s1', '2026-05-01'), worked('s2', '2026-05-08'), worked('s3', '2026-05-15')]
    const b = buildBriefing({ ...base, sessions })!
    expect(b.objectiveId).toBe('obj_sample_cut')
  })
  it('returns null without active objectives and suggests starting skills from evidence', () => {
    expect(buildBriefing({ ...base, objectives: [] })).toBeNull()
    const starts = suggestStartingSkills(base)
    expect(starts.slice(0, 2).map((s) => s.skill.id)).toEqual(expect.arrayContaining(['bt-fh', 'ce-compress']))
  })
})

describe('structurer', () => {
  it('sorts sentences without inventing', () => {
    const text =
      'Worked on getting low in my bottom turns. First few waves I was standing tall again. Then it clicked when I looked at the lip early. Maybe the 6\'4 is too much volume for this. Why do I lose speed after the cutback? Next time keep the leading arm pointed at the foam. Wave 7 was filmed.'
    const s = structureLocally(text, seed().skills, sampleObjectives)
    expect(s.workedOn[0]).toMatch(/getting low/)
    expect(s.didntWork[0]).toMatch(/standing tall/)
    expect(s.discoveries[0]).toMatch(/clicked/)
    expect(s.hypotheses[0]).toMatch(/volume/)
    expect(s.equipment[0]).toMatch(/6'4/)
    expect(s.questions[0]).toMatch(/lose speed/)
    expect(s.improvements[0]).toMatch(/leading arm/)
    expect(s.reviewMoments[0]).toMatch(/filmed/)
    const all = [...s.workedOn, ...s.happened, ...s.didntWork, ...s.discoveries, ...s.hypotheses, ...s.questions, ...s.improvements]
    for (const line of all) expect(text).toContain(line)
    expect(s.skillMentions.map((m) => m.skillId)).toContain('bt-fh')
  })
  it('only records objective outcomes with a clear signal', () => {
    const s = structureLocally('My bottom turn felt solid today.', seed().skills, sampleObjectives)
    expect(s.objectiveOutcomes).toEqual([expect.objectContaining({ objectiveId: 'obj_sample_bt', outcome: 'worked' })])
    const none = structureLocally('Surfed for an hour.', seed().skills, sampleObjectives)
    expect(none.objectiveOutcomes).toEqual([])
  })
})

describe('evolution', () => {
  const outcome = (id: string, date: string, o: 'worked' | 'didnt') =>
    sampleSession(id, date, 'x', structured({ objectiveOutcomes: [{ objectiveId: 'obj_sample_bt', outcome: o, evidence: 'e' }] }))
  it('suggests advancing after three sessions that worked', () => {
    const sessions = [outcome('a', '2026-05-01', 'worked'), outcome('b', '2026-05-02', 'worked'), outcome('c', '2026-05-03', 'worked')]
    const s = computeSuggestions({ objectives: sampleObjectives, sessions, skills: skillsWith({ 'bt-fh': 'executing' }) })
    const adv = s.find((x) => x.kind === 'advance_objective')!
    expect(adv.toState).toBe('consistent')
    expect(adv.evidence).toHaveLength(3)
  })
  it('suggests rethinking and names a weak prerequisite', () => {
    const sessions = [outcome('a', '2026-05-01', 'didnt'), outcome('b', '2026-05-02', 'didnt')]
    const s = computeSuggestions({ objectives: sampleObjectives, sessions, skills: skillsWith({ 'bt-fh': 'attempting', 'ce-compress': 'understood' }) })
    const r = s.find((x) => x.kind === 'rethink_objective')!
    expect(r.detail).toMatch(/Compression/)
  })
  it('respects dismissals', () => {
    const sessions = [outcome('a', '2026-05-01', 'didnt'), outcome('b', '2026-05-02', 'didnt')]
    const first = computeSuggestions({ objectives: sampleObjectives, sessions, skills: skillsWith() })
    const again = computeSuggestions({ objectives: sampleObjectives, sessions, skills: skillsWith(), dismissed: first.map((x) => x.key) })
    expect(again).toHaveLength(0)
  })
  it('steps states in order', () => {
    expect(nextState('unassessed')).toBe('attempting')
    expect(nextState('executing')).toBe('consistent')
    expect(nextState('automatic')).toBe('automatic')
  })
})

describe('local coach', () => {
  const data = {
    sources: sampleSources,
    items: sampleItems,
    skills: skillsWith(),
    objectives: sampleObjectives,
    sessions: [] as Session[],
    profile: { homeBreaks: [], boards: [] },
  }
  it('detects intents from the brief', () => {
    expect(detectIntent('What should I work on today?')).toBe('today')
    expect(detectIntent('What has Alex previously told me about my cutback?')).toBe('coach_said')
    expect(detectIntent('What is my most important technical bottleneck?')).toBe('bottleneck')
    expect(detectIntent('Which correction would have the greatest downstream impact?')).toBe('bottleneck')
    expect(detectIntent('Am I implementing the advice I received?')).toBe('implementing')
    expect(detectIntent('What should I look for in my next video?')).toBe('next_video')
    expect(detectIntent('What has changed over the last five sessions?')).toBe('changed')
    expect(detectIntent('What should I discuss with my surf coach next time?')).toBe('discuss_with_coach')
    expect(detectIntent('foam rebound')).toBe('search')
  })
  it('quotes a coach on topic, with citations, and separates second-hand items', () => {
    const a = answerLocally('What has Alex told me about my bottom turn?', data)
    expect(a.known.some((k) => k.text.includes('“Bend at the knees'))).toBe(true)
    expect(a.known.every((k) => k.refs.length > 0)).toBe(true)
    expect(a.inferred.join(' ')).toMatch(/recollection/)
    expect(a.gaps.join(' ')).toMatch(/Video only/)
  })
  it('says plainly when a coach said nothing on a topic', () => {
    const a = answerLocally('What has Alex told me about aerials?', data)
    expect(a.answer).toMatch(/nothing from Alex Example about aerial/i)
  })
  it('builds suggested questions from data, not hard-coded names', () => {
    expect(suggestedQuestions(data).join(' ')).toMatch(/What has Alex told me/)
  })
})

describe('search', () => {
  it('finds items through synonyms', () => {
    const idx = new SearchIndex(buildCorpus({ sources: sampleSources, items: sampleItems, sessions: [], objectives: sampleObjectives, skills: seed().skills }))
    const hits = idx.search('roundhouse')
    expect(hits[0].doc.text).toMatch(/cutbacks/i)
  })
})

describe('backup', () => {
  it('round-trips and strips the access token', () => {
    const meta = { ...seed().meta, settings: { ...seed().meta.settings, accessToken: 'secret' } }
    const b = makeBackup({ sources: sampleSources, items: sampleItems, meta: [meta] })
    const text = JSON.stringify(b)
    expect(text).not.toContain('secret')
    const parsed = parseBackup(text)
    expect(parsed.ok).toBe(true)
    if (parsed.ok) expect(parsed.backup.collections.items).toHaveLength(sampleItems.length)
  })
  it('rejects foreign files and skips invalid rows with a warning', () => {
    expect(parseBackup('{"hello":1}').ok).toBe(false)
    expect(parseBackup('not json').ok).toBe(false)
    const bad = JSON.stringify({ format: 'surflab-backup', version: 1, collections: { items: [{ id: 'x' }], bogus: [] } })
    const r = parseBackup(bad)
    expect(r.ok && r.warnings.length).toBe(2)
  })
  it('merges by newest updatedAt', () => {
    const a = { id: '1', createdAt: NOW, updatedAt: '2026-01-01' }
    const b = { id: '1', createdAt: NOW, updatedAt: '2026-02-01' }
    expect(planMerge([a], [b]).updated).toBe(1)
    expect(planMerge([b], [a]).unchanged).toBe(1)
    expect(planMerge([], [a]).added).toBe(1)
  })
})

describe('surf-analyzer import', () => {
  it('imports as unreviewed AI evidence with a caution', () => {
    const r = importAnalyzerJson(
      { ride_summary: 'Trim only.', priority_fixes: [{ rank: 1, fix: 'Knees lock straight during trim', cue: 'Always a bend' }], whats_working: ['Eye line'] },
      { fileName: 'analysis.json', skills: seed().skills, now: NOW },
    )
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.value.source.authorRole).toBe('ai')
    expect(r.value.items.every((i) => i.evidence === 'ai' && i.review === 'unreviewed')).toBe(true)
    expect(r.value.source.missingNote).toMatch(/Confirm the clip shows you/)
  })
  it('rejects other JSON', () => {
    expect(importAnalyzerJson({ foo: 1 }, { fileName: 'x.json', skills: [], now: NOW }).ok).toBe(false)
  })
})

describe('pack check', () => {
  it('passes the fictional sample and catches fake quotes, upgraded evidence and private details', async () => {
    const { checkPack } = await import('./packCheck')
    const skills = new Set(seed().skills.map((s) => s.id))
    const ok = makeBackup({ sources: sampleSources, items: sampleItems, objectives: sampleObjectives }, { kind: 'pack', now: NOW })
    expect(checkPack(ok, skills).errors).toEqual([])
    const bad = makeBackup(
      {
        sources: [{ ...sampleSources[0], authorRole: 'self', originalText: sampleSources[0].originalText + '\nCall me on +351 912 345 678 or see https://example.com/v' }],
        items: [{ ...sampleItems[0], text: 'Stay low always.', verbatim: true }],
        objectives: [],
      },
      { kind: 'pack', now: NOW },
    )
    const errs = checkPack(bad, skills).errors.join('\n')
    expect(errs).toMatch(/not found word for word/)
    expect(errs).toMatch(/coach evidence from a self source/)
    expect(errs).toMatch(/contains a link/)
    expect(errs).toMatch(/phone number/)
  })
})
