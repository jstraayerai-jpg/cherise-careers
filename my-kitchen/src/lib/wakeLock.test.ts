import { beforeEach, describe, expect, it } from 'vitest';
import { WakeLockManager, type SentinelLike } from './wakeLock';

/** Stand-ins for navigator.wakeLock and document, driven by the tests. */
class FakeSentinel implements SentinelLike {
  released = false;
  private listeners: (() => void)[] = [];
  addEventListener(_type: 'release', listener: () => void) {
    this.listeners.push(listener);
  }
  async release() {
    this.systemRelease();
  }
  /** What iOS does when the app is hidden or the system takes the lock back. */
  systemRelease() {
    if (this.released) return;
    this.released = true;
    this.listeners.forEach((listener) => listener());
  }
}

class FakeWakeLock {
  requests = 0;
  sentinels: FakeSentinel[] = [];
  refuse = false;
  private waiting: (() => void)[] = [];
  hold = false;

  request(_type: 'screen'): Promise<SentinelLike> {
    this.requests += 1;
    return new Promise((resolve, reject) => {
      const settle = () => {
        if (this.refuse) return reject(new DOMException('refused', 'NotAllowedError'));
        const sentinel = new FakeSentinel();
        this.sentinels.push(sentinel);
        resolve(sentinel);
      };
      if (this.hold) this.waiting.push(settle);
      else settle();
    });
  }
  settle() {
    this.waiting.splice(0).forEach((run) => run());
  }
  get live() {
    return this.sentinels.filter((sentinel) => !sentinel.released).length;
  }
}

class FakeDocument {
  visibilityState = 'visible';
  private listeners: (() => void)[] = [];
  addEventListener(_type: 'visibilitychange', listener: () => void) {
    this.listeners.push(listener);
  }
  show(visible: boolean) {
    this.visibilityState = visible ? 'visible' : 'hidden';
    this.listeners.forEach((listener) => listener());
  }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('wake lock lifecycle', () => {
  let lock: FakeWakeLock;
  let doc: FakeDocument;
  let clock: number;
  let wake: WakeLockManager;

  beforeEach(() => {
    lock = new FakeWakeLock();
    doc = new FakeDocument();
    clock = 0;
    wake = new WakeLockManager(lock, doc, () => clock);
  });

  it('holds nothing until a mode asks for it', () => {
    expect(wake.getStatus()).toBe('off');
    expect(lock.requests).toBe(0);
  });

  it('requests a lock on entering a mode and reports active only once it is held', async () => {
    lock.hold = true;
    wake.setWanted(true);
    expect(wake.getStatus()).toBe('pending');
    lock.settle();
    await tick();
    expect(wake.getStatus()).toBe('active');
    expect(lock.live).toBe(1);
  });

  it('releases the lock on leaving the mode', async () => {
    wake.setWanted(true);
    await tick();
    wake.setWanted(false);
    expect(wake.getStatus()).toBe('off');
    expect(lock.live).toBe(0);
  });

  it('never makes duplicate requests', async () => {
    lock.hold = true;
    wake.setWanted(true);
    wake.setWanted(true);
    wake.retry();
    wake.retry();
    expect(lock.requests).toBe(1);
    lock.settle();
    await tick();
    wake.retry();
    wake.setWanted(true);
    expect(lock.requests).toBe(1);
    expect(lock.live).toBe(1);
  });

  it('lets go of a lock that arrives after the mode was left', async () => {
    lock.hold = true;
    wake.setWanted(true);
    wake.setWanted(false);
    lock.settle();
    await tick();
    expect(wake.getStatus()).toBe('off');
    expect(lock.live).toBe(0);
  });

  it('reacquires when the app comes back to the foreground', async () => {
    wake.setWanted(true);
    await tick();
    clock = 60_000;

    doc.visibilityState = 'hidden';
    lock.sentinels[0].systemRelease(); // iOS drops the lock as the app is hidden
    doc.show(false);
    expect(wake.getStatus()).toBe('pending');
    expect(lock.requests).toBe(1);

    doc.show(true);
    await tick();
    expect(wake.getStatus()).toBe('active');
    expect(lock.requests).toBe(2);
    expect(lock.live).toBe(1);
  });

  it('does not reacquire in the foreground after the mode was left', async () => {
    wake.setWanted(true);
    await tick();
    wake.setWanted(false);
    doc.show(false);
    doc.show(true);
    await tick();
    expect(lock.requests).toBe(1);
    expect(wake.getStatus()).toBe('off');
  });

  it('reacquires when the system releases the lock while the app is still open', async () => {
    wake.setWanted(true);
    await tick();
    clock = 60_000;
    lock.sentinels[0].systemRelease();
    await tick();
    expect(wake.getStatus()).toBe('active');
    expect(lock.requests).toBe(2);
  });

  it('stops instead of looping when a lock is taken back at once', async () => {
    wake.setWanted(true);
    await tick();
    clock = 100;
    lock.sentinels[0].systemRelease();
    await tick();
    expect(wake.getStatus()).toBe('blocked');
    expect(lock.requests).toBe(1);
  });

  it('reports blocked, never active, when the request is refused — and a tap retries', async () => {
    lock.refuse = true; // e.g. Low Power Mode
    wake.setWanted(true);
    await tick();
    expect(wake.getStatus()).toBe('blocked');

    lock.refuse = false;
    wake.toggle(); // the one-tap fallback
    await tick();
    expect(wake.getStatus()).toBe('active');
  });

  it('survives a request that throws instead of rejecting', async () => {
    lock.request = () => {
      throw new Error('boom');
    };
    wake.setWanted(true);
    await tick();
    expect(wake.getStatus()).toBe('blocked');
  });

  it('manual toggle turns the lock off and on again', async () => {
    wake.setWanted(true);
    await tick();
    wake.toggle();
    expect(wake.getStatus()).toBe('off');
    expect(lock.live).toBe(0);

    doc.show(false);
    doc.show(true); // switched off by hand: coming back must not turn it on
    await tick();
    expect(lock.requests).toBe(1);

    wake.toggle();
    await tick();
    expect(wake.getStatus()).toBe('active');
  });

  it('switching it off by hand only lasts for that visit', async () => {
    wake.setWanted(true);
    await tick();
    wake.toggle();
    wake.setWanted(false);
    wake.setWanted(true);
    await tick();
    expect(wake.getStatus()).toBe('active');
  });

  it('waits for the foreground if a mode is entered while hidden', async () => {
    doc.visibilityState = 'hidden';
    wake.setWanted(true);
    expect(wake.getStatus()).toBe('pending');
    expect(lock.requests).toBe(0);
    doc.show(true);
    await tick();
    expect(wake.getStatus()).toBe('active');
  });

  it('says unsupported when the browser has no wake lock', () => {
    const none = new WakeLockManager(undefined, doc);
    none.setWanted(true);
    none.toggle();
    expect(none.getStatus()).toBe('unsupported');
  });

  it('tells listeners about every change', async () => {
    const seen: string[] = [];
    wake.subscribe(() => seen.push(wake.getStatus()));
    wake.setWanted(true);
    await tick();
    wake.setWanted(false);
    expect(seen).toEqual(['pending', 'active', 'off']);
  });
});
