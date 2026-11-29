import { useEffect, useSyncExternalStore } from 'react';
import { findRecipe } from './recipes';
import { createStore, type AppState } from './store';
import { WakeLockManager, type WakeLockLike, type WakeStatus } from './wakeLock';

/** The app's saved state and its wake lock: one of each, shared by all views. */

function safeStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

export const store = createStore(safeStorage());

export const wake = new WakeLockManager(
  (navigator as Navigator & { wakeLock?: WakeLockLike }).wakeLock,
  document,
);

export function useAppState(): AppState {
  return useSyncExternalStore(store.subscribe, store.get);
}

export function useWakeStatus(): WakeStatus {
  return useSyncExternalStore(wake.subscribe, wake.getStatus);
}

// ---- Routes: plain "#/…" links, so the iPhone back-swipe just works. ----

export type Route =
  | { name: 'recipes' }
  | { name: 'recipe' | 'prep' | 'cook'; id: string }
  | { name: 'shopping' };

export function parseRoute(hash: string): Route {
  const [, page, id] = hash.replace(/^#/, '').split('/');
  if (page === 'shopping') return { name: 'shopping' };
  if ((page === 'recipe' || page === 'prep' || page === 'cook') && id) {
    return { name: page, id: decodeURIComponent(id) };
  }
  return { name: 'recipes' };
}

function currentHash(): string {
  return window.location.hash;
}

function onHashChange(listener: () => void): () => void {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
}

export function useRoute(): Route {
  const hash = useSyncExternalStore(onHashChange, currentHash);
  useEffect(() => {
    // Remember where we are, and start each screen at the top.
    store.update((state) => (state.lastView === hash ? state : { ...state, lastView: hash }));
    window.scrollTo(0, 0);
  }, [hash]);
  return parseRoute(hash);
}

export function go(hash: string): void {
  window.location.hash = hash;
}

/**
 * iOS always opens a Home Screen app at its start page. If a shop or a cook
 * was under way, go straight back to it instead of the recipe list.
 */
export function resumeUnfinished(): void {
  if (parseRoute(currentHash()).name !== 'recipes') return;
  const { lastView, list } = store.get();
  const last = parseRoute(lastView);
  const resume =
    (last.name === 'shopping' && list.some((item) => !item.bought)) ||
    (last.name === 'cook' && !!findRecipe(last.id));
  if (resume) window.history.replaceState(null, '', lastView);
}
