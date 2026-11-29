/**
 * Keeps the screen awake in shopping and cooking mode.
 *
 * One manager owns at most one wake lock. Views say whether they *want* the
 * screen awake (`setWanted`); the manager does the requesting, the releasing,
 * and the re-requesting after iOS takes the lock away (app switch, screen
 * lock, low power). `status` is only ever "active" while a live, unreleased
 * lock is actually held — the indicator in the UI reads straight from it.
 */

export type WakeStatus =
  /** Not held: no mode needs it, or the user switched it off. */
  | 'off'
  /** A live wake lock is held right now. */
  | 'active'
  /** Asked for, not confirmed yet (request in flight, or app in background). */
  | 'pending'
  /** The system refused or took it away. A tap will try again. */
  | 'blocked'
  /** This browser has no Screen Wake Lock API. */
  | 'unsupported';

export interface SentinelLike {
  readonly released: boolean;
  release(): Promise<void>;
  addEventListener(type: 'release', listener: () => void): void;
}

export interface WakeLockLike {
  request(type: 'screen'): Promise<SentinelLike>;
}

export interface DocumentLike {
  readonly visibilityState: string;
  addEventListener(type: 'visibilitychange', listener: () => void): void;
}

/** A lock that dies sooner than this is not worth re-requesting in a loop. */
const INSTANT_RELEASE_MS = 1000;

export class WakeLockManager {
  private sentinel: SentinelLike | null = null;
  private acquiredAt = 0;
  private requesting = false;
  private wanted = false;
  private userOff = false;
  private status: WakeStatus;
  private listeners = new Set<() => void>();

  constructor(
    private readonly wakeLock: WakeLockLike | undefined,
    private readonly doc: DocumentLike,
    private readonly now: () => number = Date.now,
  ) {
    this.status = wakeLock ? 'off' : 'unsupported';
    doc.addEventListener('visibilitychange', () => {
      if (this.doc.visibilityState === 'visible') this.retry();
    });
  }

  getStatus = (): WakeStatus => this.status;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Called when entering (true) or leaving (false) shopping or cooking mode. */
  setWanted(wanted: boolean): void {
    if (wanted === this.wanted) return;
    this.wanted = wanted;
    this.userOff = false; // the manual "off" only lasts for one visit
    this.sync();
  }

  /** The manual switch. Also the one-tap fallback when a request was refused. */
  toggle(): void {
    if (!this.wanted) return;
    if (this.userOff) this.userOff = false;
    else if (this.sentinel) this.userOff = true;
    this.sync();
  }

  /** Ask again if we should be holding a lock but are not. Safe to call often. */
  retry(): void {
    if (this.shouldHold()) this.acquire();
  }

  private shouldHold(): boolean {
    return this.wanted && !this.userOff;
  }

  private sync(): void {
    if (this.shouldHold()) this.acquire();
    else this.release();
  }

  private acquire(): void {
    if (!this.wakeLock) return this.setStatus('unsupported');
    if (this.sentinel && !this.sentinel.released) return; // already held
    if (this.requesting) return; // never two requests at once
    this.sentinel = null;

    // A hidden page cannot hold a wake lock; visibilitychange will bring us back.
    if (this.doc.visibilityState !== 'visible') return this.setStatus('pending');

    this.requesting = true;
    this.setStatus('pending');
    let request: Promise<SentinelLike>;
    try {
      request = this.wakeLock.request('screen');
    } catch (error) {
      request = Promise.reject(error);
    }
    request.then(
      (sentinel) => {
        this.requesting = false;
        if (!this.shouldHold()) {
          // The user left the mode while the request was in flight.
          sentinel.release().catch(() => {});
          return this.setStatus('off');
        }
        if (sentinel.released) return this.setStatus('blocked');
        this.sentinel = sentinel;
        this.acquiredAt = this.now();
        sentinel.addEventListener('release', () => this.onReleased(sentinel));
        this.setStatus('active');
      },
      () => {
        // Refused: low power mode, low battery, page not visible, and so on.
        this.requesting = false;
        this.setStatus(this.shouldHold() ? 'blocked' : 'off');
      },
    );
  }

  /** The system (not us) released the lock. */
  private onReleased(sentinel: SentinelLike): void {
    if (this.sentinel !== sentinel) return; // one we let go of ourselves
    this.sentinel = null;
    if (!this.shouldHold()) return this.setStatus('off');
    if (this.doc.visibilityState !== 'visible') return this.setStatus('pending');
    if (this.now() - this.acquiredAt < INSTANT_RELEASE_MS) return this.setStatus('blocked');
    this.acquire();
  }

  private release(): void {
    const sentinel = this.sentinel;
    this.sentinel = null;
    if (sentinel && !sentinel.released) sentinel.release().catch(() => {});
    if (!this.requesting) this.setStatus(this.wakeLock ? 'off' : 'unsupported');
  }

  private setStatus(status: WakeStatus): void {
    if (status === this.status) return;
    this.status = status;
    for (const listener of this.listeners) listener();
  }
}
