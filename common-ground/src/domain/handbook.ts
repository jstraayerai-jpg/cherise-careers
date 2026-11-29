import { COORDINATION_MODELS, fieldsFor, pruneForModel } from './responsibility'
import { describeBlock, isCompleteBlock } from './schedule'
import { topicStatus, versionsByTopic } from './status'
import type {
  AgreementVersion,
  HouseholdData,
  ImplementationAction,
  Member,
  Module,
  ResponsibilityArea,
  Topic,
} from './types'

// The handbook is the "Live" view of the household: the authoritative
// responsibility allocation plus every agreement both people have approved.
// Draft wording never appears here. Unapproved topics are listed by title
// only, clearly apart from what is in force.

export interface HandbookEntry {
  topic: Topic
  module: Module
  version: AgreementVersion
  /** A change to this agreement is being discussed (its wording is not shown). */
  amendmentOpen: boolean
}

export interface HandbookSection {
  key: string
  heading: string
  entries: HandbookEntry[]
}

export interface UnresolvedItem {
  topic: Topic
  module: Module
  version: AgreementVersion | null
}

export interface Handbook {
  sections: HandbookSection[]
  unresolved: {
    inDiscussion: UnresolvedItem[]
    deferred: UnresolvedItem[]
    declined: UnresolvedItem[]
    notStarted: UnresolvedItem[]
  }
}

const SECTION_HEADINGS: Record<string, string> = {
  principles: 'Guiding principles',
  'joint-protocols': 'Operating protocols',
  'parenting-time': 'Parenting arrangements',
  communication: 'Communication and boundaries',
  infrastructure: 'Infrastructure decisions',
  implementation: 'Implementation plans',
}

export function buildHandbook(data: Pick<HouseholdData, 'modules' | 'topics' | 'versions'>): Handbook {
  const byTopic = versionsByTopic(data.versions)
  const modules = [...data.modules].sort((a, b) => a.position - b.position)
  const sections: HandbookSection[] = []
  const unresolved: Handbook['unresolved'] = { inDiscussion: [], deferred: [], declined: [], notStarted: [] }

  for (const module of modules) {
    const topics = data.topics.filter((t) => t.module_id === module.id).sort((a, b) => a.position - b.position)
    const entries: HandbookEntry[] = []
    for (const topic of topics) {
      const status = topicStatus(byTopic.get(topic.id) ?? [])
      if (status.active) {
        entries.push({ topic, module, version: status.active, amendmentOpen: status.open?.status === 'draft' })
        continue
      }
      const item: UnresolvedItem = { topic, module, version: status.open }
      if (status.state === 'in_discussion') unresolved.inDiscussion.push(item)
      else if (status.state === 'deferred') unresolved.deferred.push(item)
      else if (status.state === 'declined') unresolved.declined.push(item)
      else unresolved.notStarted.push(item)
    }

    if (module.key === 'house-rules') {
      // House rules and house standards are separate chapters of the agreement.
      sections.push({ key: 'house-rules', heading: 'House rules', entries: entries.filter((e) => e.topic.decision_type !== 'photo_standard') })
      sections.push({ key: 'house-standards', heading: 'House standards', entries: entries.filter((e) => e.topic.decision_type === 'photo_standard') })
    } else {
      sections.push({ key: module.key, heading: SECTION_HEADINGS[module.key] ?? module.title, entries })
    }
  }

  return { sections, unresolved }
}

// --- Display helpers shared by the screen, the print view and Markdown ------

export function nameResolver(members: Member[]): (userId: string) => string {
  return (userId) => members.find((m) => m.user_id === userId)?.display_name ?? 'A former member'
}

/** Who an area belongs to, in today's names, keeping the document's own word alongside. */
export function ownerDisplay(area: ResponsibilityArea, members: Member[]): string {
  if (area.owner_kind !== 'member') return area.owner_label
  const member = members.find((m) => m.source_label === area.owner_label)
  if (!member) return area.owner_label
  return member.display_name === area.owner_label ? member.display_name : `${member.display_name} (“${area.owner_label}”)`
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return ''
  const date = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).format(date)
}

/** The structured facts of an agreement as label/value pairs. */
export function detailLines(
  topic: Topic,
  version: AgreementVersion,
  data: Pick<HouseholdData, 'members' | 'photos'>,
  options: { skipWhatTheWordingAlreadySays?: boolean } = {},
): [string, string][] {
  const nameOf = nameResolver(data.members)
  const lines: [string, string][] = []
  const details = version.details ?? {}
  // When the wording was written from the builder, it already states the
  // arrangement line by line; on screen there is no need to say it twice.
  const builderShown = !(options.skipWhatTheWordingAlreadySays && !details.wordingCustom)

  if (builderShown && topic.decision_type === 'responsibility' && details.responsibility?.model) {
    const r = pruneForModel(details.responsibility)
    lines.push(['How we share it', COORDINATION_MODELS.find((m) => m.key === r.model)?.label ?? ''])
    if (r.lead) lines.push(['Lead', nameOf(r.lead)])
    if (r.support) lines.push(['Support', nameOf(r.support)])
    const { core, more } = fieldsFor(r.model)
    for (const spec of [...core, ...more]) {
      if (spec.kind === 'member') continue
      const value = r[spec.key]
      if (value) lines.push([spec.label, value])
    }
  }

  for (const block of builderShown || topic.decision_type !== 'schedule' ? (details.blocks ?? []).filter(isCompleteBlock) : []) {
    lines.push(['Schedule', describeBlock(block, nameOf)])
  }

  for (const question of topic.questions ?? []) {
    const answer = details.answers?.[question.key]
    if (answer === undefined || answer === '' || (Array.isArray(answer) && answer.length === 0)) continue
    const text = typeof answer === 'boolean' ? (answer ? 'Yes' : 'No') : Array.isArray(answer) ? answer.join(', ') : answer
    lines.push([question.label, text])
  }

  const photos = (details.photoIds ?? []).map((id) => data.photos.find((p) => p.id === id)).filter((p) => p !== undefined)
  if (photos.length) {
    const captions = photos.map((p, i) => p.caption.trim() || `Photo ${i + 1}`).join('; ')
    lines.push([photos.length === 1 ? 'Reference photograph' : 'Reference photographs', captions])
  }

  return lines
}

export function approvalLine(version: AgreementVersion): string {
  const parts = [...version.approvals]
    .sort((a, b) => a.approved_at.localeCompare(b.approved_at))
    .map((a) => `${a.approver_name} on ${formatDate(a.approved_at)}`)
  const approved = parts.length ? `Approved by ${parts.join(' and ')}` : 'Approved'
  return `${approved} · version ${version.version_no}`
}

export function groupAreas(areas: ResponsibilityArea[]): { category: string; areas: ResponsibilityArea[] }[] {
  const groups: { category: string; areas: ResponsibilityArea[] }[] = []
  for (const area of [...areas].sort((a, b) => a.position - b.position)) {
    const last = groups[groups.length - 1]
    if (last && last.category === area.category) last.areas.push(area)
    else groups.push({ category: area.category, areas: [area] })
  }
  return groups
}

export function actionLine(action: ImplementationAction, members: Member[]): string {
  const who = action.assignee ? nameResolver(members)(action.assignee) : 'Both of us'
  const due = action.due_on ? ` · by ${formatDate(action.due_on)}` : ''
  return `${action.title} — ${who}${due}`
}

// --- Markdown ---------------------------------------------------------------

function cell(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\n+/g, ' ')
}

function quote(text: string): string {
  return text
    .trim()
    .split('\n')
    .map((line) => `> ${line}`.trimEnd())
    .join('\n')
}

/** The complete master family agreement as Markdown. */
export function handbookMarkdown(data: HouseholdData, generatedAt: Date = new Date()): string {
  const handbook = buildHandbook(data)
  const out: string[] = []
  const names = data.members.map((m) => m.display_name)

  out.push(`# ${data.household.name}: Family Agreement`, '')
  out.push(`Generated on ${formatDate(generatedAt.toISOString())}${names.length ? ` for ${names.join(' and ')}` : ''}.`, '')
  out.push(
    'Everything under an agreement heading below was approved by both of us, separately, in exactly this wording. Topics we have not both approved are listed at the end by title only.',
    '',
  )

  // 1. The authoritative allocation.
  out.push('## Responsibility allocation', '')
  const agreementDoc = data.documents.find((d) => d.kind === 'responsibility_agreement')
  if (data.areas.length === 0) {
    out.push('_The Household Responsibility Agreement has not been imported yet._', '')
  } else {
    const dated = agreementDoc?.document_date ? `, dated ${formatDate(agreementDoc.document_date)}` : ''
    out.push(`From the ${agreementDoc?.title ?? 'Household Responsibility Agreement'}${dated}. This allocation is authoritative.`, '')
    const mapped = data.members.filter((m) => m.source_label && m.source_label !== m.display_name)
    if (mapped.length) {
      out.push(`In the original document ${mapped.map((m) => `“${m.source_label}” is ${m.display_name}`).join(' and ')}.`, '')
    }
    for (const group of groupAreas(data.areas)) {
      out.push(`### ${group.category}`, '', '| Responsibility | Owner | Covers |', '| --- | --- | --- |')
      for (const area of group.areas) {
        out.push(`| ${cell(area.name)} | ${cell(ownerDisplay(area, data.members))} | ${cell(area.description)} |`)
      }
      out.push('')
    }
  }

  // 2. Active agreements, chapter by chapter.
  for (const section of handbook.sections) {
    out.push(`## ${section.heading}`, '')
    if (section.entries.length === 0) {
      out.push('_Nothing agreed yet._', '')
      continue
    }
    for (const entry of section.entries) {
      out.push(`### ${entry.topic.title}`, '', quote(entry.version.wording), '')
      const lines = detailLines(entry.topic, entry.version, data)
      if (lines.length) {
        for (const [label, value] of lines) out.push(`- **${label}:** ${value.replace(/\n+/g, ' ')}`)
        out.push('')
      }
      if (entry.version.additional_details.trim()) {
        out.push('**Additional details**', '', entry.version.additional_details.trim(), '')
      }
      out.push(`_${approvalLine(entry.version)}_`, '')
      if (entry.amendmentOpen) {
        out.push('_A change to this agreement is being discussed. The wording above stays in force until we both approve a change._', '')
      }
    }
  }

  // 3. Implementation actions.
  const openActions = data.actions.filter((a) => a.status === 'open')
  const doneActions = data.actions.filter((a) => a.status === 'done')
  if (openActions.length || doneActions.length) {
    out.push('## Implementation actions', '')
    for (const action of openActions) out.push(`- [ ] ${actionLine(action, data.members)}`)
    for (const action of doneActions) out.push(`- [x] ${actionLine(action, data.members)}`)
    out.push('')
  }

  // 4. Everything that is not an agreement, kept clearly apart.
  const u = handbook.unresolved
  out.push('## Not agreed', '')
  out.push('None of the following is an agreement. Draft wording is deliberately left out.', '')
  const list = (heading: string, items: typeof u.inDiscussion, withNote: boolean) => {
    out.push(`### ${heading}`, '')
    if (items.length === 0) {
      out.push('_None._', '')
      return
    }
    for (const item of items) {
      const note = withNote && item.version?.status_note.trim() ? ` (${item.version.status_note.trim().replace(/\n+/g, ' ')})` : ''
      out.push(`- ${item.module.title}: ${item.topic.title}${note}`)
    }
    out.push('')
  }
  list('Declined', u.declined, true)
  list('Set aside for later', u.deferred, true)
  list('In discussion', u.inDiscussion, false)
  list('Not yet discussed', u.notStarted, false)

  return out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n'
}
