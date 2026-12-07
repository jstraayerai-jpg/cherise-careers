// FICTIONAL sample content for tests and demos. Not anyone's real coaching or
// sessions. Real material is imported at runtime from a private pack.
import type { KnowledgeItem, Objective, Session, Source } from './types'

const T = '2026-01-01T09:00:00.000Z'

export const SAMPLE_COACH = 'Alex Example'

export const sampleSources: Source[] = [
  {
    id: 'src_sample_coach',
    kind: 'coaching_feedback',
    title: 'Sample written feedback (fictional)',
    author: SAMPLE_COACH,
    authorRole: 'coach',
    date: '2025-11-02',
    origin: 'Fictional sample for testing',
    originalText:
      'Your bottom turn starts too tall. Bend at the knees and waist and stay low until you see the lip.\n\nOn cutbacks, point your leading arm at the foam and keep it there until you rebound.',
    completeness: 'complete',
    tags: ['sample'],
    createdAt: T,
    updatedAt: T,
  },
  {
    id: 'src_sample_video',
    kind: 'video_analysis',
    title: 'Sample video analysis (fictional)',
    author: SAMPLE_COACH,
    authorRole: 'coach',
    date: '2025-11-02',
    origin: 'Fictional sample for testing',
    originalText: '',
    completeness: 'pointer',
    missingNote: 'Video only; watch it and add your notes.',
    tags: ['sample'],
    createdAt: T,
    updatedAt: T,
  },
]

export const sampleItems: KnowledgeItem[] = [
  {
    id: 'itm_sample_1',
    sourceId: 'src_sample_coach',
    text: 'Bend at the knees and waist and stay low until you see the lip.',
    evidence: 'coach',
    verbatim: true,
    skillIds: ['ce-compress', 'bt-fh'],
    review: 'confirmed',
    extractedBy: 'manual',
    createdAt: T,
    updatedAt: T,
  },
  {
    id: 'itm_sample_2',
    sourceId: 'src_sample_coach',
    text: 'On cutbacks, point your leading arm at the foam and keep it there until you rebound.',
    evidence: 'coach',
    verbatim: true,
    skillIds: ['cut-fh', 'rot-arms'],
    review: 'confirmed',
    extractedBy: 'manual',
    createdAt: T,
    updatedAt: T,
  },
  {
    id: 'itm_sample_3',
    sourceId: 'src_sample_video',
    text: 'Front foot pressure too early in the bottom turn (my recollection).',
    evidence: 'self_report',
    verbatim: false,
    skillIds: ['bt-fh'],
    review: 'confirmed',
    extractedBy: 'manual',
    attributedTo: SAMPLE_COACH,
    createdAt: T,
    updatedAt: T,
  },
]

export const sampleObjectives: Objective[] = [
  {
    id: 'obj_sample_bt',
    skillId: 'bt-fh',
    title: 'Get genuinely low in the forehand bottom turn',
    cues: [
      { text: 'Sit low, see the lip', origin: 'coach', ref: { type: 'item', id: 'itm_sample_1' } },
      { text: 'One movement', origin: 'me' },
    ],
    looksLike: 'Knees and waist bent, chest over the front knee, no pump on the way down.',
    feelsLike: 'Lower than feels natural; legs loaded.',
    howToJudge: 'On video, hips below the board-to-shoulder midpoint at the bottom.',
    status: 'active',
    rationale: 'Coach feedback on bottom turn height.',
    refs: [{ type: 'item', id: 'itm_sample_1' }],
    createdAt: T,
    updatedAt: T,
  },
  {
    id: 'obj_sample_cut',
    skillId: 'cut-fh',
    title: 'Leading arm to the foam on cutbacks',
    cues: [{ text: 'Point at the foam', origin: 'coach', ref: { type: 'item', id: 'itm_sample_2' } }],
    looksLike: 'Leading arm extended toward the foam through the whole turn.',
    feelsLike: 'The arm pulls the shoulders around.',
    howToJudge: 'Rebound off the foam rather than fading out before it.',
    status: 'active',
    rationale: 'Coach feedback on cutbacks.',
    refs: [{ type: 'item', id: 'itm_sample_2' }],
    createdAt: T,
    updatedAt: T,
  },
]

export function sampleSession(id: string, date: string, text: string, outcomes: Session['structured'] = undefined): Session {
  return {
    id,
    date,
    originalText: text,
    addenda: [],
    focusObjectiveIds: [],
    structured: outcomes,
    structureReviewed: false,
    createdAt: date + 'T10:00:00.000Z',
    updatedAt: date + 'T10:00:00.000Z',
  }
}
