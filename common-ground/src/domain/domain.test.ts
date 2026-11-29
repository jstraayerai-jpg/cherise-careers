import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildBackup, normaliseBackup, parseBackup } from './backup'
import { buildHandbook, handbookMarkdown, ownerDisplay } from './handbook'
import { buildPackFromAgreement, MODULES, parsePack, titleCase } from './pack'
import { parseDateLine, parseResponsibilityAgreement, slugify } from './parseResponsibilityAgreement'
import { composeResponsibilityWording, COORDINATION_MODELS, fieldsFor, pruneForModel } from './responsibility'
import { buildSamplePack, SAMPLE_AGREEMENT_TEXT } from './sample'
import { composeScheduleWording, describeDays } from './schedule'
import { describeStatus, moduleProgress, progressSentence, topicStatus, versionsByTopic } from './status'
import type { AgreementVersion, Approval, HouseholdData, Member, Topic, VersionStatus } from './types'

// --- fixtures ---------------------------------------------------------------

const alex: Member = { user_id: 'u-alex', display_name: 'Alex', email: 'alex@example.test', source_label: 'You', joined_at: '2026-03-01T10:00:00Z' }
const sam: Member = { user_id: 'u-sam', display_name: 'Sam', email: 'sam@example.test', source_label: 'Sam', joined_at: '2026-03-02T10:00:00Z' }
const members = [alex, sam]

function approval(version: string, who: Member, revision = 1): Approval {
  return { id: `a-${version}-${who.user_id}`, version_id: version, user_id: who.user_id, approver_name: who.display_name, revision, approved_at: '2026-03-05T09:00:00Z' }
}

function version(topic: string, no: number, status: VersionStatus, wording: string, extra: Partial<AgreementVersion> = {}): AgreementVersion {
  const id = `v-${topic}-${no}`
  return {
    id, household_id: 'h', topic_id: topic, version_no: no, status, wording, details: {}, additional_details: '', revision: 1,
    based_on_version_id: null, created_by: alex.user_id, created_at: '2026-03-04T09:00:00Z', updated_by: alex.user_id,
    updated_at: '2026-03-04T09:00:00Z', status_by: null, status_at: null, status_note: '',
    activated_at: status === 'active' || status === 'superseded' ? '2026-03-05T09:00:00Z' : null,
    superseded_at: status === 'superseded' ? '2026-04-01T09:00:00Z' : null,
    approvals: status === 'active' || status === 'superseded' ? [approval(id, alex), approval(id, sam)] : [],
    ...extra,
  }
}

/** A household built from the sample pack, with ids derived from keys. */
function household(versions: (topicId: (key: string) => string) => AgreementVersion[]): HouseholdData {
  const pack = buildSamplePack()
  const topicId = (key: string) => `t-${key}`
  return {
    household: { id: 'h', name: 'The Rivers family', member_labels: ['You', 'Sam'], created_at: '2026-03-01T10:00:00Z', deletion_requested_at: null, deletion_requested_by: null },
    members,
    documents: pack.documents.map((d) => ({ id: `d-${d.key}`, household_id: 'h', key: d.key, kind: d.kind, title: d.title, document_date: d.documentDate ?? null, authority: d.authority, body: d.body, imported_at: '2026-03-01T10:05:00Z' })),
    areas: pack.responsibilityAreas.map((a) => ({ id: `ar-${a.key}`, household_id: 'h', source_document_id: `d-${a.documentKey}`, key: a.key, category: a.category, position: a.position, name: a.name, description: a.description, owner_label: a.ownerLabel, owner_kind: a.ownerKind })),
    modules: pack.modules.map((m) => ({ id: `m-${m.key}`, household_id: 'h', ...m })),
    topics: pack.topics.map((t) => ({
      id: topicId(t.key), household_id: 'h', module_id: `m-${t.moduleKey}`, key: t.key, position: t.position, group_label: t.groupLabel,
      title: t.title, purpose: t.purpose, proposed_wording: t.proposedWording, scenario: t.scenario, decision_type: t.decisionType,
      questions: t.questions, responsibility_area_id: t.responsibilityAreaKey ? `ar-${t.responsibilityAreaKey}` : null,
      source_document_id: t.documentKey ? `d-${t.documentKey}` : null,
    })),
    versions: versions(topicId),
    actions: [{ id: 'ac1', household_id: 'h', topic_id: null, title: 'Put a shoe rack by the door', assignee: sam.user_id, due_on: '2026-12-20', status: 'open', notes: '', created_by: alex.user_id, created_at: '2026-03-06T09:00:00Z', done_at: null }],
    photos: [{ id: 'p1', household_id: 'h', topic_id: 't-standard-kitchen-reset', storage_path: 'h/p1.jpg', caption: 'Counters clear', uploaded_by: alex.user_id, created_at: '2026-03-06T10:00:00Z' }],
    reviews: [{ id: 'r1', household_id: 'h', scheduled_for: '2027-01-10', held_on: null, notes: 'First look back', created_by: sam.user_id, created_at: '2026-03-06T11:00:00Z' }],
  }
}

// --- the responsibility agreement -------------------------------------------

describe('reading the Household Responsibility Agreement', () => {
  const parsed = parseResponsibilityAgreement(SAMPLE_AGREEMENT_TEXT)

  it('reads title, date, categories and every area in order', () => {
    expect(parsed.title).toBe('HOUSEHOLD RESPONSIBILITY AGREEMENT')
    expect(parsed.documentDate).toBe('2026-03-14')
    expect(parsed.categories).toEqual(['HOME & GARDEN', 'KITCHEN & FOOD', 'CLEANING', 'ROBIN — DAILY CARE'])
    expect(parsed.areas.map((a) => a.position)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
    expect(parsed.warnings).toEqual([])
  })

  it('keeps names, owners and descriptions exactly as written', () => {
    expect(parsed.areas[0]).toMatchObject({ category: 'HOME & GARDEN', name: 'Garden and lawn', ownerLabel: 'You', ownerKind: 'member', description: 'Mowing, weeds and watering' })
    expect(parsed.areas.find((a) => a.name === 'Dishwasher')).toMatchObject({ ownerLabel: 'Sam', ownerKind: 'member' })
    expect(parsed.areas.find((a) => a.name === 'Floors and surfaces')).toMatchObject({ ownerLabel: 'Outsource', ownerKind: 'outsource' })
    expect(parsed.areas.find((a) => a.name === 'Bedtime')).toMatchObject({ ownerLabel: 'Discuss', ownerKind: 'discuss', category: 'ROBIN — DAILY CARE' })
  })

  it('counts each kind of owner and finds the two people named', () => {
    expect(parsed.counts).toEqual({ member: 3, joint: 5, outsource: 1, discuss: 2 })
    expect(parsed.memberLabels).toEqual(['You', 'Sam'])
  })

  it('does not depend on indentation or line endings', () => {
    const flattened = SAMPLE_AGREEMENT_TEXT.replace(/^ +/gm, '').replace(/\n/g, '\r\n')
    expect(parseResponsibilityAgreement(flattened).areas).toEqual(parsed.areas)
  })

  it('treats a long phrase after a colon as description, not as an owner', () => {
    const text = 'AGREEMENT\n\nHOME\nBins: Joint\n  Note: put them out the night before collection\n'
    const result = parseResponsibilityAgreement(text)
    expect(result.areas).toHaveLength(1)
    expect(result.areas[0]!.description).toBe('Note: put them out the night before collection')
  })

  it('gives areas with the same name distinct keys and warns about three named people', () => {
    const text = 'A\n\nONE\nLaundry: You\nLaundry: Sam\nIroning: Samm\n'
    const result = parseResponsibilityAgreement(text)
    expect(result.areas.map((a) => a.key)).toEqual(['area-laundry', 'area-laundry-2', 'area-ironing'])
    expect(result.warnings.join(' ')).toContain('More than two people')
  })

  it('reads dates written either way round', () => {
    expect(parseDateLine('29 November 2026')).toBe('2026-11-29')
    expect(parseDateLine('November 29, 2026')).toBe('2026-11-29')
    expect(parseDateLine('PROPERTY & EXTERIOR')).toBeNull()
    expect(slugify('Robin’s meals & snacks')).toBe('robins-meals-snacks')
    expect(titleCase('ROBIN — DAILY CARE')).toBe('Robin — Daily Care')
  })

  // The family's own document is never committed (see source-material/README.md).
  // When it is present on this machine, check it against the figures in the brief.
  const realPath = 'source-material/01-responsibility-agreement.md'
  it.skipIf(!existsSync(realPath))('the real agreement has 49 areas, 26 of them joint', () => {
    const text = readFileSync(realPath, 'utf8')
    const real = parseResponsibilityAgreement(text)
    expect(real.areas).toHaveLength(49)
    expect(real.counts.joint).toBe(26)
    expect(real.counts.member + real.counts.joint + real.counts.outsource + real.counts.discuss).toBe(49)
    expect(real.categories).toHaveLength(7)
    expect(real.memberLabels).toHaveLength(2)
    expect(real.documentDate).toBe('2026-11-29')
    expect(real.warnings).toEqual([])
    expect(real.areas.every((a) => a.description.length > 0)).toBe(true)

    const pack = parsePack(buildPackFromAgreement(text, real))
    expect(pack.documents[0]!.body).toBe(text)
    expect(pack.topics.filter((t) => t.moduleKey === 'joint-protocols')).toHaveLength(26)
    expect(pack.topics.filter((t) => t.moduleKey === 'parenting-time')).toHaveLength(real.counts.discuss)
    expect(new Set(pack.topics.map((t) => t.key)).size).toBe(pack.topics.length)
  })
})

describe('content packs', () => {
  const pack = buildPackFromAgreement(SAMPLE_AGREEMENT_TEXT)

  it('stores the document verbatim and marks it authoritative', () => {
    expect(pack.documents).toEqual([
      expect.objectContaining({ kind: 'responsibility_agreement', authority: 'authoritative', body: SAMPLE_AGREEMENT_TEXT, documentDate: '2026-03-14', title: 'Household Responsibility Agreement' }),
    ])
  })

  it('creates the seven modules, a protocol per joint area and a conversation per area to discuss', () => {
    expect(pack.modules.map((m) => m.title)).toEqual(MODULES.map((m) => m.title))
    const protocols = pack.topics.filter((t) => t.moduleKey === 'joint-protocols')
    expect(protocols.map((t) => t.title)).toEqual(['Outdoor areas', 'House repairs', 'Meal planning', 'Grocery shopping', 'Evening reset'])
    expect(protocols.every((t) => t.decisionType === 'responsibility' && t.proposedWording === '' && t.responsibilityAreaKey)).toBe(true)
    expect(pack.topics.filter((t) => t.moduleKey === 'parenting-time').map((t) => t.title)).toEqual(['Bedtime', 'Weekend childcare'])
    // Areas with a single owner or outsourced are already decided: no topic.
    expect(pack.topics.some((t) => t.title === 'Dishwasher' || t.title === 'Floors and surfaces')).toBe(false)
  })

  it('validates supplied packs and fills in standard modules', () => {
    const supplied = parsePack({
      format: 'common-ground-pack', version: 1,
      topics: [{ key: 'x', moduleKey: 'communication', position: 1, title: 'Repair after an argument', decisionType: 'rule' }],
    })
    expect(supplied.modules.map((m) => m.key)).toEqual(['communication'])
    expect(() => parsePack({ format: 'common-ground-pack', version: 1, topics: [{ key: 'x', moduleKey: 'nowhere', position: 1, title: 'T', decisionType: 'rule' }] })).toThrow(/unknown module/)
    expect(() => parsePack({ format: 'something-else', version: 1 })).toThrow()
  })
})

// --- decision states ----------------------------------------------------------

describe('where a topic stands', () => {
  it('follows the open proposal until there is an agreement in force', () => {
    expect(topicStatus([]).state).toBe('not_started')
    expect(topicStatus([version('t', 1, 'draft', 'x')]).state).toBe('in_discussion')
    expect(topicStatus([version('t', 1, 'deferred', 'x')]).state).toBe('deferred')
    expect(topicStatus([version('t', 1, 'declined', 'x')]).state).toBe('declined')
    expect(topicStatus([version('t', 1, 'active', 'x')]).state).toBe('agreed')
  })

  it('an amendment, in any state, never changes that the topic is agreed', () => {
    for (const status of ['draft', 'deferred', 'declined'] as const) {
      const result = topicStatus([version('t', 1, 'superseded', 'old'), version('t', 2, 'active', 'current'), version('t', 3, status, 'proposed')])
      expect(result.state).toBe('agreed')
      expect(result.active!.wording).toBe('current')
      expect(result.amendment).toBe(true)
      expect(result.history.map((v) => v.wording)).toEqual(['old'])
    }
  })

  it('describes approvals from the reader’s side without implying agreement', () => {
    const draft = version('t', 1, 'draft', 'x')
    expect(describeStatus(topicStatus([draft]), alex.user_id, members)).toBe('In discussion')
    const mine = { ...draft, approvals: [approval(draft.id, alex)] }
    expect(describeStatus(topicStatus([mine]), alex.user_id, members)).toBe('You’ve approved · waiting for Sam')
    expect(describeStatus(topicStatus([mine]), sam.user_id, members)).toBe('Alex has approved · waiting for you')
    // An approval of an earlier revision does not count.
    const stale = { ...draft, revision: 2, approvals: [approval(draft.id, alex, 1)] }
    expect(describeStatus(topicStatus([stale]), sam.user_id, members)).toBe('In discussion')
  })

  it('summarises a module in words', () => {
    const topics = ['a', 'b', 'c', 'd'].map((id) => ({ id }) as Topic)
    const byTopic = versionsByTopic([version('a', 1, 'active', 'x'), version('b', 1, 'draft', 'x'), version('c', 1, 'deferred', 'x')])
    const progress = moduleProgress(topics, byTopic)
    expect(progress).toEqual({ total: 4, agreed: 1, inDiscussion: 1, deferred: 1, declined: 0, notStarted: 1 })
    expect(progressSentence(progress)).toBe('1 of 4 agreed · 1 in discussion · 1 set aside')
  })
})

// --- builders -----------------------------------------------------------------

describe('responsibility builder', () => {
  const nameOf = (id: string) => members.find((m) => m.user_id === id)?.display_name ?? '?'

  it('asks only for what each coordination model needs', () => {
    expect(COORDINATION_MODELS.map((m) => m.key)).toEqual(['divide', 'alternate', 'collaborate', 'lead_support', 'shared_standard'])
    expect(fieldsFor('lead_support').core.map((f) => f.key)).toEqual(['lead', 'division'])
    expect(fieldsFor('shared_standard').core.map((f) => f.key)).toEqual(['definitionOfDone', 'trigger'])
    // A shared standard has no lead, no frequency and no backup.
    const standard = [...fieldsFor('shared_standard').core, ...fieldsFor('shared_standard').more].map((f) => f.key)
    expect(standard).not.toContain('lead')
    expect(standard).not.toContain('frequency')
    expect(fieldsFor(undefined)).toEqual({ core: [], more: [] })
    for (const model of COORDINATION_MODELS) {
      const all = [...fieldsFor(model.key).core, ...fieldsFor(model.key).more].map((f) => f.key)
      expect(new Set(all).size).toBe(all.length)
    }
  })

  it('drops inputs left over from a different model', () => {
    const pruned = pruneForModel({ model: 'shared_standard', lead: alex.user_id, support: sam.user_id, frequency: 'Weekly', definitionOfDone: 'Clear counters', division: '  ' })
    expect(pruned).toEqual({ model: 'shared_standard', definitionOfDone: 'Clear counters' })
  })

  it('writes plain wording from the chosen arrangement', () => {
    expect(composeResponsibilityWording(undefined, nameOf)).toBe('')
    expect(composeResponsibilityWording({ model: 'alternate', division: 'Week by week', frequency: 'Weekly', backup: 'Swap by message' }, nameOf)).toBe(
      'We take turns.\nHow we take turns: Week by week\nHow often: Weekly\nBackup arrangement: Swap by message',
    )
    expect(composeResponsibilityWording({ model: 'lead_support', lead: sam.user_id, support: alex.user_id, division: 'Alex books when asked' }, nameOf)).toBe(
      'Sam leads and Alex supports.\nWhat support looks like: Alex books when asked',
    )
  })
})

describe('schedule blocks', () => {
  it('describes days compactly', () => {
    expect(describeDays([0, 1, 2, 3, 4])).toBe('Mon–Fri')
    expect(describeDays([5, 6])).toBe('Sat, Sun')
    expect(describeDays([6, 0, 1, 2, 4])).toBe('Mon–Wed, Fri, Sun')
    expect(describeDays([0, 1, 2, 3, 4, 5, 6])).toBe('Every day')
  })

  it('writes one line per complete block and ignores unfinished ones', () => {
    const wording = composeScheduleWording(
      [
        { id: '1', days: [0, 1, 2], start: '06:30', end: '08:30', who: alex.user_id, kind: 'parenting', label: 'Before nursery' },
        { id: '2', days: [5], start: '09:00', end: '12:00', who: 'both', kind: 'family', label: '' },
        { id: '3', days: [], start: '', end: '', who: '', kind: 'personal', label: '' },
      ],
      (id) => members.find((m) => m.user_id === id)!.display_name,
    )
    expect(wording).toBe('Mon–Wed 06:30–08:30: Alex · Parenting time (Before nursery)\nSat 09:00–12:00: Both of us · Family time')
  })
})

// --- handbook and exports ---------------------------------------------------------

describe('the family handbook', () => {
  const data = household((t) => [
    version(t('principle-communicate-dont-accumulate'), 1, 'superseded', 'We talk early.'),
    version(t('principle-communicate-dont-accumulate'), 2, 'active', 'We talk early, and kindly.', { additional_details: 'Even about small things.' }),
    version(t('principle-communicate-dont-accumulate'), 3, 'draft', 'SECRET AMENDMENT TEXT'),
    version(t('protocol-meal-planning'), 1, 'active', 'We take turns.', { details: { responsibility: { model: 'alternate', division: 'Week by week' } } }),
    version(t('rule-shoes-off'), 1, 'declined', 'SECRET DECLINED TEXT', { status_note: 'Not for visitors' }),
    version(t('rule-taking-a-pause'), 1, 'deferred', 'SECRET DEFERRED TEXT', { status_note: 'After the holidays' }),
    version(t('infra-shared-calendar'), 1, 'draft', 'SECRET DRAFT TEXT'),
    version(t('standard-kitchen-reset'), 1, 'active', 'Like the photographs.', { details: { photoIds: ['p1'] } }),
    version(t('schedule-weekday-mornings'), 1, 'active', 'Alex does early mornings.', {
      details: { blocks: [{ id: 'b', days: [0, 1], start: '06:30', end: '08:30', who: alex.user_id, kind: 'parenting', label: '' }], answers: { handover: '08:30' } },
    }),
  ])
  const markdown = handbookMarkdown(data, new Date('2026-12-01T12:00:00Z'))

  it('puts only agreements in force into the chapters', () => {
    const handbook = buildHandbook(data)
    const titles = Object.fromEntries(handbook.sections.map((s) => [s.heading, s.entries.map((e) => e.topic.title)]))
    expect(titles).toEqual({
      'Guiding principles': ['Communicate, Don’t Accumulate'],
      'Operating protocols': ['Meal planning'],
      'Parenting arrangements': ['Weekday mornings'],
      'House rules': [],
      'House standards': ['Kitchen at the evening reset'],
      'Communication and boundaries': [],
      'Infrastructure decisions': [],
      'Implementation plans': [],
    })
    expect(handbook.sections[0]!.entries[0]!.amendmentOpen).toBe(true)
    expect(handbook.unresolved.declined.map((i) => i.topic.title)).toEqual(['Shoes off at the door'])
    expect(handbook.unresolved.deferred.map((i) => i.topic.title)).toEqual(['Taking a pause'])
    expect(handbook.unresolved.inDiscussion.map((i) => i.topic.title)).toEqual(['Shared calendar'])
    const accounted = handbook.sections.flatMap((s) => s.entries).length + Object.values(handbook.unresolved).flat().length
    expect(accounted).toBe(data.topics.length)
  })

  it('never exports draft, amendment, deferred or declined wording', () => {
    expect(markdown).not.toMatch(/SECRET/)
    expect(markdown).toContain('> We talk early, and kindly.')
    expect(markdown).not.toContain('> We talk early.\n')
    expect(markdown).toContain('A change to this agreement is being discussed')
  })

  it('includes the authoritative allocation with today’s names beside the document’s words', () => {
    expect(markdown).toContain('From the Household Responsibility Agreement, dated 14 March 2026. This allocation is authoritative.')
    expect(markdown).toContain('In the original document “You” is Alex.')
    expect(markdown).toContain('| Garden and lawn | Alex (“You”) | Mowing, weeds and watering |')
    expect(markdown).toContain('| Dishwasher | Sam | Load, run and empty |')
    expect(markdown).toContain('| Meal planning | Joint | Decide what meals are being prepared |')
    expect(markdown).toContain('| Floors and surfaces | Outsource | Vacuuming, mopping and dusting |')
    expect(markdown.match(/^\| .* \| .* \| .* \|$/gm)!.length).toBe(data.areas.length + 4 * 2 /* a header and a rule per category */)
    expect(ownerDisplay(data.areas[0]!, [])).toBe('You')
  })

  it('carries structured details, approvals, actions and the unresolved list', () => {
    expect(markdown).toContain('- **How we share it:** Alternate')
    expect(markdown).toContain('- **How we take turns:** Week by week')
    expect(markdown).toContain('- **Schedule:** Mon, Tue 06:30–08:30: Alex · Parenting time')
    expect(markdown).toContain('- **What time does the morning hand over?:** 08:30')
    expect(markdown).toContain('- **Reference photograph:** Counters clear')
    expect(markdown).toContain('**Additional details**\n\nEven about small things.')
    expect(markdown).toContain('_Approved by Alex on 5 March 2026 and Sam on 5 March 2026 · version 2_')
    expect(markdown).toContain('- [ ] Put a shoe rack by the door — Sam · by 20 December 2026')
    const notAgreed = markdown.slice(markdown.indexOf('## Not agreed'))
    expect(notAgreed).toContain('### Declined\n\n- House rules and photographic standards: Shoes off at the door (Not for visitors)')
    expect(notAgreed).toContain('### Set aside for later\n\n- Communication and boundaries: Taking a pause (After the holidays)')
    expect(notAgreed).toContain('### In discussion\n\n- Household infrastructure: Shared calendar')
    expect(notAgreed).toContain('- Joint responsibility protocols: Grocery shopping')
  })

  it('a backup holds everything, drafts included, and survives a round trip through JSON', () => {
    const backup = buildBackup(data, new Map([['p1', { mimeType: 'image/jpeg', dataBase64: 'AAAA' }]]), new Date('2026-12-01T12:00:00Z'))
    const reread = parseBackup(JSON.parse(JSON.stringify(backup)))
    expect(reread).toEqual(backup)
    expect(backup.versions).toHaveLength(data.versions.length)
    expect(backup.versions.find((v) => v.wording === 'SECRET AMENDMENT TEXT')).toMatchObject({ status: 'draft', basedOnVersionNo: null, versionNo: 3 })
    expect(backup.responsibilityAreas).toHaveLength(data.areas.length)
    expect(backup.topics).toHaveLength(data.topics.length)
    expect(backup.documents[0]!.body).toBe(SAMPLE_AGREEMENT_TEXT)
    expect(backup.photos[0]).toMatchObject({ id: 'p1', topicKey: 'standard-kitchen-reset', dataBase64: 'AAAA' })
    expect(JSON.stringify(normaliseBackup(backup))).not.toContain('u-alex')
    expect(() => parseBackup({ format: 'nope' })).toThrow()
  })
})
