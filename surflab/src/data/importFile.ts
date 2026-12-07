// One entry point for files the surfer brings in: SurfLab backups and packs,
// surf-analyzer analysis.json files, and plain text or markdown.
import { importAnalyzerJson, isAnalyzerJson } from '../domain/analyzerImport'
import { parseBackup } from '../domain/backup'
import { nowISO } from '../domain/util'
import type { ImportSummary, Store } from './store'

export type FileImport =
  | { kind: 'backup'; summary: ImportSummary; title?: string; pack: boolean }
  | { kind: 'analyzer'; sourceId: string; items: number }
  | { kind: 'text'; text: string; fileName: string }
  | { kind: 'error'; message: string }

const MAX_FILE = 20 * 1024 * 1024

export async function importFile(file: File, store: Store, opts: { mode?: 'merge' | 'replace' } = {}): Promise<FileImport> {
  if (file.size > MAX_FILE) return { kind: 'error', message: 'That file is larger than 20 MB. SurfLab imports text and JSON, not video.' }
  const text = await file.text()
  const isJson = /\.json$/i.test(file.name) || text.trimStart().startsWith('{')
  if (!isJson) return { kind: 'text', text, fileName: file.name }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { kind: 'error', message: 'That file is not valid JSON.' }
  }
  if (isAnalyzerJson(raw)) {
    const r = importAnalyzerJson(raw, { fileName: file.name, skills: store.getSnapshot().skills, now: nowISO() })
    if (!r.ok) return { kind: 'error', message: r.error }
    await store.put('sources', r.value.source)
    if (r.value.items.length) await store.put('items', r.value.items)
    return { kind: 'analyzer', sourceId: r.value.source.id, items: r.value.items.length }
  }
  const parsed = parseBackup(text)
  if (!parsed.ok) return { kind: 'error', message: parsed.error }
  const summary = await store.importBackup(parsed.backup, opts.mode ?? 'merge', parsed.warnings)
  if (parsed.backup.kind === 'pack') await store.updateSettings({ onboarded: true })
  return { kind: 'backup', summary, title: parsed.backup.title, pack: parsed.backup.kind === 'pack' }
}

export function describeImport(r: FileImport): string {
  switch (r.kind) {
    case 'backup':
      return `${r.pack ? 'Pack' : 'Backup'}${r.title ? ` “${r.title}”` : ''} imported: ${r.summary.added} added, ${r.summary.updated} updated, ${r.summary.unchanged} unchanged${r.summary.warnings.length ? `, ${r.summary.warnings.length} skipped` : ''}.`
    case 'analyzer':
      return `AI analysis imported as unverified, with ${r.items} items to review.`
    case 'text':
      return `Loaded ${r.fileName}.`
    case 'error':
      return r.message
  }
}

export function downloadJson(name: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
