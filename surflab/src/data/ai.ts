// Client side of the AI layer. Every AI path has an offline engine behind it,
// and everything the model returns is re-checked here before it is shown:
// cited ids must exist, "verbatim" must really be verbatim, evidence kinds
// cannot be upgraded beyond what the source's author can support.
import {
  BriefingNoteResponse,
  CoachResponse,
  ExtractResponse,
  StructureResponse,
  type AiErrorCode,
  type AiStatus,
  type AiTask,
  type CoachRequest,
} from '../domain/aiContract'
import type { BriefingDraft } from '../domain/briefing'
import { answerLocally, type CoachData } from '../domain/coach'
import { outcomeHistory } from '../domain/briefing'
import { SearchIndex, buildCorpus } from '../domain/search'
import { structureLocally } from '../domain/structurer'
import { containsVerbatim, matchSkills, splitSentences } from '../domain/text'
import type {
  AuthorRole,
  CoachAnswer,
  CoachMessage,
  EvidenceKind,
  KnowledgeItem,
  Objective,
  RecordRef,
  Settings,
  Skill,
  Source,
  StructuredSession,
  SurfContext,
} from '../domain/types'
import { SKILL_STATE_LABEL } from '../domain/types'
import { clip, formatDate, uniq } from '../domain/util'

// ---------- transport ----------

export class AiError extends Error {
  constructor(
    public code: AiErrorCode | 'network',
    message: string,
    public status = 0,
  ) {
    super(message)
  }
}

export interface AiTransport {
  status(): Promise<AiStatus>
  call(task: AiTask, body: unknown, token?: string): Promise<unknown>
}

export function httpTransport(base = ''): AiTransport {
  return {
    async status() {
      try {
        const r = await fetch(`${base}/api/ai/status`, { headers: { Accept: 'application/json' } })
        if (!r.ok) return { configured: false, tokenRequired: false, reason: `AI endpoint unavailable (${r.status}).` }
        const ct = r.headers.get('content-type') ?? ''
        if (!ct.includes('json')) return { configured: false, tokenRequired: false, reason: 'No AI endpoint on this server (static hosting).' }
        return (await r.json()) as AiStatus
      } catch {
        return { configured: false, tokenRequired: false, reason: 'Offline: the AI endpoint could not be reached.' }
      }
    },
    async call(task, body, token) {
      let r: Response
      try {
        r = await fetch(`${base}/api/ai/${task}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
          body: JSON.stringify(body),
        })
      } catch {
        throw new AiError('network', 'Could not reach the AI endpoint.')
      }
      const json = (await r.json().catch(() => null)) as { result?: unknown; error?: AiErrorCode; message?: string } | null
      if (!r.ok || !json || !('result' in json)) {
        throw new AiError(json?.error ?? 'provider_error', json?.message ?? `AI request failed (${r.status}).`, r.status)
      }
      return json.result
    },
  }
}

export interface AiContext {
  transport: AiTransport
  status: AiStatus | null
  settings: Settings
}

/** Whether an AI call should be attempted. The reason is shown when it is not. */
export function aiReady(ctx: AiContext | undefined): { ok: boolean; reason?: string } {
  if (!ctx) return { ok: false, reason: 'AI is not connected.' }
  if (ctx.settings.aiMode === 'offline') return { ok: false, reason: 'AI is switched off in Settings.' }
  if (!ctx.status) return { ok: false, reason: 'Checking AI…' }
  if (!ctx.status.configured) return { ok: false, reason: ctx.status.reason ?? 'AI is not configured on the server.' }
  if (ctx.status.tokenRequired && !ctx.settings.accessToken) return { ok: false, reason: 'Enter the access passphrase in Settings to use AI.' }
  return { ok: true }
}

export interface EngineResult<T> {
  value: T
  engine: 'ai' | 'rules'
  /** Shown when AI was wanted but the offline engine answered. */
  notice?: string
}

function fallbackNotice(e: unknown): string {
  if (e instanceof AiError) {
    if (e.code === 'unauthorized') return 'The access passphrase was rejected. Used the offline engine instead.'
    if (e.code === 'refused') return 'The model declined this request. Used the offline engine instead.'
    if (e.code === 'rate_limited') return 'The AI is busy. Used the offline engine instead.'
    return `${e.message} Used the offline engine instead.`
  }
  return 'AI failed. Used the offline engine instead.'
}

// ---------- structure a session ----------

export interface StructureInput {
  text: string
  date?: string
  context?: SurfContext
  skills: Skill[]
  objectives: Objective[]
  focusObjectiveIds: string[]
}

/** Keep only what the entry and the app can support. */
export function sanitizeStructured(raw: StructuredSession, input: StructureInput): StructuredSession {
  const skillIds = new Set(input.skills.map((s) => s.id))
  const focus = new Set(input.focusObjectiveIds)
  const clean = (xs: string[]) => uniq(xs.map((x) => x.trim()).filter(Boolean)).slice(0, 30)
  const seenSkill = new Set<string>()
  return {
    summary: raw.summary.trim(),
    workedOn: clean(raw.workedOn),
    happened: clean(raw.happened),
    feltDifferent: clean(raw.feltDifferent),
    worked: clean(raw.worked),
    didntWork: clean(raw.didntWork),
    discoveries: clean(raw.discoveries),
    questions: clean(raw.questions),
    hypotheses: clean(raw.hypotheses),
    improvements: clean(raw.improvements),
    equipment: clean(raw.equipment),
    conditions: clean(raw.conditions),
    reviewMoments: clean(raw.reviewMoments),
    skillMentions: raw.skillMentions.filter((m) => skillIds.has(m.skillId) && !seenSkill.has(m.skillId) && seenSkill.add(m.skillId)),
    // An outcome stands only if its evidence is actually in the entry.
    objectiveOutcomes: raw.objectiveOutcomes.filter((o) => focus.has(o.objectiveId) && o.evidence.trim() && containsVerbatim(input.text, o.evidence)),
  }
}

export async function structureSession(input: StructureInput, ai?: AiContext): Promise<EngineResult<StructuredSession>> {
  const local = () => structureLocally(input.text, input.skills, input.objectives, input.focusObjectiveIds)
  const ready = aiReady(ai)
  if (!ready.ok) return { value: local(), engine: 'rules' }
  try {
    const raw = await ai!.transport.call(
      'structure',
      {
        text: input.text,
        date: input.date,
        context: input.context,
        skills: input.skills.map((s) => ({ id: s.id, name: s.name })),
        objectives: input.objectives.filter((o) => input.focusObjectiveIds.includes(o.id) || o.status === 'active').map((o) => ({ id: o.id, title: o.title, skillId: o.skillId })),
        focusObjectiveIds: input.focusObjectiveIds,
      },
      ai!.settings.accessToken,
    )
    const parsed = StructureResponse.safeParse(raw)
    if (!parsed.success) throw new AiError('invalid_output', 'The AI answer had an unexpected shape.')
    return { value: sanitizeStructured(parsed.data, input), engine: 'ai' }
  } catch (e) {
    return { value: local(), engine: 'rules', notice: fallbackNotice(e) }
  }
}

// ---------- extract items from a source ----------

export type ItemDraft = Omit<KnowledgeItem, 'id' | 'createdAt' | 'updatedAt'>

/** The strongest evidence kind a source's author can support. */
export function defaultEvidence(role: AuthorRole): EvidenceKind {
  return role === 'coach' ? 'coach' : role === 'ai' ? 'ai' : role === 'self' ? 'self_report' : 'reference'
}

export function capEvidence(role: AuthorRole, ev: EvidenceKind): EvidenceKind {
  if (role === 'ai') return 'ai'
  if (ev === 'visual') return role === 'coach' ? 'coach' : defaultEvidence(role) // visual needs a tagged moment, never from text
  if (ev === 'coach' && role !== 'coach') return role === 'self' ? 'self_report' : 'reference'
  return ev
}

export function sanitizeExtracted(raw: ExtractResponse, source: Source, skills: Skill[]): ItemDraft[] {
  const skillIds = new Set(skills.map((s) => s.id))
  const seen = new Set<string>()
  const out: ItemDraft[] = []
  for (const it of raw.items) {
    const text = it.text.trim()
    if (!text || seen.has(text.toLowerCase())) continue
    seen.add(text.toLowerCase())
    const evidence = capEvidence(source.authorRole, it.evidence)
    out.push({
      sourceId: source.id,
      text,
      evidence,
      verbatim: containsVerbatim(source.originalText, text),
      skillIds: it.skillIds.filter((id) => skillIds.has(id)),
      review: 'unreviewed',
      extractedBy: 'ai',
      attributedTo: it.attributedTo?.trim() || (evidence === 'self_report' && it.evidence === 'coach' ? 'a coach (unnamed)' : undefined),
    })
  }
  return out.slice(0, 20)
}

/** Offline extraction: sentences that name a skill, copied word for word. */
export function extractLocally(source: Source, skills: Skill[]): ItemDraft[] {
  const out: ItemDraft[] = []
  for (const s of splitSentences(source.originalText)) {
    if (s.length < 12) continue
    const matched = matchSkills(s, skills)
    if (!matched.length) continue
    out.push({
      sourceId: source.id,
      text: s,
      evidence: defaultEvidence(source.authorRole),
      verbatim: true,
      skillIds: matched.slice(0, 3).map((k) => k.id),
      review: 'unreviewed',
      extractedBy: 'rules',
    })
    if (out.length >= 20) break
  }
  return out
}

export async function extractItems(source: Source, skills: Skill[], ai?: AiContext): Promise<EngineResult<ItemDraft[]>> {
  const ready = aiReady(ai)
  if (!ready.ok) return { value: extractLocally(source, skills), engine: 'rules' }
  try {
    const raw = await ai!.transport.call(
      'extract',
      {
        source: { title: source.title, author: source.author, authorRole: source.authorRole, kind: source.kind, date: source.date, text: clip(source.originalText, 60000) },
        skills: skills.map((s) => ({ id: s.id, name: s.name })),
      },
      ai!.settings.accessToken,
    )
    const parsed = ExtractResponse.safeParse(raw)
    if (!parsed.success) throw new AiError('invalid_output', 'The AI answer had an unexpected shape.')
    return { value: sanitizeExtracted(parsed.data, source, skills), engine: 'ai' }
  } catch (e) {
    return { value: extractLocally(source, skills), engine: 'rules', notice: fallbackNotice(e) }
  }
}

// ---------- coach ----------

const refKey = (r: RecordRef) => `${r.type}:${r.id}`

export function parseRefKey(key: string): RecordRef | null {
  const m = /^(source|item|session|footage|objective|skill):(.+)$/.exec(key.trim())
  return m ? { type: m[1] as RecordRef['type'], id: m[2] } : null
}

/** The records the model may cite: best search hits, active work, recent sessions, missing material. */
export function buildCoachRequest(question: string, d: CoachData, history: CoachMessage[]): CoachRequest {
  const records: CoachRequest['records'] = []
  const seen = new Set<string>()
  const add = (r: CoachRequest['records'][number]) => {
    if (seen.has(r.id) || records.length >= 40) return
    seen.add(r.id)
    records.push({ ...r, text: clip(r.text, 4000) })
  }
  const sourceById = new Map(d.sources.map((s) => [s.id, s]))
  const index = new SearchIndex(buildCorpus(d))
  for (const h of index.search(question, { limit: 18 })) {
    if (h.doc.ref.type === 'source') {
      // Cite source chunks as the whole source id.
      const s = sourceById.get(h.doc.sourceId ?? h.doc.ref.id)
      if (s) add({ id: refKey({ type: 'source', id: s.id }), kind: `source/${s.authorRole}`, title: s.title, author: s.author, date: s.date, text: h.doc.text })
      continue
    }
    if (h.doc.ref.type === 'item') {
      const it = d.items.find((i) => i.id === h.doc.ref.id)
      if (!it) continue
      const src = sourceById.get(it.sourceId)
      add({
        id: refKey(h.doc.ref),
        kind: it.evidence,
        title: `${it.verbatim ? 'Quote' : 'Paraphrase'} from "${src?.title ?? 'unknown source'}"${it.attributedTo ? ` (my recollection of ${it.attributedTo})` : ''}`,
        author: src?.author,
        date: src?.date,
        text: it.text,
      })
      continue
    }
    add({ id: refKey(h.doc.ref), kind: h.doc.ref.type, title: h.doc.title, author: h.doc.author, date: h.doc.date, text: h.doc.text })
  }
  for (const o of d.objectives.filter((o) => o.status === 'active')) {
    add({ id: refKey({ type: 'objective', id: o.id }), kind: 'objective', title: o.title, text: [o.rationale, o.cues.map((c) => c.text).join(' / '), o.howToJudge].filter(Boolean).join('\n') })
  }
  for (const s of d.sessions.slice(0, 5)) {
    add({ id: refKey({ type: 'session', id: s.id }), kind: 'session/self_report', title: `Session ${formatDate(s.date)}${s.location ? ' at ' + s.location : ''}`, date: s.date, text: s.originalText })
  }
  for (const s of d.sources.filter((s) => s.completeness === 'pointer')) {
    add({ id: refKey({ type: 'source', id: s.id }), kind: 'missing', title: `NOT IN SURFLAB YET: ${s.title}`, author: s.author, date: s.date, text: s.missingNote ?? 'Content not imported.' })
  }

  const skillName = new Map(d.skills.map((s) => [s.id, s.name]))
  const assessed = d.skills.filter((s) => s.state !== 'unassessed')
  const lines = [
    `Stance: ${d.profile.stance ?? 'not confirmed'}${d.profile.stanceHint ? ` (hint: ${d.profile.stanceHint})` : ''}.`,
    assessed.length ? `Skill states (set by the surfer): ${assessed.map((s) => `${s.name}: ${SKILL_STATE_LABEL[s.state]}`).join('; ')}.` : 'No skills assessed yet.',
    `Unassessed skills: ${d.skills.length - assessed.length}.`,
    ...d.objectives
      .filter((o) => o.status === 'active')
      .map((o) => {
        const hist = outcomeHistory(o.id, d.sessions).slice(0, 5)
        return `Active objective "${o.title}" (${skillName.get(o.skillId) ?? o.skillId}); recent outcomes: ${hist.length ? hist.map((h) => `${formatDate(h.session.date)} ${h.outcome}`).join(', ') : 'none logged'}.`
      }),
    `Sessions logged: ${d.sessions.length}. Sources: ${d.sources.length} (${d.sources.filter((s) => s.completeness === 'pointer').length} known but not imported).`,
  ]
  return {
    question,
    records,
    state: clip(lines.join('\n'), 12000),
    history: history.slice(-12).map((m) => ({ role: m.role, text: clip(m.answer?.answer ?? m.text, 4000) })),
  }
}

/** Drop citations to records that were not provided; statements left without a source become inference. */
export function validateCoachAnswer(raw: CoachResponse, allowed: Set<string>): { answer: CoachAnswer; dropped: number } {
  let dropped = 0
  const known: CoachAnswer['known'] = []
  const inferred = [...raw.inferred]
  for (const k of raw.known) {
    const refs: RecordRef[] = []
    for (const key of k.refs) {
      const ref = parseRefKey(key)
      if (ref && allowed.has(refKey(ref))) refs.push(ref)
      else dropped++
    }
    if (refs.length) known.push({ text: k.text, refs })
    else inferred.push(`${k.text} (no source found for this)`)
  }
  return { answer: { answer: raw.answer, known, inferred, gaps: raw.gaps }, dropped }
}

export async function askCoach(
  question: string,
  d: CoachData,
  history: CoachMessage[],
  ai?: AiContext,
): Promise<EngineResult<CoachAnswer> & { dropped: number }> {
  const local = () => {
    const { intent: _intent, ...ans } = answerLocally(question, d)
    return ans
  }
  const ready = aiReady(ai)
  if (!ready.ok) return { value: local(), engine: 'rules', dropped: 0 }
  try {
    const req = buildCoachRequest(question, d, history)
    const raw = await ai!.transport.call('coach', req, ai!.settings.accessToken)
    const parsed = CoachResponse.safeParse(raw)
    if (!parsed.success) throw new AiError('invalid_output', 'The AI answer had an unexpected shape.')
    const { answer, dropped } = validateCoachAnswer(parsed.data, new Set(req.records.map((r) => r.id)))
    return { value: answer, engine: 'ai', dropped }
  } catch (e) {
    return { value: local(), engine: 'rules', dropped: 0, notice: fallbackNotice(e) }
  }
}

// ---------- briefing note ----------

export async function briefingNote(draft: BriefingDraft, d: CoachData, ai?: AiContext): Promise<string | undefined> {
  if (!aiReady(ai).ok || !draft.objectiveId) return undefined
  try {
    const recent = outcomeHistory(draft.objectiveId, d.sessions).slice(0, 3)
    const raw = await ai!.transport.call(
      'briefing-note',
      {
        objectiveTitle: draft.objectiveTitle,
        cues: draft.cues.map((c) => c.text).slice(0, 3),
        why: clip(draft.why, 1000),
        context: draft.context,
        recentNotes: recent.map((r) => clip(`${formatDate(r.session.date)}: ${r.outcome}. ${r.evidence}`, 1000)),
        relatedRecords: draft.carryOver.slice(0, 5).map((c) => clip(c, 1000)),
      },
      ai!.settings.accessToken,
    )
    const parsed = BriefingNoteResponse.safeParse(raw)
    if (!parsed.success) return undefined
    const words = parsed.data.todayNote.trim().split(/\s+/).filter(Boolean)
    if (!words.length) return undefined
    return words.slice(0, 40).join(' ')
  } catch {
    return undefined
  }
}
