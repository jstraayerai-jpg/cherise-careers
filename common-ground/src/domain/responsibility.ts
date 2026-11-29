import type { CoordinationModel, ResponsibilityDetails } from './types'

export interface ModelOption {
  key: CoordinationModel
  label: string
  blurb: string
}

export const COORDINATION_MODELS: ModelOption[] = [
  { key: 'divide', label: 'Divide', blurb: 'Each of us owns a distinct part.' },
  { key: 'alternate', label: 'Alternate', blurb: 'We take turns on a rhythm we agree.' },
  { key: 'collaborate', label: 'Collaborate', blurb: 'We do it together.' },
  { key: 'lead_support', label: 'Lead and support', blurb: 'One of us leads; the other helps when asked.' },
  { key: 'shared_standard', label: 'Shared standard', blurb: 'Whoever is there keeps to a standard we agree.' },
]

export type ResponsibilityField = Exclude<keyof ResponsibilityDetails, 'model'>

export interface FieldSpec {
  key: ResponsibilityField
  label: string
  help?: string
  kind: 'member' | 'text' | 'long'
  placeholder?: string
}

const FREQUENCY: FieldSpec = { key: 'frequency', label: 'How often', kind: 'text', placeholder: 'Weekly, daily, as needed…' }
const TRIGGER: FieldSpec = { key: 'trigger', label: 'Trigger or deadline', kind: 'text', placeholder: 'By Sunday evening, when the bin is full…' }
const DONE: FieldSpec = { key: 'definitionOfDone', label: 'What “done” means', kind: 'long', placeholder: 'How you both know it is finished.' }
const BACKUP: FieldSpec = { key: 'backup', label: 'Backup arrangement', kind: 'long', placeholder: 'What happens when the usual arrangement is not possible.' }
const NOTES: FieldSpec = { key: 'notes', label: 'Additional notes', kind: 'long' }

/**
 * The inputs each coordination model needs. `core` is shown straight away,
 * `more` sits behind "Add more detail" so a simple agreement stays simple.
 */
export function fieldsFor(model: CoordinationModel | undefined): { core: FieldSpec[]; more: FieldSpec[] } {
  switch (model) {
    case 'divide':
      return {
        core: [{ key: 'division', label: 'Who does which part', kind: 'long', placeholder: 'One of us…; the other…' }, DONE],
        more: [FREQUENCY, TRIGGER, BACKUP, NOTES],
      }
    case 'alternate':
      return {
        core: [{ key: 'division', label: 'How we take turns', kind: 'long', placeholder: 'Week by week, swapping on Sundays…' }, FREQUENCY],
        more: [TRIGGER, DONE, BACKUP, NOTES],
      }
    case 'collaborate':
      return {
        core: [{ key: 'division', label: 'How we do it together', kind: 'long' }, FREQUENCY],
        more: [TRIGGER, DONE, BACKUP, NOTES],
      }
    case 'lead_support':
      return {
        core: [
          { key: 'lead', label: 'Who leads', kind: 'member' },
          { key: 'division', label: 'What support looks like', kind: 'long', placeholder: 'What the lead can ask for, and how.' },
        ],
        more: [FREQUENCY, TRIGGER, DONE, BACKUP, NOTES],
      }
    case 'shared_standard':
      return {
        core: [
          { ...DONE, label: 'The standard we both keep' },
          { ...TRIGGER, label: 'When it applies', placeholder: 'Whoever uses it last, before bed…' },
        ],
        more: [NOTES],
      }
    default:
      return { core: [], more: [] }
  }
}

/** Drops values the chosen model has no use for, so stale inputs never linger in an agreement. */
export function pruneForModel(details: ResponsibilityDetails): ResponsibilityDetails {
  const { core, more } = fieldsFor(details.model)
  const allowed = new Set<string>([...core, ...more].map((f) => f.key))
  const pruned: ResponsibilityDetails = { model: details.model }
  for (const spec of [...core, ...more]) {
    const value = details[spec.key]
    if (typeof value === 'string' && value.trim() !== '') pruned[spec.key] = value
  }
  if (details.model === 'lead_support' && details.support && allowed.has('lead')) pruned.support = details.support
  return pruned
}

const OPENING: Record<CoordinationModel, string> = {
  divide: 'We divide this between us.',
  alternate: 'We take turns.',
  collaborate: 'We do this together.',
  lead_support: 'One of us leads and the other supports.',
  shared_standard: 'We both keep to a shared standard.',
}

/** Plain-language wording generated from the builder, one fact per line. */
export function composeResponsibilityWording(details: ResponsibilityDetails | undefined, nameOf: (userId: string) => string): string {
  if (!details?.model) return ''
  const d = pruneForModel(details)
  const lines: string[] = []

  if (d.model === 'lead_support' && d.lead) {
    const support = d.support ? ` and ${nameOf(d.support)} supports` : ''
    lines.push(`${nameOf(d.lead)} leads${support}.`)
  } else {
    lines.push(OPENING[d.model!])
  }

  const { core, more } = fieldsFor(d.model)
  for (const spec of [...core, ...more]) {
    if (spec.kind === 'member') continue
    const value = d[spec.key]
    if (!value) continue
    lines.push(`${spec.label}: ${value.trim()}`)
  }
  return lines.join('\n')
}

export function modelLabel(model: CoordinationModel | undefined): string {
  return COORDINATION_MODELS.find((m) => m.key === model)?.label ?? ''
}
