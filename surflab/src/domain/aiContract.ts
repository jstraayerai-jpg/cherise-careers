// The contract between the app and its private AI endpoint. Both sides
// validate against these schemas: the server checks requests and model output,
// the client re-checks responses and the ids they cite.
import { z } from 'zod'

export const AI_TASKS = ['structure', 'extract', 'coach', 'briefing-note'] as const
export type AiTask = (typeof AI_TASKS)[number]

const skillRef = z.object({ id: z.string().max(80), name: z.string().max(120) })
const context = z
  .object({
    location: z.string().max(200).optional(),
    locationType: z.enum(['pool', 'ocean']).optional(),
    direction: z.enum(['left', 'right', 'both']).optional(),
    waveMode: z.string().max(200).optional(),
    board: z.string().max(200).optional(),
    conditions: z.string().max(1000).optional(),
  })
  .optional()

// ---- structure ----
export const StructureRequest = z.object({
  text: z.string().min(1).max(20000),
  date: z.string().max(20).optional(),
  context,
  skills: z.array(skillRef).max(200),
  objectives: z.array(z.object({ id: z.string().max(80), title: z.string().max(300), skillId: z.string().max(80) })).max(50),
  focusObjectiveIds: z.array(z.string().max(80)).max(20).optional(),
})
export type StructureRequest = z.infer<typeof StructureRequest>

const lines = z.array(z.string())
export const StructureResponse = z.object({
  summary: z.string(),
  workedOn: lines,
  happened: lines,
  feltDifferent: lines,
  worked: lines,
  didntWork: lines,
  discoveries: lines,
  questions: lines,
  hypotheses: lines,
  improvements: lines,
  equipment: lines,
  conditions: lines,
  reviewMoments: lines,
  skillMentions: z.array(z.object({ skillId: z.string(), note: z.string(), signal: z.enum(['positive', 'negative', 'neutral']) })),
  objectiveOutcomes: z.array(
    z.object({ objectiveId: z.string(), outcome: z.enum(['worked', 'partly', 'didnt', 'not_tried']), evidence: z.string() }),
  ),
})
export type StructureResponse = z.infer<typeof StructureResponse>

// ---- extract ----
export const ExtractRequest = z.object({
  source: z.object({
    title: z.string().max(300),
    author: z.string().max(200),
    authorRole: z.enum(['coach', 'self', 'ai', 'reference', 'admin']),
    kind: z.string().max(40),
    date: z.string().max(20).optional(),
    text: z.string().min(1).max(60000),
  }),
  skills: z.array(skillRef).max(200),
})
export type ExtractRequest = z.infer<typeof ExtractRequest>

export const ExtractResponse = z.object({
  items: z.array(
    z.object({
      text: z.string(),
      verbatim: z.boolean(),
      evidence: z.enum(['coach', 'self_report', 'ai', 'hypothesis', 'reference']),
      skillIds: z.array(z.string()),
      attributedTo: z.string().nullable(),
    }),
  ),
})
export type ExtractResponse = z.infer<typeof ExtractResponse>

// ---- coach ----
export const CoachRequest = z.object({
  question: z.string().min(1).max(2000),
  records: z
    .array(
      z.object({
        id: z.string().max(120),
        kind: z.string().max(40),
        title: z.string().max(300),
        author: z.string().max(200).optional(),
        date: z.string().max(20).optional(),
        text: z.string().max(4000),
      }),
    )
    .max(40),
  state: z.string().max(12000),
  history: z.array(z.object({ role: z.enum(['me', 'coach']), text: z.string().max(4000) })).max(12),
})
export type CoachRequest = z.infer<typeof CoachRequest>

export const CoachResponse = z.object({
  answer: z.string(),
  known: z.array(z.object({ text: z.string(), refs: z.array(z.string()) })),
  inferred: z.array(z.string()),
  gaps: z.array(z.string()),
})
export type CoachResponse = z.infer<typeof CoachResponse>

// ---- briefing note ----
export const BriefingNoteRequest = z.object({
  objectiveTitle: z.string().max(300),
  cues: z.array(z.string().max(120)).max(3),
  why: z.string().max(1000),
  context: context,
  recentNotes: z.array(z.string().max(1000)).max(10),
  relatedRecords: z.array(z.string().max(1000)).max(10),
})
export type BriefingNoteRequest = z.infer<typeof BriefingNoteRequest>

export const BriefingNoteResponse = z.object({ todayNote: z.string() })
export type BriefingNoteResponse = z.infer<typeof BriefingNoteResponse>

export const REQUEST_SCHEMAS = {
  structure: StructureRequest,
  extract: ExtractRequest,
  coach: CoachRequest,
  'briefing-note': BriefingNoteRequest,
} as const

export interface AiStatus {
  configured: boolean
  provider?: string
  model?: string
  /** True when the endpoint requires the access passphrase. */
  tokenRequired: boolean
  reason?: string
}

export type AiErrorCode =
  | 'ai_not_configured'
  | 'access_token_not_configured'
  | 'unauthorized'
  | 'bad_request'
  | 'refused'
  | 'rate_limited'
  | 'provider_error'
  | 'invalid_output'
  | 'unknown_task'
