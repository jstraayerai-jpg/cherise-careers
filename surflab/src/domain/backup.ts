// Portable export / import. One format for full backups and for import packs
// (a pack is a backup that holds only some collections).
import { z } from 'zod'
import type { BaseRecord, CollectionName, Collections } from './types'
import { COLLECTION_NAMES } from './types'

export const BACKUP_FORMAT = 'surflab-backup'
export const BACKUP_VERSION = 1

export type BackupData = { [K in CollectionName]?: Collections[K][] }

export interface Backup {
  format: typeof BACKUP_FORMAT
  version: number
  kind: 'backup' | 'pack'
  title?: string
  exportedAt: string
  collections: BackupData
}

const base = z
  .object({
    id: z.string().min(1),
    createdAt: z.string().min(1),
    updatedAt: z.string().min(1),
    deleted: z.boolean().optional(),
  })
  .passthrough()

const evidence = z.enum(['coach', 'self_report', 'ai', 'hypothesis', 'visual', 'reference'])

const schemas: Record<CollectionName, z.ZodTypeAny> = {
  sources: base.extend({
    kind: z.string(),
    title: z.string(),
    author: z.string(),
    authorRole: z.enum(['coach', 'self', 'ai', 'reference', 'admin']),
    origin: z.string(),
    originalText: z.string(),
    completeness: z.enum(['complete', 'excerpt', 'pointer']),
    tags: z.array(z.string()).default([]),
  }),
  items: base.extend({
    sourceId: z.string(),
    text: z.string().min(1),
    evidence,
    verbatim: z.boolean(),
    skillIds: z.array(z.string()),
    review: z.enum(['unreviewed', 'confirmed', 'rejected']),
    extractedBy: z.enum(['manual', 'ai', 'rules', 'import']),
  }),
  categories: base.extend({ name: z.string(), order: z.number() }),
  skills: base.extend({
    categoryId: z.string(),
    name: z.string(),
    side: z.enum(['forehand', 'backhand', 'both']),
    prerequisites: z.array(z.string()),
    keywords: z.array(z.string()),
    state: z.enum(['unassessed', 'understood', 'attempting', 'executing', 'consistent', 'automatic']),
    stateHistory: z.array(z.any()),
    order: z.number(),
  }),
  objectives: base.extend({
    skillId: z.string(),
    title: z.string().min(1),
    cues: z.array(z.object({ text: z.string(), origin: z.enum(['coach', 'me', 'ai', 'reference']) }).passthrough()).max(3),
    looksLike: z.string(),
    feelsLike: z.string(),
    howToJudge: z.string(),
    status: z.enum(['proposed', 'active', 'paused', 'achieved', 'retired']),
    rationale: z.string(),
    refs: z.array(z.object({ type: z.string(), id: z.string() })),
  }),
  sessions: base.extend({
    date: z.string(),
    originalText: z.string(),
    addenda: z.array(z.object({ at: z.string(), text: z.string() })).default([]),
    focusObjectiveIds: z.array(z.string()).default([]),
    structureReviewed: z.boolean().default(false),
  }),
  footage: base.extend({ title: z.string(), storage: z.enum(['device', 'external']), moments: z.array(z.any()) }),
  briefings: base.extend({ objectiveTitle: z.string(), cues: z.array(z.any()), why: z.string() }),
  coach: base.extend({ role: z.enum(['me', 'coach']), text: z.string() }),
  meta: base.extend({ profile: z.object({}).passthrough(), settings: z.object({}).passthrough() }),
}

export function makeBackup(data: BackupData, opts: { kind?: 'backup' | 'pack'; title?: string; now?: string } = {}): Backup {
  const collections: BackupData = {}
  for (const name of COLLECTION_NAMES) {
    const rows = data[name]
    if (!rows) continue
    // Never export the device-only access token.
    if (name === 'meta') {
      ;(collections as Record<string, unknown[]>)[name] = (rows as Collections['meta'][]).map((m) => ({
        ...m,
        settings: { ...m.settings, accessToken: undefined },
      }))
    } else (collections as Record<string, unknown[]>)[name] = rows
  }
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    kind: opts.kind ?? 'backup',
    title: opts.title,
    exportedAt: opts.now ?? new Date().toISOString(),
    collections,
  }
}

export type ParseResult = { ok: true; backup: Backup; warnings: string[] } | { ok: false; error: string }

export function parseBackup(text: string): ParseResult {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, error: 'This file is not valid JSON.' }
  }
  const head = z
    .object({ format: z.literal(BACKUP_FORMAT), version: z.number(), collections: z.record(z.string(), z.array(z.unknown())) })
    .passthrough()
    .safeParse(raw)
  if (!head.success) return { ok: false, error: 'This is not a SurfLab backup or pack.' }
  if (head.data.version > BACKUP_VERSION) return { ok: false, error: `This file was made by a newer SurfLab (format v${head.data.version}).` }
  const warnings: string[] = []
  const collections: BackupData = {}
  for (const [name, rows] of Object.entries(head.data.collections)) {
    if (!(COLLECTION_NAMES as string[]).includes(name)) {
      warnings.push(`Ignored unknown collection “${name}”.`)
      continue
    }
    const schema = schemas[name as CollectionName]
    const good: unknown[] = []
    rows.forEach((row, i) => {
      const r = schema.safeParse(row)
      if (r.success) good.push(r.data)
      else warnings.push(`${name} #${i + 1} skipped: ${r.error.issues[0]?.path.join('.') || 'record'} ${r.error.issues[0]?.message ?? 'invalid'}`)
    })
    ;(collections as Record<string, unknown[]>)[name] = good
  }
  const h = head.data as unknown as Backup
  return {
    ok: true,
    backup: { format: BACKUP_FORMAT, version: h.version, kind: h.kind ?? 'backup', title: h.title, exportedAt: h.exportedAt ?? '', collections },
    warnings,
  }
}

export interface MergePlan<T extends BaseRecord> {
  put: T[]
  added: number
  updated: number
  unchanged: number
}

/** Newer updatedAt wins; records only in `existing` are kept. */
export function planMerge<T extends BaseRecord>(existing: T[], incoming: T[]): MergePlan<T> {
  const byId = new Map(existing.map((r) => [r.id, r]))
  const put: T[] = []
  let added = 0
  let updated = 0
  let unchanged = 0
  for (const r of incoming) {
    const cur = byId.get(r.id)
    if (!cur) {
      put.push(r)
      added++
    } else if (r.updatedAt > cur.updatedAt) {
      put.push(r)
      updated++
    } else unchanged++
  }
  return { put, added, updated, unchanged }
}
