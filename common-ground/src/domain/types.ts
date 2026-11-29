// Shapes shared by the whole app. Row types mirror the database columns
// (snake_case) so no mapping layer sits between Supabase and the UI.

export type DecisionType =
  | 'principle'
  | 'responsibility'
  | 'schedule'
  | 'rule'
  | 'photo_standard'
  | 'open_text'

export type VersionStatus = 'draft' | 'deferred' | 'declined' | 'active' | 'superseded'
export type OwnerKind = 'member' | 'joint' | 'outsource' | 'discuss'
export type DocumentKind =
  | 'responsibility_agreement'
  | 'shared_principles'
  | 'workshop'
  | 'transcript'
  | 'product_spec'
  | 'other'
export type DocumentAuthority = 'authoritative' | 'draft' | 'context'

export type QuestionKind = 'short_text' | 'long_text' | 'single_choice' | 'multi_choice' | 'yes_no' | 'time'

export interface Question {
  key: string
  label: string
  help?: string
  kind: QuestionKind
  options?: string[]
}

export type AnswerValue = string | string[] | boolean

export type CoordinationModel = 'divide' | 'alternate' | 'collaborate' | 'lead_support' | 'shared_standard'

export interface ResponsibilityDetails {
  model?: CoordinationModel
  lead?: string
  support?: string
  division?: string
  frequency?: string
  trigger?: string
  definitionOfDone?: string
  backup?: string
  notes?: string
}

export type BlockKind = 'parenting' | 'personal' | 'family'

export interface ScheduleBlock {
  id: string
  /** 0 = Monday … 6 = Sunday */
  days: number[]
  start: string
  end: string
  /** A member's user id, or 'both', or 'flexible'. */
  who: string
  kind: BlockKind
  label: string
}

/** Everything structured that belongs to one version of an agreement. */
export interface Details {
  answers?: Record<string, AnswerValue>
  responsibility?: ResponsibilityDetails
  blocks?: ScheduleBlock[]
  photoIds?: string[]
  /** True once someone has hand-edited wording that would otherwise be generated. */
  wordingCustom?: boolean
}

export interface Household {
  id: string
  name: string
  member_labels: string[]
  created_at: string
  deletion_requested_at: string | null
  deletion_requested_by: string | null
}

export interface Member {
  user_id: string
  display_name: string
  email: string
  source_label: string | null
  joined_at: string
}

export interface Invite {
  id: string
  household_id: string
  email: string
  created_at: string
  expires_at: string
  accepted_at: string | null
  revoked_at: string | null
}

export interface SourceDocument {
  id: string
  household_id: string
  key: string
  kind: DocumentKind
  title: string
  document_date: string | null
  authority: DocumentAuthority
  body: string
  imported_at: string
}

export interface ResponsibilityArea {
  id: string
  household_id: string
  source_document_id: string
  key: string
  category: string
  position: number
  name: string
  description: string
  owner_label: string
  owner_kind: OwnerKind
}

export interface Module {
  id: string
  household_id: string
  key: string
  position: number
  title: string
  summary: string
}

export interface Topic {
  id: string
  household_id: string
  module_id: string
  key: string
  position: number
  group_label: string
  title: string
  purpose: string
  proposed_wording: string
  scenario: string
  decision_type: DecisionType
  questions: Question[]
  responsibility_area_id: string | null
  source_document_id: string | null
}

export interface Approval {
  id: string
  version_id: string
  user_id: string | null
  approver_name: string
  revision: number
  approved_at: string
}

export interface AgreementVersion {
  id: string
  household_id: string
  topic_id: string
  version_no: number
  status: VersionStatus
  wording: string
  details: Details
  additional_details: string
  revision: number
  based_on_version_id: string | null
  created_by: string | null
  created_at: string
  updated_by: string | null
  updated_at: string
  status_by: string | null
  status_at: string | null
  status_note: string
  activated_at: string | null
  superseded_at: string | null
  approvals: Approval[]
}

export interface ImplementationAction {
  id: string
  household_id: string
  topic_id: string | null
  title: string
  assignee: string | null
  due_on: string | null
  status: 'open' | 'done' | 'dropped'
  notes: string
  created_by: string | null
  created_at: string
  done_at: string | null
}

export interface HousePhoto {
  id: string
  household_id: string
  topic_id: string | null
  storage_path: string
  caption: string
  uploaded_by: string | null
  created_at: string
}

export interface ReviewMeeting {
  id: string
  household_id: string
  scheduled_for: string | null
  held_on: string | null
  notes: string
  created_by: string | null
  created_at: string
}

/** Everything one household holds, as loaded for the app and for exports. */
export interface HouseholdData {
  household: Household
  members: Member[]
  documents: SourceDocument[]
  areas: ResponsibilityArea[]
  modules: Module[]
  topics: Topic[]
  versions: AgreementVersion[]
  actions: ImplementationAction[]
  photos: HousePhoto[]
  reviews: ReviewMeeting[]
}

/** The editable part of an agreement version. */
export interface DraftContent {
  wording: string
  details: Details
  additional_details: string
}
