// Checks a knowledge pack before it is imported or shared: provenance rules
// (quotes are really quotes, coach evidence only from a coach's source, AI stays
// AI) and a privacy scan for links, emails, phone numbers and passwords.
import type { Backup } from './backup'
import { containsVerbatim } from './text'
import type { KnowledgeItem, Objective, Source } from './types'

export interface PackProblems {
  errors: string[]
  warnings: string[]
}

const URL_RX = /\bhttps?:\/\/\S+|\bwww\.\S+/i
const EMAIL_RX = /[\w.+-]+@[\w-]+\.[\w.-]+/
const PHONE_RX = /(?:\+\d{1,3}[\s-]?)?(?:\(?\d{2,4}\)?[\s-]?){2,}\d{3,4}\b/
const SECRET_RX = /\b(password|passcode|pwd|pin)\b\s*[:=]/i

function scan(label: string, text: string | undefined, out: string[]) {
  if (!text) return
  if (URL_RX.test(text)) out.push(`${label}: contains a link`)
  if (EMAIL_RX.test(text)) out.push(`${label}: contains an email address`)
  if (SECRET_RX.test(text)) out.push(`${label}: looks like it contains a password`)
  const phone = PHONE_RX.exec(text)
  if (phone && phone[0].replace(/\D/g, '').length >= 9) out.push(`${label}: contains what looks like a phone number (${phone[0].trim()})`)
}

export function checkPack(b: Backup, skillIds: Set<string>): PackProblems {
  const errors: string[] = []
  const warnings: string[] = []
  if (b.kind !== 'pack') warnings.push('File kind is not "pack".')
  const sources = (b.collections.sources ?? []) as Source[]
  const items = (b.collections.items ?? []) as KnowledgeItem[]
  const objectives = (b.collections.objectives ?? []) as Objective[]
  const srcById = new Map(sources.map((s) => [s.id, s]))
  const itemById = new Map(items.map((i) => [i.id, i]))

  for (const s of sources) {
    if (s.completeness === 'pointer' && !s.missingNote) errors.push(`Source ${s.id}: a pointer needs a missingNote saying what and where it is`)
    if (s.completeness !== 'pointer' && !s.originalText.trim()) errors.push(`Source ${s.id}: has no text but is not marked as a pointer`)
    scan(`Source ${s.id} text`, s.originalText, errors)
    scan(`Source ${s.id} title`, s.title, errors)
    scan(`Source ${s.id} missingNote`, s.missingNote, errors)
    scan(`Source ${s.id} origin`, s.origin, errors)
  }
  for (const i of items) {
    const s = srcById.get(i.sourceId)
    if (!s) {
      errors.push(`Item ${i.id}: source ${i.sourceId} not in pack`)
      continue
    }
    if (i.verbatim && !containsVerbatim(s.originalText, i.text)) errors.push(`Item ${i.id}: marked verbatim but not found word for word in ${s.id}`)
    if (i.evidence === 'coach' && s.authorRole !== 'coach') errors.push(`Item ${i.id}: coach evidence from a ${s.authorRole} source (use self_report with attributedTo)`)
    if (s.authorRole === 'ai' && i.evidence !== 'ai') errors.push(`Item ${i.id}: items from an AI source must stay "ai"`)
    if (i.evidence === 'visual' && !i.momentRefs?.length) errors.push(`Item ${i.id}: visual evidence needs a tagged footage moment`)
    if (i.attributedTo && i.evidence !== 'self_report') warnings.push(`Item ${i.id}: attributedTo is meant for second-hand self reports`)
    if (i.evidence === 'coach' && !i.verbatim) warnings.push(`Item ${i.id}: coach paraphrase (shown as such)`)
    for (const k of i.skillIds) if (!skillIds.has(k)) errors.push(`Item ${i.id}: unknown skill ${k}`)
    scan(`Item ${i.id}`, i.text, errors)
    scan(`Item ${i.id} note`, i.note, errors)
  }
  for (const o of objectives) {
    if (!skillIds.has(o.skillId)) errors.push(`Objective ${o.id}: unknown skill ${o.skillId}`)
    if (o.cues.length > 3) errors.push(`Objective ${o.id}: more than three cues`)
    if (o.status === 'active') warnings.push(`Objective ${o.id}: imported as active; packs usually propose`)
    for (const c of o.cues) {
      const ref = c.ref?.type === 'item' ? itemById.get(c.ref.id) : undefined
      if (c.ref && c.ref.type === 'item' && !ref) errors.push(`Objective ${o.id}: cue refers to missing item ${c.ref.id}`)
      if (c.origin === 'coach' && (!ref || ref.evidence !== 'coach')) errors.push(`Objective ${o.id}: cue "${c.text}" is labelled coach but does not point to a coach item`)
    }
    for (const r of o.refs) if (r.type === 'item' && !itemById.has(r.id)) errors.push(`Objective ${o.id}: ref to missing item ${r.id}`)
    scan(`Objective ${o.id}`, [o.title, o.rationale, o.looksLike, o.feelsLike, o.howToJudge, ...o.cues.map((c) => c.text)].join('\n'), errors)
  }
  return { errors, warnings }
}
