// Device persistence. IndexedDB in the browser; an in-memory adapter for tests.
import type { CollectionName, Collections } from '../domain/types'
import { COLLECTION_NAMES } from '../domain/types'

export interface StorageAdapter {
  getAll<K extends CollectionName>(name: K): Promise<Collections[K][]>
  put<K extends CollectionName>(name: K, records: Collections[K][]): Promise<void>
  clear(name: CollectionName): Promise<void>
  getBlob(key: string): Promise<Blob | undefined>
  putBlob(key: string, blob: Blob): Promise<void>
  deleteBlob(key: string): Promise<void>
}

const DB_NAME = 'surflab'
const DB_VERSION = 1
const BLOBS = 'blobs'

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error ?? new Error('Transaction aborted'))
  })
}

export class IndexedDbAdapter implements StorageAdapter {
  private dbp: Promise<IDBDatabase>

  constructor(factory: IDBFactory = indexedDB, name = DB_NAME) {
    this.dbp = new Promise((resolve, reject) => {
      const open = factory.open(name, DB_VERSION)
      open.onupgradeneeded = () => {
        const db = open.result
        for (const c of COLLECTION_NAMES) if (!db.objectStoreNames.contains(c)) db.createObjectStore(c, { keyPath: 'id' })
        if (!db.objectStoreNames.contains(BLOBS)) db.createObjectStore(BLOBS)
      }
      open.onsuccess = () => resolve(open.result)
      open.onerror = () => reject(open.error ?? new Error('Could not open the on-device database'))
      open.onblocked = () => reject(new Error('The database is open in another tab with an older version. Close other SurfLab tabs.'))
    })
  }

  async getAll<K extends CollectionName>(name: K): Promise<Collections[K][]> {
    const db = await this.dbp
    return req(db.transaction(name, 'readonly').objectStore(name).getAll()) as Promise<Collections[K][]>
  }

  async put<K extends CollectionName>(name: K, records: Collections[K][]): Promise<void> {
    if (!records.length) return
    const db = await this.dbp
    const tx = db.transaction(name, 'readwrite')
    const store = tx.objectStore(name)
    for (const r of records) store.put(r)
    await done(tx)
  }

  async clear(name: CollectionName): Promise<void> {
    const db = await this.dbp
    const tx = db.transaction(name, 'readwrite')
    tx.objectStore(name).clear()
    await done(tx)
  }

  async getBlob(key: string): Promise<Blob | undefined> {
    const db = await this.dbp
    return req(db.transaction(BLOBS, 'readonly').objectStore(BLOBS).get(key)) as Promise<Blob | undefined>
  }

  async putBlob(key: string, blob: Blob): Promise<void> {
    const db = await this.dbp
    const tx = db.transaction(BLOBS, 'readwrite')
    tx.objectStore(BLOBS).put(blob, key)
    await done(tx)
  }

  async deleteBlob(key: string): Promise<void> {
    const db = await this.dbp
    const tx = db.transaction(BLOBS, 'readwrite')
    tx.objectStore(BLOBS).delete(key)
    await done(tx)
  }
}

export class MemoryAdapter implements StorageAdapter {
  private data = new Map<string, Map<string, unknown>>()
  private blobs = new Map<string, Blob>()
  /** Set to make the next write fail (for error-state tests). */
  failNextWrite = false

  private coll(name: string) {
    if (!this.data.has(name)) this.data.set(name, new Map())
    return this.data.get(name)!
  }
  async getAll<K extends CollectionName>(name: K): Promise<Collections[K][]> {
    return [...this.coll(name).values()].map((r) => structuredClone(r)) as Collections[K][]
  }
  async put<K extends CollectionName>(name: K, records: Collections[K][]): Promise<void> {
    if (this.failNextWrite) {
      this.failNextWrite = false
      throw new Error('Simulated storage failure')
    }
    for (const r of records) this.coll(name).set(r.id, structuredClone(r))
  }
  async clear(name: CollectionName): Promise<void> {
    this.coll(name).clear()
  }
  async getBlob(key: string) {
    return this.blobs.get(key)
  }
  async putBlob(key: string, blob: Blob) {
    this.blobs.set(key, blob)
  }
  async deleteBlob(key: string) {
    this.blobs.delete(key)
  }
}
