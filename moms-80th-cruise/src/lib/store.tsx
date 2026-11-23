import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { DEFAULT_SETTINGS, type BudgetSettings } from './budget'
import { DEFAULT_WEIGHTS, type Weights } from './scoring'

/* ------------------------------------------------------------------
   Family state: favourites, notes, compare list, weights, budget
   settings and decision-mode answers. Saved in this browser only
   (localStorage). A share link encodes the same state in the URL so
   another person can open the exact same view — it is a snapshot,
   not a live sync.
   ------------------------------------------------------------------ */

export interface DecisionAnswers {
  excited: string[]
  luxury: 'relaxed' | 'premium' | 'luxury' | null
  croatia: 'essential' | 'bonus' | 'not-needed' | null
  childcare: 'essential' | 'helpful' | 'not-needed' | null
  spend: 'under-30' | '30-35' | 'up-to-40' | 'flexible' | null
  favorite: string | null
}

export interface FamilyState {
  favorites: string[]
  notes: Record<string, string>
  compare: string[]
  weights: Weights
  budget: BudgetSettings
  decision: DecisionAnswers
  textSize: 'normal' | 'large' | 'xl'
  checklist: Record<string, boolean>
}

export const DEFAULT_DECISION: DecisionAnswers = {
  excited: [],
  luxury: null,
  croatia: null,
  childcare: null,
  spend: null,
  favorite: null,
}

const DEFAULT_STATE: FamilyState = {
  favorites: [],
  notes: {},
  compare: [],
  weights: DEFAULT_WEIGHTS,
  budget: DEFAULT_SETTINGS,
  decision: DEFAULT_DECISION,
  textSize: 'normal',
  checklist: {},
}

const KEY = 'moms80-cruise-state-v1'

function safeLoad(): FamilyState {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return DEFAULT_STATE
    return merge(JSON.parse(raw))
  } catch {
    return DEFAULT_STATE
  }
}

function merge(partial: Partial<FamilyState>): FamilyState {
  return {
    ...DEFAULT_STATE,
    ...partial,
    weights: { ...DEFAULT_WEIGHTS, ...(partial.weights ?? {}) },
    budget: { ...DEFAULT_SETTINGS, ...(partial.budget ?? {}) },
    decision: { ...DEFAULT_DECISION, ...(partial.decision ?? {}) },
    notes: { ...(partial.notes ?? {}) },
    checklist: { ...(partial.checklist ?? {}) },
    favorites: Array.isArray(partial.favorites) ? partial.favorites : [],
    compare: Array.isArray(partial.compare) ? partial.compare.slice(0, 3) : [],
  }
}

/* Share links: base64url(JSON) in ?s= on the hash route */
export function encodeState(s: FamilyState): string {
  const json = JSON.stringify(s)
  const b64 = btoa(unescape(encodeURIComponent(json)))
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
export function decodeState(code: string): FamilyState | null {
  try {
    const b64 = code.replace(/-/g, '+').replace(/_/g, '/')
    const json = decodeURIComponent(escape(atob(b64)))
    return merge(JSON.parse(json))
  } catch {
    return null
  }
}

interface Ctx {
  state: FamilyState
  set: (fn: (s: FamilyState) => FamilyState) => void
  toggleFavorite: (id: string) => void
  toggleCompare: (id: string) => boolean
  setNote: (id: string, text: string) => void
  reset: () => void
  importState: (s: FamilyState) => void
}

const StoreContext = createContext<Ctx | null>(null)

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<FamilyState>(() => safeLoad())

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(state))
    } catch {
      /* storage unavailable (private mode) — the site still works for this visit */
    }
    document.documentElement.dataset.textsize = state.textSize
  }, [state])

  const set = useCallback((fn: (s: FamilyState) => FamilyState) => setState((s) => fn(s)), [])

  const value = useMemo<Ctx>(
    () => ({
      state,
      set,
      toggleFavorite: (id) =>
        setState((s) => ({
          ...s,
          favorites: s.favorites.includes(id) ? s.favorites.filter((f) => f !== id) : [...s.favorites, id],
        })),
      toggleCompare: (id) => {
        let ok = true
        setState((s) => {
          if (s.compare.includes(id)) return { ...s, compare: s.compare.filter((c) => c !== id) }
          if (s.compare.length >= 3) {
            ok = false
            return s
          }
          return { ...s, compare: [...s.compare, id] }
        })
        return ok
      },
      setNote: (id, text) => setState((s) => ({ ...s, notes: { ...s.notes, [id]: text } })),
      reset: () => setState(DEFAULT_STATE),
      importState: (s) => setState(merge(s)),
    }),
    [state, set],
  )

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useStore() {
  const ctx = useContext(StoreContext)
  if (!ctx) throw new Error('useStore must be used inside StoreProvider')
  return ctx
}
