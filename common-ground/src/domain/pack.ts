import { z } from 'zod'
import { parseResponsibilityAgreement, slugify, type ParsedAgreement } from './parseResponsibilityAgreement'

// A content pack is how source material enters a household: the verbatim
// documents, the responsibility allocation, and the workshop modules and
// topics. The database imports it with import_content().

const questionSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  help: z.string().optional(),
  kind: z.enum(['short_text', 'long_text', 'single_choice', 'multi_choice', 'yes_no', 'time']),
  options: z.array(z.string()).optional(),
})

export const packSchema = z.object({
  format: z.literal('common-ground-pack'),
  version: z.literal(1),
  documents: z
    .array(
      z.object({
        key: z.string().min(1),
        kind: z.enum(['responsibility_agreement', 'shared_principles', 'workshop', 'transcript', 'product_spec', 'other']),
        title: z.string().min(1),
        documentDate: z.string().nullable().optional(),
        authority: z.enum(['authoritative', 'draft', 'context']),
        body: z.string().min(1),
      }),
    )
    .default([]),
  responsibilityAreas: z
    .array(
      z.object({
        key: z.string().min(1),
        documentKey: z.string().min(1),
        category: z.string(),
        position: z.number().int(),
        name: z.string().min(1),
        description: z.string().default(''),
        ownerLabel: z.string().min(1),
        ownerKind: z.enum(['member', 'joint', 'outsource', 'discuss']),
      }),
    )
    .default([]),
  memberLabels: z.array(z.string()).optional(),
  modules: z
    .array(
      z.object({
        key: z.string().min(1),
        position: z.number().int(),
        title: z.string().min(1),
        summary: z.string().default(''),
      }),
    )
    .default([]),
  topics: z
    .array(
      z.object({
        key: z.string().min(1),
        moduleKey: z.string().min(1),
        position: z.number().int(),
        groupLabel: z.string().default(''),
        title: z.string().min(1),
        purpose: z.string().default(''),
        proposedWording: z.string().default(''),
        scenario: z.string().default(''),
        decisionType: z.enum(['principle', 'responsibility', 'schedule', 'rule', 'photo_standard', 'open_text']),
        questions: z.array(questionSchema).default([]),
        responsibilityAreaKey: z.string().optional(),
        documentKey: z.string().optional(),
      }),
    )
    .default([]),
})

export type ContentPack = z.infer<typeof packSchema>
export type PackTopic = ContentPack['topics'][number]

/** The seven workshop modules, in order. Keys are stable; exports rely on them. */
export const MODULES = [
  {
    key: 'principles',
    position: 1,
    title: 'Shared guiding principles',
    summary: 'The spirit you want your home and your co-parenting to run on.',
  },
  {
    key: 'joint-protocols',
    position: 2,
    title: 'Joint responsibility protocols',
    summary: 'How you will share each responsibility the agreement lists as joint.',
  },
  {
    key: 'parenting-time',
    position: 3,
    title: 'Parenting and personal time',
    summary: 'Who is with your child when, and how each of you gets time of your own.',
  },
  {
    key: 'house-rules',
    position: 4,
    title: 'House rules and photographic standards',
    summary: 'What you expect of the shared spaces, shown rather than argued.',
  },
  {
    key: 'communication',
    position: 5,
    title: 'Communication and boundaries',
    summary: 'How you raise things early, and how either of you takes space.',
  },
  {
    key: 'infrastructure',
    position: 6,
    title: 'Household infrastructure',
    summary: 'The shared tools and systems that keep the household running.',
  },
  {
    key: 'implementation',
    position: 7,
    title: 'Implementation and review',
    summary: 'Putting agreements into practice and coming back to them.',
  },
] as const

export type ModuleKey = (typeof MODULES)[number]['key']

export const RESPONSIBILITY_DOCUMENT_KEY = 'responsibility-agreement'

/** The product's overarching principle, offered as the first topic to approve together. */
export const FOUNDING_PRINCIPLE: PackTopic = {
  key: 'principle-communicate-dont-accumulate',
  moduleKey: 'principles',
  position: 1,
  groupLabel: '',
  title: 'Communicate, Don’t Accumulate',
  purpose:
    'Small things grow heavier the longer they go unsaid. This principle is about saying them early and kindly, so that problems get solved instead of stored.',
  proposedWording:
    'We communicate needs, frustrations and concerns early. We solve problems rather than punish each other. We respect each person’s right to take space and attend to their own needs.',
  scenario: '',
  decisionType: 'principle',
  questions: [],
}

/**
 * Turns the Household Responsibility Agreement into a content pack: the
 * verbatim document, every area exactly as allocated, and one workshop topic
 * for each area the two of you still need to work out (joint areas become
 * protocols, areas marked "Discuss" become parenting-time conversations).
 */
export function buildPackFromAgreement(rawText: string, parsed: ParsedAgreement = parseResponsibilityAgreement(rawText)): ContentPack {
  const topics: PackTopic[] = [FOUNDING_PRINCIPLE]
  let jointPosition = 0
  let discussPosition = 0

  for (const area of parsed.areas) {
    if (area.ownerKind === 'joint') {
      topics.push({
        key: `protocol-${slugify(area.name)}`,
        moduleKey: 'joint-protocols',
        position: ++jointPosition,
        groupLabel: area.category,
        title: area.name,
        purpose:
          'The Household Responsibility Agreement lists this as a joint responsibility. Decide together how you will actually share it.',
        proposedWording: '',
        scenario: '',
        decisionType: 'responsibility',
        questions: [],
        responsibilityAreaKey: area.key,
        documentKey: RESPONSIBILITY_DOCUMENT_KEY,
      })
    } else if (area.ownerKind === 'discuss') {
      topics.push({
        key: `arrangement-${slugify(area.name)}`,
        moduleKey: 'parenting-time',
        position: ++discussPosition,
        groupLabel: area.category,
        title: area.name,
        purpose:
          'The Household Responsibility Agreement leaves this open, to be discussed. Work out an arrangement that gives each of you time you can count on.',
        proposedWording: '',
        scenario: '',
        decisionType: 'schedule',
        questions: [],
        responsibilityAreaKey: area.key,
        documentKey: RESPONSIBILITY_DOCUMENT_KEY,
      })
    }
  }

  return {
    format: 'common-ground-pack',
    version: 1,
    documents: [
      {
        key: RESPONSIBILITY_DOCUMENT_KEY,
        kind: 'responsibility_agreement',
        title: titleCase(parsed.title) || 'Household Responsibility Agreement',
        documentDate: parsed.documentDate,
        authority: 'authoritative',
        body: rawText,
      },
    ],
    responsibilityAreas: parsed.areas.map((area) => ({
      key: area.key,
      documentKey: RESPONSIBILITY_DOCUMENT_KEY,
      category: area.category,
      position: area.position,
      name: area.name,
      description: area.description,
      ownerLabel: area.ownerLabel,
      ownerKind: area.ownerKind,
    })),
    memberLabels: parsed.memberLabels.slice(0, 2),
    modules: MODULES.map((m) => ({ ...m })),
    topics,
  }
}

export function titleCase(text: string): string {
  if (!text || /[a-z]/.test(text)) return text
  return text.toLowerCase().replace(/(^|[\s—–-])([a-z])/g, (_, lead: string, ch: string) => lead + ch.toUpperCase())
}

/** Validates a pack supplied as JSON (for the workshop and principles documents). */
export function parsePack(json: unknown): ContentPack {
  const pack = packSchema.parse(json)
  const moduleKeys = new Set(pack.modules.map((m) => m.key))
  const knownModules = new Set<string>(MODULES.map((m) => m.key))
  const docKeys = new Set(pack.documents.map((d) => d.key))
  const topicKeys = new Set<string>()
  for (const topic of pack.topics) {
    if (topicKeys.has(topic.key)) throw new Error(`Topic key "${topic.key}" appears twice.`)
    topicKeys.add(topic.key)
    if (!moduleKeys.has(topic.moduleKey) && !knownModules.has(topic.moduleKey)) {
      throw new Error(`Topic "${topic.title}" refers to an unknown module "${topic.moduleKey}".`)
    }
  }
  for (const area of pack.responsibilityAreas) {
    if (!docKeys.has(area.documentKey)) {
      throw new Error(`Responsibility area "${area.name}" refers to a document that is not in the pack.`)
    }
  }
  // Topics may point at the standard modules without redefining them.
  const modules = [...pack.modules]
  for (const std of MODULES) {
    if (!moduleKeys.has(std.key) && pack.topics.some((t) => t.moduleKey === std.key)) modules.push({ ...std })
  }
  return { ...pack, modules }
}
