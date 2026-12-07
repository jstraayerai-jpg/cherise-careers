// Optional cross-device sync. One remote table of records; last write wins on
// the record's own updatedAt; pulls page by a server-assigned cursor so clock
// differences between devices cannot hide changes. Footage files never sync.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { BaseRecord, CollectionName, MetaRecord } from '../domain/types'
import { COLLECTION_NAMES } from '../domain/types'
import type { Store } from './store'

export interface RemoteRecord {
  collection: CollectionName
  id: string
  data: BaseRecord
  /** Server time the row was last written; the pull cursor. */
  server_updated_at?: string
}

export interface RemoteStore {
  pull(cursor?: string): Promise<RemoteRecord[]>
  push(records: RemoteRecord[]): Promise<void>
}

export interface SyncResult {
  pulled: number
  pushed: number
  at: string
}

/** Device-only settings that must never leave or be overwritten by another device. */
function localOnly(meta: MetaRecord) {
  const { accessToken, lastSyncAt, syncCursor, lastPushAt, aiMode } = meta.settings
  return { accessToken, lastSyncAt, syncCursor, lastPushAt, aiMode }
}

export async function syncOnce(store: Store, remote: RemoteStore, now: () => string = () => store.now()): Promise<SyncResult> {
  const startedAt = now()
  const meta = store.getSnapshot().meta
  const { syncCursor, lastPushAt } = meta.settings
  const keep = localOnly(meta)

  // 1. Pull and apply what is newer.
  const incoming = await remote.pull(syncCursor)
  let pulled = 0
  let cursor = syncCursor
  for (const c of COLLECTION_NAMES) {
    let rows = incoming.filter((r) => r.collection === c).map((r) => r.data)
    if (c === 'meta') rows = rows.map((m) => ({ ...(m as MetaRecord), settings: { ...(m as MetaRecord).settings, ...keep } }))
    if (rows.length) pulled += await store.applyRemote(c, rows as never)
  }
  for (const r of incoming) if (r.server_updated_at && (!cursor || r.server_updated_at > cursor)) cursor = r.server_updated_at

  // 2. Push local changes since the last push that the pull did not supersede.
  const remoteById = new Map(incoming.map((r) => [`${r.collection}:${r.id}`, r.data.updatedAt]))
  const outgoing: RemoteRecord[] = []
  for (const c of COLLECTION_NAMES) {
    for (const rec of store.all(c)) {
      if (lastPushAt && rec.updatedAt <= lastPushAt) continue
      const theirs = remoteById.get(`${c}:${rec.id}`)
      // Skip what the remote already holds (same or newer): no echo of pulled records.
      if (theirs && theirs >= rec.updatedAt) continue
      let data: BaseRecord = rec
      if (c === 'meta') {
        const m = rec as MetaRecord
        data = { ...m, settings: { ...m.settings, accessToken: undefined, lastSyncAt: undefined, syncCursor: undefined, lastPushAt: undefined } } as MetaRecord
      }
      outgoing.push({ collection: c, id: rec.id, data })
    }
  }
  if (outgoing.length) await remote.push(outgoing)

  // Bookkeeping is device-local: written without re-stamping or triggering another sync.
  await store.setDeviceSettings({ syncCursor: cursor, lastPushAt: startedAt, lastSyncAt: startedAt })
  return { pulled, pushed: outgoing.length, at: startedAt }
}

export const SYNC_TABLE = 'surflab_records'

export class SupabaseRemote implements RemoteStore {
  constructor(private client: SupabaseClient) {}

  async pull(cursor?: string): Promise<RemoteRecord[]> {
    const out: RemoteRecord[] = []
    const page = 500
    for (let from = 0; ; from += page) {
      let q = this.client.from(SYNC_TABLE).select('collection,id,data,server_updated_at').order('server_updated_at', { ascending: true }).range(from, from + page - 1)
      if (cursor) q = q.gt('server_updated_at', cursor)
      const { data, error } = await q
      if (error) throw new Error(`Sync pull failed: ${error.message}`)
      out.push(...((data ?? []) as RemoteRecord[]))
      if (!data || data.length < page) break
    }
    return out
  }

  async push(records: RemoteRecord[]): Promise<void> {
    const { data: auth } = await this.client.auth.getUser()
    if (!auth.user) throw new Error('Sign in to sync.')
    for (let i = 0; i < records.length; i += 200) {
      const chunk = records.slice(i, i + 200).map((r) => ({
        user_id: auth.user!.id,
        collection: r.collection,
        id: r.id,
        data: r.data,
        updated_at: r.data.updatedAt,
        deleted: !!r.data.deleted,
      }))
      const { error } = await this.client.from(SYNC_TABLE).upsert(chunk, { onConflict: 'user_id,collection,id' })
      if (error) throw new Error(`Sync push failed: ${error.message}`)
    }
  }
}
