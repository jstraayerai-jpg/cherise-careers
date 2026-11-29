import { DEPTS, type ShopItem } from './types';

/**
 * Everything the app remembers on this phone. It is written to local storage
 * inside every update — not on a timer, not on exit — so a tap in the
 * supermarket is saved before the screen has even redrawn.
 */
export interface AppState {
  /** The one active shopping list. */
  list: ShopItem[];
  /** Pantry staple choices the user has made, by item key. */
  staples: Record<string, boolean>;
  /** The list as it was when "Finish shopping" was tapped, for Undo. */
  lastFinished: { items: ShopItem[]; at: number } | null;
  /** Where the user was, so an unfinished shop or cook resumes on reopen. */
  lastView: string;
  /** Ticked-off lines in cooking mode, for the recipe being cooked. */
  cook: { recipeId: string; done: string[] } | null;
}

export const STORAGE_KEY = 'my-kitchen:v1';

export function emptyState(): AppState {
  return { list: [], staples: {}, lastFinished: null, lastView: '', cook: null };
}

function isItem(value: unknown): value is ShopItem {
  const item = value as ShopItem;
  return (
    !!item &&
    typeof item.id === 'string' &&
    typeof item.key === 'string' &&
    typeof item.name === 'string' &&
    DEPTS.includes(item.dept) &&
    Array.isArray(item.parts) &&
    item.parts.every((part) => typeof part?.qty === 'string' && typeof part?.unit === 'string') &&
    typeof item.bought === 'boolean'
  );
}

/** Accepts saved or imported data, keeping only what is well-formed. */
export function sanitize(raw: unknown): AppState {
  const state = emptyState();
  if (!raw || typeof raw !== 'object') return state;
  const data = raw as Partial<AppState>;
  if (Array.isArray(data.list)) state.list = data.list.filter(isItem);
  if (data.staples && typeof data.staples === 'object') {
    for (const [key, value] of Object.entries(data.staples)) {
      if (typeof value === 'boolean') state.staples[key] = value;
    }
  }
  if (data.lastFinished && Array.isArray(data.lastFinished.items)) {
    state.lastFinished = {
      items: data.lastFinished.items.filter(isItem),
      at: Number(data.lastFinished.at) || 0,
    };
  }
  if (typeof data.lastView === 'string') state.lastView = data.lastView;
  if (data.cook && typeof data.cook.recipeId === 'string' && Array.isArray(data.cook.done)) {
    state.cook = { recipeId: data.cook.recipeId, done: data.cook.done.filter((d) => typeof d === 'string') };
  }
  return state;
}

export interface Store {
  get(): AppState;
  update(change: (state: AppState) => AppState): void;
  subscribe(listener: () => void): () => void;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

export function createStore(storage: StorageLike | undefined): Store {
  let state = emptyState();
  try {
    const saved = storage?.getItem(STORAGE_KEY);
    if (saved) state = sanitize(JSON.parse(saved));
  } catch {
    // Unreadable storage: start clean rather than fail to open.
  }
  const listeners = new Set<() => void>();

  return {
    get: () => state,
    update(change) {
      const next = change(state);
      if (next === state) return;
      state = next;
      try {
        storage?.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch {
        // Storage full or unavailable: keep going in memory.
      }
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** Finish shopping: clear the list, but keep it so the tap can be undone. */
export function finishShopping(state: AppState, now: number = Date.now()): AppState {
  if (state.list.length === 0) return state;
  return { ...state, list: [], lastFinished: { items: state.list, at: now } };
}

export function undoFinish(state: AppState): AppState {
  if (!state.lastFinished) return state;
  return { ...state, list: [...state.lastFinished.items, ...state.list], lastFinished: null };
}

/** A backup is the saved state plus a label saying what it is. */
export function exportBackup(state: AppState, now: Date = new Date()): string {
  return JSON.stringify({ app: 'my-kitchen', version: 1, exportedAt: now.toISOString(), state }, null, 2);
}

/** Reads a backup file. Throws if it is not one of ours. */
export function importBackup(text: string): AppState {
  const data = JSON.parse(text) as { app?: string; state?: unknown };
  if (data?.app !== 'my-kitchen' || !data.state) throw new Error('Not a My Kitchen backup');
  return sanitize(data.state);
}
