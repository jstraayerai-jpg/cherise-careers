// Runs sync when Supabase is configured and the surfer has signed in.
// Without configuration everything stays on this device and this is inert.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Store } from './store'
import { SupabaseRemote, syncOnce } from './sync'

export type SyncState =
  | { status: 'not_configured' }
  | { status: 'signed_out'; email?: string; linkSent?: boolean }
  | { status: 'idle' | 'syncing'; email: string; lastSyncAt?: string }
  | { status: 'error'; email?: string; message: string; lastSyncAt?: string }

const URL_ = import.meta.env.VITE_SUPABASE_URL as string | undefined
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
export const syncConfigured = Boolean(URL_ && KEY)

export class SyncController {
  private state: SyncState = { status: syncConfigured ? 'signed_out' : 'not_configured' }
  private listeners = new Set<() => void>()
  private client: SupabaseClient | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private running = false
  private cleanup: (() => void)[] = []

  constructor(private store: Store) {}

  subscribe = (l: () => void) => {
    this.listeners.add(l)
    return () => this.listeners.delete(l)
  }
  getState = () => this.state
  private set(s: SyncState) {
    this.state = s
    for (const l of this.listeners) l()
  }

  private async getClient(): Promise<SupabaseClient | null> {
    if (!syncConfigured) return null
    if (!this.client) {
      const { createClient } = await import('@supabase/supabase-js')
      this.client = createClient(URL_!, KEY!, { auth: { persistSession: true, detectSessionInUrl: true } })
    }
    return this.client
  }

  async start() {
    const client = await this.getClient()
    if (!client) return
    const { data } = await client.auth.getSession()
    const email = data.session?.user.email
    if (!email) return this.set({ status: 'signed_out' })
    this.set({ status: 'idle', email, lastSyncAt: this.store.getSnapshot().meta.settings.lastSyncAt })
    this.store.onLocalChange = () => this.schedule()
    const onFocus = () => this.schedule(500)
    window.addEventListener('focus', onFocus)
    window.addEventListener('online', onFocus)
    this.cleanup.push(() => window.removeEventListener('focus', onFocus), () => window.removeEventListener('online', onFocus))
    void this.syncNow()
  }

  stop() {
    for (const c of this.cleanup) c()
    this.cleanup = []
    if (this.timer) clearTimeout(this.timer)
    this.store.onLocalChange = undefined
  }

  schedule(ms = 4000) {
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.syncNow(), ms)
  }

  async syncNow() {
    const client = await this.getClient()
    if (!client || this.running) return
    const email = 'email' in this.state ? this.state.email : undefined
    if (!email) return
    this.running = true
    this.set({ status: 'syncing', email })
    try {
      const r = await syncOnce(this.store, new SupabaseRemote(client))
      this.set({ status: 'idle', email, lastSyncAt: r.at })
    } catch (e) {
      this.set({ status: 'error', email, message: e instanceof Error ? e.message : String(e), lastSyncAt: this.store.getSnapshot().meta.settings.lastSyncAt })
    } finally {
      this.running = false
    }
  }

  async signIn(email: string) {
    const client = await this.getClient()
    if (!client) return
    const { error } = await client.auth.signInWithOtp({ email, options: { emailRedirectTo: window.location.origin + '/settings', shouldCreateUser: true } })
    if (error) this.set({ status: 'error', email, message: error.message })
    else this.set({ status: 'signed_out', email, linkSent: true })
  }

  async signOut() {
    const client = await this.getClient()
    if (!client) return
    await client.auth.signOut()
    this.stop()
    this.set({ status: 'signed_out' })
  }
}
