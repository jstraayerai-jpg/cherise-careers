import { z } from 'zod'
import type { HouseholdData } from './types'

// A backup is the whole household in one JSON file, including drafts, history
// and (optionally) the photographs themselves. It is designed to be restored
// into a fresh household without losing anything: see restore_household().

const nullableString = z.string().nullable()

export const backupSchema = z.object({
  format: z.literal('common-ground-backup'),
  version: z.literal(1),
  exportedAt: z.string(),
  household: z.object({ name: z.string(), memberLabels: z.array(z.string()), createdAt: z.string() }),
  members: z.array(
    z.object({ id: z.string(), displayName: z.string(), email: z.string(), sourceLabel: nullableString, joinedAt: z.string() }),
  ),
  documents: z.array(
    z.object({
      key: z.string(), kind: z.string(), title: z.string(), documentDate: nullableString,
      authority: z.string(), body: z.string(), importedAt: z.string(),
    }),
  ),
  responsibilityAreas: z.array(
    z.object({
      key: z.string(), documentKey: z.string(), category: z.string(), position: z.number(), name: z.string(),
      description: z.string(), ownerLabel: z.string(), ownerKind: z.string(),
    }),
  ),
  modules: z.array(z.object({ key: z.string(), position: z.number(), title: z.string(), summary: z.string() })),
  topics: z.array(
    z.object({
      key: z.string(), moduleKey: z.string(), position: z.number(), groupLabel: z.string(), title: z.string(),
      purpose: z.string(), proposedWording: z.string(), scenario: z.string(), decisionType: z.string(),
      questions: z.array(z.unknown()), responsibilityAreaKey: nullableString, documentKey: nullableString,
    }),
  ),
  versions: z.array(
    z.object({
      topicKey: z.string(), versionNo: z.number(), status: z.string(), wording: z.string(),
      details: z.record(z.string(), z.unknown()), additionalDetails: z.string(), revision: z.number(),
      basedOnVersionNo: z.number().nullable(), createdBy: nullableString, createdAt: z.string(),
      updatedBy: nullableString, updatedAt: z.string(), statusBy: nullableString, statusAt: nullableString,
      statusNote: z.string(), activatedAt: nullableString, supersededAt: nullableString,
      approvals: z.array(
        z.object({ userId: nullableString, approverName: z.string(), revision: z.number(), approvedAt: z.string() }),
      ),
    }),
  ),
  actions: z.array(
    z.object({
      topicKey: nullableString, title: z.string(), assignee: nullableString, dueOn: nullableString,
      status: z.string(), notes: z.string(), createdBy: nullableString, createdAt: z.string(), doneAt: nullableString,
    }),
  ),
  reviews: z.array(
    z.object({ scheduledFor: nullableString, heldOn: nullableString, notes: z.string(), createdBy: nullableString, createdAt: z.string() }),
  ),
  photos: z.array(
    z.object({
      id: z.string(), topicKey: nullableString, caption: z.string(), uploadedBy: nullableString, createdAt: z.string(),
      mimeType: z.string().optional(), dataBase64: z.string().optional(),
    }),
  ),
})

export type Backup = z.infer<typeof backupSchema>

export interface PhotoFile {
  mimeType: string
  dataBase64: string
}

export function buildBackup(data: HouseholdData, photoFiles: Map<string, PhotoFile> = new Map(), exportedAt: Date = new Date()): Backup {
  const topicKey = new Map(data.topics.map((t) => [t.id, t.key]))
  const moduleKey = new Map(data.modules.map((m) => [m.id, m.key]))
  const areaKey = new Map(data.areas.map((a) => [a.id, a.key]))
  const documentKey = new Map(data.documents.map((d) => [d.id, d.key]))
  const versionNo = new Map(data.versions.map((v) => [v.id, v.version_no]))

  return {
    format: 'common-ground-backup',
    version: 1,
    exportedAt: exportedAt.toISOString(),
    household: {
      name: data.household.name,
      memberLabels: data.household.member_labels,
      createdAt: data.household.created_at,
    },
    members: data.members.map((m) => ({
      id: m.user_id, displayName: m.display_name, email: m.email, sourceLabel: m.source_label, joinedAt: m.joined_at,
    })),
    documents: data.documents.map((d) => ({
      key: d.key, kind: d.kind, title: d.title, documentDate: d.document_date, authority: d.authority,
      body: d.body, importedAt: d.imported_at,
    })),
    responsibilityAreas: [...data.areas].sort((a, b) => a.position - b.position).map((a) => ({
      key: a.key, documentKey: documentKey.get(a.source_document_id) ?? '', category: a.category, position: a.position,
      name: a.name, description: a.description, ownerLabel: a.owner_label, ownerKind: a.owner_kind,
    })),
    modules: [...data.modules].sort((a, b) => a.position - b.position).map((m) => ({
      key: m.key, position: m.position, title: m.title, summary: m.summary,
    })),
    topics: [...data.topics]
      .sort((a, b) => (moduleKey.get(a.module_id) ?? '').localeCompare(moduleKey.get(b.module_id) ?? '') || a.position - b.position)
      .map((t) => ({
        key: t.key, moduleKey: moduleKey.get(t.module_id) ?? '', position: t.position, groupLabel: t.group_label,
        title: t.title, purpose: t.purpose, proposedWording: t.proposed_wording, scenario: t.scenario,
        decisionType: t.decision_type, questions: t.questions as unknown[],
        responsibilityAreaKey: t.responsibility_area_id ? (areaKey.get(t.responsibility_area_id) ?? null) : null,
        documentKey: t.source_document_id ? (documentKey.get(t.source_document_id) ?? null) : null,
      })),
    versions: [...data.versions]
      .sort((a, b) => (topicKey.get(a.topic_id) ?? '').localeCompare(topicKey.get(b.topic_id) ?? '') || a.version_no - b.version_no)
      .map((v) => ({
        topicKey: topicKey.get(v.topic_id) ?? '', versionNo: v.version_no, status: v.status, wording: v.wording,
        details: v.details as Record<string, unknown>, additionalDetails: v.additional_details, revision: v.revision,
        basedOnVersionNo: v.based_on_version_id ? (versionNo.get(v.based_on_version_id) ?? null) : null,
        createdBy: v.created_by, createdAt: v.created_at, updatedBy: v.updated_by, updatedAt: v.updated_at,
        statusBy: v.status_by, statusAt: v.status_at, statusNote: v.status_note,
        activatedAt: v.activated_at, supersededAt: v.superseded_at,
        approvals: [...v.approvals]
          .sort((a, b) => a.approved_at.localeCompare(b.approved_at))
          .map((a) => ({ userId: a.user_id, approverName: a.approver_name, revision: a.revision, approvedAt: a.approved_at })),
      })),
    actions: [...data.actions].sort((a, b) => a.created_at.localeCompare(b.created_at)).map((a) => ({
      topicKey: a.topic_id ? (topicKey.get(a.topic_id) ?? null) : null, title: a.title, assignee: a.assignee,
      dueOn: a.due_on, status: a.status, notes: a.notes, createdBy: a.created_by, createdAt: a.created_at, doneAt: a.done_at,
    })),
    reviews: [...data.reviews].sort((a, b) => a.created_at.localeCompare(b.created_at)).map((r) => ({
      scheduledFor: r.scheduled_for, heldOn: r.held_on, notes: r.notes, createdBy: r.created_by, createdAt: r.created_at,
    })),
    photos: [...data.photos].sort((a, b) => a.created_at.localeCompare(b.created_at)).map((p) => {
      const file = photoFiles.get(p.id)
      return {
        id: p.id, topicKey: p.topic_id ? (topicKey.get(p.topic_id) ?? null) : null, caption: p.caption,
        uploadedBy: p.uploaded_by, createdAt: p.created_at,
        ...(file ? { mimeType: file.mimeType, dataBase64: file.dataBase64 } : {}),
      }
    }),
  }
}

export function parseBackup(json: unknown): Backup {
  return backupSchema.parse(json)
}

/**
 * Rewrites a backup so two exports of the same content compare equal: the
 * identifiers that necessarily change on restore (people, photographs) are
 * replaced by stable names, and the export time is dropped.
 */
export function normaliseBackup(backup: Backup): unknown {
  const replacements = new Map<string, string>()
  backup.members.forEach((m) => replacements.set(m.id, `member:${m.email.toLowerCase()}`))
  backup.photos.forEach((p, i) => replacements.set(p.id, `photo:${i}`))
  let text = JSON.stringify({ ...backup, exportedAt: '' })
  for (const [from, to] of replacements) text = text.split(from).join(to)
  return JSON.parse(text)
}
