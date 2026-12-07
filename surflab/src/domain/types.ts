// SurfLab domain types. Pure data, no I/O.

export type ISODate = string // YYYY-MM-DD
export type ISOTime = string // full ISO timestamp

export interface BaseRecord {
  id: string
  createdAt: ISOTime
  updatedAt: ISOTime
  /** Tombstone so deletions sync across devices. */
  deleted?: boolean
}

/** Whose observation a claim is, and how strong its footing is. */
export type EvidenceKind =
  | 'coach' // a professional coach's observation or instruction
  | 'self_report' // the surfer's own subjective report
  | 'ai' // produced by an AI model
  | 'hypothesis' // unverified idea to test
  | 'visual' // supported by a specific footage moment
  | 'reference' // generic technique knowledge, not about this surfer

export const EVIDENCE_KINDS: EvidenceKind[] = ['coach', 'self_report', 'ai', 'hypothesis', 'visual', 'reference']

export type SourceKind =
  | 'coaching_feedback'
  | 'lesson'
  | 'drill'
  | 'video_analysis'
  | 'ai_analysis'
  | 'personal_note'
  | 'reference_footage'
  | 'equipment'
  | 'conversation'
  | 'other'

export type AuthorRole = 'coach' | 'self' | 'ai' | 'reference' | 'admin'

/** complete: we hold the whole text. excerpt: part of it. pointer: known to exist, content not in SurfLab. */
export type Completeness = 'complete' | 'excerpt' | 'pointer'

export interface Source extends BaseRecord {
  kind: SourceKind
  title: string
  author: string
  authorRole: AuthorRole
  /** Date of the original material, if known. */
  date?: ISODate
  /** Where it came from, in words: "Email, 4 Nov 2018", "Pasted by me". */
  origin: string
  /** Verbatim original text. Never rewritten by the app. */
  originalText: string
  completeness: Completeness
  /** What is missing or where the rest lives (for excerpts and pointers). */
  missingNote?: string
  tags: string[]
}

export type ReviewState = 'unreviewed' | 'confirmed' | 'rejected'
export type ExtractedBy = 'manual' | 'ai' | 'rules' | 'import'

export interface KnowledgeItem extends BaseRecord {
  sourceId: string
  text: string
  evidence: EvidenceKind
  /** True only when `text` is found word for word in the source. */
  verbatim: boolean
  skillIds: string[]
  review: ReviewState
  extractedBy: ExtractedBy
  /** Footage moments that support it (required for visual evidence). */
  momentRefs?: { footageId: string; momentId: string }[]
  /**
   * Whose observation this reports, when recorded second-hand
   * (e.g. my recollection of what a coach said). Never makes it a coach quote.
   */
  attributedTo?: string
  note?: string
}

export type SkillState = 'unassessed' | 'understood' | 'attempting' | 'executing' | 'consistent' | 'automatic'
export const SKILL_STATES: SkillState[] = ['unassessed', 'understood', 'attempting', 'executing', 'consistent', 'automatic']
export const PROGRESSION_STATES: Exclude<SkillState, 'unassessed'>[] = [
  'understood',
  'attempting',
  'executing',
  'consistent',
  'automatic',
]

export type Side = 'forehand' | 'backhand' | 'both'

export interface RecordRef {
  type: 'source' | 'item' | 'session' | 'footage' | 'objective' | 'skill'
  id: string
}

export interface StateChange {
  at: ISOTime
  from: SkillState
  to: SkillState
  reason: string
  evidence: RecordRef[]
  by: 'me' | 'accepted-suggestion'
}

export interface SkillCategory extends BaseRecord {
  name: string
  order: number
  description?: string
}

export interface Skill extends BaseRecord {
  categoryId: string
  name: string
  description?: string
  side: Side
  /** Skills this one builds on. Defines downstream impact. */
  prerequisites: string[]
  /** Words that indicate this skill in free text. */
  keywords: string[]
  state: SkillState
  stateHistory: StateChange[]
  notes?: string
  order: number
}

export type ObjectiveStatus = 'proposed' | 'active' | 'paused' | 'achieved' | 'retired'

export interface Cue {
  text: string
  /** Where the words come from. */
  origin: 'coach' | 'me' | 'ai' | 'reference'
  ref?: RecordRef
}

export interface Objective extends BaseRecord {
  skillId: string
  title: string
  cues: Cue[]
  looksLike: string
  feelsLike: string
  howToJudge: string
  status: ObjectiveStatus
  rationale: string
  refs: RecordRef[]
  /** Manual pin: forces this objective to the top of the briefing. */
  pinned?: boolean
}

export type Outcome = 'worked' | 'partly' | 'didnt' | 'not_tried'

export interface ObjectiveOutcome {
  objectiveId: string
  outcome: Outcome
  evidence: string
}

export interface SkillMention {
  skillId: string
  note: string
  signal: 'positive' | 'negative' | 'neutral'
}

export interface StructuredSession {
  summary: string
  workedOn: string[]
  happened: string[]
  feltDifferent: string[]
  worked: string[]
  didntWork: string[]
  discoveries: string[]
  questions: string[]
  hypotheses: string[]
  improvements: string[]
  equipment: string[]
  conditions: string[]
  reviewMoments: string[]
  skillMentions: SkillMention[]
  objectiveOutcomes: ObjectiveOutcome[]
}

export type LocationType = 'pool' | 'ocean'
export type WaveDirection = 'left' | 'right' | 'both'

export interface SurfContext {
  location?: string
  locationType?: LocationType
  direction?: WaveDirection
  /** Wave mode / configuration name, free text until the park publishes its menu. */
  waveMode?: string
  board?: string
  conditions?: string
}

export interface Session extends BaseRecord, SurfContext {
  date: ISODate
  /** The entry exactly as written or dictated. Immutable once saved. */
  originalText: string
  /** Later additions; the original is never edited. */
  addenda: { at: ISOTime; text: string }[]
  /** Objectives that were in focus (from the briefing). */
  focusObjectiveIds: string[]
  briefingId?: string
  structured?: StructuredSession
  /** "rules" or "ai:<model>" */
  structuredBy?: string
  structuredAt?: ISOTime
  /** The surfer has checked (and possibly corrected) the interpretation. */
  structureReviewed: boolean
}

export interface FootageMoment {
  id: string
  /** Seconds from the start of the clip. */
  t: number
  label: string
  skillId?: string
  objectiveId?: string
  note?: string
  /** Blob key of an extracted still. */
  frameKey?: string
  evidence: 'self_report' | 'coach' | 'ai'
  createdAt: ISOTime
}

export interface Footage extends BaseRecord {
  title: string
  date?: ISODate
  sessionId?: string
  location?: string
  storage: 'device' | 'external'
  fileName?: string
  blobKey?: string
  externalUrl?: string
  durationSec?: number
  moments: FootageMoment[]
  notes?: string
}

export interface Briefing extends BaseRecord {
  objectiveId?: string
  objectiveTitle: string
  skillId?: string
  cues: Cue[]
  looksLike: string
  feelsLike: string
  howToJudge: string
  /** One sentence: why this objective today. */
  why: string
  /** Notes from recent sessions that bear on it. */
  carryOver: string[]
  refs: RecordRef[]
  context: SurfContext
  /** Gaps that weaken this briefing (missing coaching material, no cues...). */
  gaps: string[]
  engine: string
  /** Optional AI note tailored to today's conditions. */
  todayNote?: string
}

export interface CoachAnswer {
  answer: string
  /** Statements backed by records. */
  known: { text: string; refs: RecordRef[] }[]
  /** Reasoning beyond the records. */
  inferred: string[]
  /** What is missing to answer well. */
  gaps: string[]
}

export interface CoachMessage extends BaseRecord {
  role: 'me' | 'coach'
  text: string
  answer?: CoachAnswer
  engine?: string
  /** Citations removed because they did not match a record. */
  droppedRefs?: number
}

export interface Board {
  id: string
  name: string
  length?: string
  volume?: string
  fins?: string
  notes?: string
}

export interface Profile {
  name?: string
  stance?: 'regular' | 'goofy'
  /** An inference the app may show, never treated as the stance itself. */
  stanceHint?: string
  homeBreaks: string[]
  boards: Board[]
  level?: string
}

export interface Settings {
  aiMode: 'auto' | 'offline'
  /** Passphrase for the private AI endpoint. Stored on this device only. */
  accessToken?: string
  dismissedSuggestions: string[]
  /** Device-local sync bookkeeping. */
  lastSyncAt?: ISOTime
  syncCursor?: string
  lastPushAt?: ISOTime
  onboarded?: boolean
}

export interface MetaRecord extends BaseRecord {
  profile: Profile
  settings: Settings
}

export interface Collections {
  sources: Source
  items: KnowledgeItem
  categories: SkillCategory
  skills: Skill
  objectives: Objective
  sessions: Session
  footage: Footage
  briefings: Briefing
  coach: CoachMessage
  meta: MetaRecord
}

export type CollectionName = keyof Collections
export const COLLECTION_NAMES: CollectionName[] = [
  'sources',
  'items',
  'categories',
  'skills',
  'objectives',
  'sessions',
  'footage',
  'briefings',
  'coach',
  'meta',
]

export const SKILL_STATE_LABEL: Record<SkillState, string> = {
  unassessed: 'Not yet assessed',
  understood: 'Understood',
  attempting: 'Attempting',
  executing: 'Executing',
  consistent: 'Consistent',
  automatic: 'Automatic',
}

export const SKILL_STATE_HINT: Record<SkillState, string> = {
  unassessed: 'You have not placed this skill yet.',
  understood: 'You know what good looks like.',
  attempting: 'You are trying it; it rarely comes off.',
  executing: 'It comes off when you set it up deliberately.',
  consistent: 'It comes off most times the wave allows.',
  automatic: 'It happens without thinking, in any section.',
}

export const EVIDENCE_LABEL: Record<EvidenceKind, string> = {
  coach: 'Coach',
  self_report: 'My report',
  ai: 'AI',
  hypothesis: 'Hypothesis',
  visual: 'On video',
  reference: 'Reference',
}

export const OUTCOME_LABEL: Record<Outcome, string> = {
  worked: 'Worked',
  partly: 'Partly',
  didnt: "Didn't work",
  not_tried: 'Not tried',
}
