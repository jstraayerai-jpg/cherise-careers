// React wiring for the store, the AI endpoint status, sync, and toasts.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { AiStatus } from '../domain/aiContract'
import type { CoachData } from '../domain/coach'
import { httpTransport, type AiContext, type AiTransport } from './ai'
import type { DataSnapshot, Store } from './store'
import { SyncController, type SyncState } from './syncController'

interface Ctx {
  store: Store
  transport: AiTransport
  aiStatus: AiStatus | null
  refreshAi: () => Promise<AiStatus>
  sync: SyncController
}

const AppCtx = createContext<Ctx | null>(null)

export function AppDataProvider({ store, transport = httpTransport(), children }: { store: Store; transport?: AiTransport; children: ReactNode }) {
  const [aiStatus, setAiStatus] = useState<AiStatus | null>(null)
  const sync = useMemo(() => new SyncController(store), [store])
  const refreshAi = useCallback(async () => {
    const s = await transport.status()
    setAiStatus(s)
    return s
  }, [transport])
  useEffect(() => {
    void refreshAi()
  }, [refreshAi])
  useEffect(() => {
    void sync.start()
    return () => sync.stop()
  }, [sync])
  const value = useMemo(() => ({ store, transport, aiStatus, refreshAi, sync }), [store, transport, aiStatus, refreshAi, sync])
  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>
}

function useCtx(): Ctx {
  const c = useContext(AppCtx)
  if (!c) throw new Error('AppDataProvider missing')
  return c
}

export function useStore(): Store {
  return useCtx().store
}

export function useData(): DataSnapshot {
  const store = useStore()
  return useSyncExternalStore(store.subscribe, store.getSnapshot)
}

export function useCoachData(): CoachData {
  const d = useData()
  return useMemo(
    () => ({ sources: d.sources, items: d.items, skills: d.skills, objectives: d.objectives, sessions: d.sessions, profile: d.meta.profile }),
    [d.sources, d.items, d.skills, d.objectives, d.sessions, d.meta.profile],
  )
}

export function useAi(): { ctx: AiContext; status: AiStatus | null; refresh: () => Promise<AiStatus> } {
  const { transport, aiStatus, refreshAi } = useCtx()
  const settings = useData().meta.settings
  const ctx = useMemo(() => ({ transport, status: aiStatus, settings }), [transport, aiStatus, settings])
  return { ctx, status: aiStatus, refresh: refreshAi }
}

export function useSync(): { state: SyncState; controller: SyncController } {
  const { sync } = useCtx()
  const state = useSyncExternalStore(sync.subscribe, sync.getState)
  return { state, controller: sync }
}

// ---------- toasts ----------

type Toast = { id: number; text: string; tone: 'info' | 'error' }
const ToastCtx = createContext<(text: string, tone?: Toast['tone']) => void>(() => {})

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const n = useRef(0)
  const show = useCallback((text: string, tone: Toast['tone'] = 'info') => {
    const id = ++n.current
    setToasts((t) => [...t, { id, text, tone }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === 'error' ? 6000 : 3200)
  }, [])
  return (
    <ToastCtx.Provider value={show}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-50 flex flex-col items-center gap-2 px-4 pt-[calc(env(safe-area-inset-top)+12px)]" aria-live="polite">
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.tone === 'error' ? 'alert' : 'status'}
            className={`pointer-events-auto max-w-md rounded-2xl px-4 py-3 text-[15px] shadow-lg ${t.tone === 'error' ? 'bg-danger text-white' : 'bg-ink text-paper'}`}
          >
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  )
}

export function useToast() {
  return useContext(ToastCtx)
}

/** Run a store write and report failure instead of losing it silently. */
export function useSafeWrite() {
  const toast = useToast()
  return useCallback(
    async <T,>(fn: () => Promise<T>, ok?: string): Promise<T | undefined> => {
      try {
        const r = await fn()
        if (ok) toast(ok)
        return r
      } catch (e) {
        toast(`Could not save: ${e instanceof Error ? e.message : String(e)}`, 'error')
        return undefined
      }
    },
    [toast],
  )
}
