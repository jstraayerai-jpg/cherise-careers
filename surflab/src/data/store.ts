// The app's single source of truth: everything is loaded into memory at start
// (the dataset is small), every write is persisted immediately, and screens
// subscribe to an immutable snapshot.
import { makeBackup, planMerge, type Backup, type BackupData } from '../domain/backup'
import { META_ID, defaultMeta, seedData } from '../domain/seed'
import type { BaseRecord, CollectionName, Collections, MetaRecord, Profile, Settings } from '../domain/types'
import { COLLECTION_NAMES } from '../domain/types'
import { nowISO } from '../domain/util'
import type { StorageAdapter } from './db'

export type DataSnapshot = { [K in Exclude<CollectionName, 'meta'>]: Collections[K][] } & {
  meta: MetaRecord
  version: number
}

export interface ImportSummary {
  added: number
  updated: number
  unchanged: number
  warnings: string[]
}

type Listener = () => void

export const SEED_TIME = '1970-01-01T00:00:00.000Z'

export class Store {
  private maps = new Map<CollectionName, Map<string, BaseRecord>>()
  private listeners = new Set<Listener>()
  private snap: DataSnapshot | null = null
  private version = 0
  status: 'loading' | 'ready' | 'error' = 'loading'
  loadError?: string
  /** Called after every local write (used to schedule sync). */
  onLocalChange?: () => void

  constructor(public adapter: StorageAdapter, private clock: () => string = nowISO) {
    for (const c of COLLECTION_NAMES) this.maps.set(c, new Map())
  }

  now(): string {
    return this.clock()
  }

  async load(): Promise<void> {
    try {
      for (const c of COLLECTION_NAMES) {
        const rows = await this.adapter.getAll(c)
        const m = this.maps.get(c)!
        m.clear()
        for (const r of rows) m.set(r.id, r)
      }
      const now = this.clock()
      // Seed records carry an epoch updatedAt so that any real edit (from this
      // or another device) always wins a merge against a fresh device's seed.
      const asSeed = <T extends BaseRecord>(r: T): T => ({ ...r, updatedAt: SEED_TIME })
      if (!this.maps.get('skills')!.size) {
        const seed = seedData(now)
        await this.writeRaw('categories', seed.categories.map(asSeed))
        await this.writeRaw('skills', seed.skills.map(asSeed))
      }
      if (!this.maps.get('meta')!.has(META_ID)) await this.writeRaw('meta', [asSeed(defaultMeta(now))])
      this.status = 'ready'
    } catch (e) {
      this.status = 'error'
      this.loadError = e instanceof Error ? e.message : String(e)
    }
    this.emit()
  }

  subscribe = (l: Listener): (() => void) => {
    this.listeners.add(l)
    return () => this.listeners.delete(l)
  }

  getSnapshot = (): DataSnapshot => {
    if (!this.snap) {
      const live = <K extends CollectionName>(c: K) => [...this.maps.get(c)!.values()].filter((r) => !r.deleted) as Collections[K][]
      this.snap = {
        sources: live('sources'),
        items: live('items'),
        categories: live('categories').sort((a, b) => a.order - b.order),
        skills: live('skills').sort((a, b) => a.order - b.order),
        objectives: live('objectives'),
        sessions: live('sessions').sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)),
        footage: live('footage'),
        briefings: live('briefings').sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
        coach: live('coach').sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
        meta: (this.maps.get('meta')!.get(META_ID) as MetaRecord) ?? defaultMeta(this.clock()),
        version: this.version,
      }
    }
    return this.snap
  }

  private emit() {
    this.version++
    this.snap = null
    for (const l of this.listeners) l()
  }

  /** Includes tombstones; for sync and export. */
  all<K extends CollectionName>(c: K): Collections[K][] {
    return [...this.maps.get(c)!.values()] as Collections[K][]
  }

  get<K extends CollectionName>(c: K, id: string): Collections[K] | undefined {
    const r = this.maps.get(c)!.get(id) as Collections[K] | undefined
    return r && !r.deleted ? r : undefined
  }

  private async writeRaw<K extends CollectionName>(c: K, records: Collections[K][]): Promise<void> {
    await this.adapter.put(c, records)
    const m = this.maps.get(c)!
    for (const r of records) m.set(r.id, r)
  }

  /** Create or update records. Stamps updatedAt (and createdAt if missing). */
  async put<K extends CollectionName>(c: K, input: Collections[K] | Collections[K][]): Promise<Collections[K][]> {
    const now = this.clock()
    const records = (Array.isArray(input) ? input : [input]).map((r) => ({ ...r, createdAt: r.createdAt || now, updatedAt: now }))
    await this.writeRaw(c, records)
    this.emit()
    this.onLocalChange?.()
    return records
  }

  async update<K extends CollectionName>(c: K, id: string, patch: Partial<Collections[K]>): Promise<Collections[K]> {
    const cur = this.get(c, id)
    if (!cur) throw new Error(`Not found: ${c}/${id}`)
    const [r] = await this.put(c, { ...cur, ...patch, id } as Collections[K])
    return r
  }

  async remove(c: CollectionName, id: string): Promise<void> {
    const cur = this.maps.get(c)!.get(id)
    if (!cur) return
    await this.put(c, { ...cur, deleted: true } as never)
  }

  async updateProfile(patch: Partial<Profile>): Promise<void> {
    const m = this.getSnapshot().meta
    await this.put('meta', { ...m, profile: { ...m.profile, ...patch } })
  }

  async updateSettings(patch: Partial<Settings>): Promise<void> {
    const m = this.getSnapshot().meta
    await this.put('meta', { ...m, settings: { ...m.settings, ...patch } })
  }

  /** Device-only settings (sync bookkeeping): no re-stamp, no sync trigger. */
  async setDeviceSettings(patch: Partial<Settings>): Promise<void> {
    const m = this.getSnapshot().meta
    await this.writeRaw('meta', [{ ...m, settings: { ...m.settings, ...patch } }])
    this.emit()
  }

  /** Apply records that came from elsewhere (sync or import) without re-stamping them. */
  async applyRemote<K extends CollectionName>(c: K, records: Collections[K][]): Promise<number> {
    const plan = planMerge(this.all(c), records)
    if (plan.put.length) {
      await this.writeRaw(c, plan.put)
      this.emit()
    }
    return plan.put.length
  }

  /** Remove everything on this device (records and stored clips/frames), then re-seed. */
  async eraseAll(): Promise<void> {
    for (const f of this.all('footage')) {
      if (f.blobKey) await this.adapter.deleteBlob(f.blobKey)
      for (const m of f.moments) if (m.frameKey) await this.adapter.deleteBlob(m.frameKey)
    }
    for (const c of COLLECTION_NAMES) {
      await this.adapter.clear(c)
      this.maps.get(c)!.clear()
    }
    await this.load()
  }

  exportBackup(opts: { kind?: 'backup' | 'pack'; title?: string } = {}): Backup {
    const data: BackupData = {}
    for (const c of COLLECTION_NAMES) (data as Record<string, unknown>)[c] = this.all(c)
    return makeBackup(data, { ...opts, now: this.clock() })
  }

  async importBackup(backup: Backup, mode: 'merge' | 'replace', warnings: string[] = []): Promise<ImportSummary> {
    const summary: ImportSummary = { added: 0, updated: 0, unchanged: 0, warnings: [...warnings] }
    for (const c of COLLECTION_NAMES) {
      const incoming = backup.collections[c] as BaseRecord[] | undefined
      if (!incoming) continue
      if (c === 'meta') {
        // Profile facts merge; device settings (token, AI mode) are never overwritten by a file.
        const cur = this.getSnapshot().meta
        const inc = incoming[0] as MetaRecord | undefined
        if (inc) {
          const boards = [...cur.profile.boards]
          for (const b of inc.profile.boards ?? []) if (!boards.some((x) => x.id === b.id)) boards.push(b)
          const profile: Profile = { ...inc.profile, ...stripUndefined(cur.profile), boards, homeBreaks: [...new Set([...(cur.profile.homeBreaks ?? []), ...(inc.profile.homeBreaks ?? [])])] }
          if (mode === 'replace') Object.assign(profile, inc.profile, { boards: inc.profile.boards ?? [] })
          await this.writeRaw('meta', [{ ...cur, profile, updatedAt: this.clock() }])
          summary.updated++
        }
        continue
      }
      if (mode === 'replace') {
        await this.adapter.clear(c)
        this.maps.get(c)!.clear()
      }
      const plan = planMerge(this.all(c), incoming)
      await this.writeRaw(c, plan.put as Collections[typeof c][])
      summary.added += plan.added
      summary.updated += plan.updated
      summary.unchanged += plan.unchanged
    }
    this.emit()
    this.onLocalChange?.()
    return summary
  }
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '' && !(Array.isArray(v) && !v.length))) as Partial<T>
}
