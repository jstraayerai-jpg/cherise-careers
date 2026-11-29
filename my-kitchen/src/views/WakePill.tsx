import { useWakeStatus, wake } from '../lib/app';
import type { WakeStatus } from '../lib/wakeLock';

// "Screen awake" appears for one status only: a wake lock that is really held.
const LABELS: Record<WakeStatus, string> = {
  active: 'Screen awake',
  pending: 'Starting…',
  blocked: 'Tap to keep awake',
  off: 'Screen can lock',
  unsupported: 'Screen will lock',
};

const HINTS: Partial<Record<WakeStatus, string>> = {
  blocked:
    'iOS would not keep the screen on — usually Low Power Mode or a low battery. Tap the button above to try again.',
  unsupported:
    'This browser cannot keep the screen on. On iPhone, update to iOS 18.4 or later and open My Kitchen from its Home Screen icon.',
};

/** Indicator and on/off switch in one. Shown only in shopping and cooking mode. */
export function WakePill() {
  const status = useWakeStatus();
  return (
    <button
      type="button"
      className={`wake wake-${status}`}
      onClick={() => wake.toggle()}
      disabled={status === 'unsupported'}
      aria-pressed={status === 'active'}
      aria-label={`${LABELS[status]}. Keep screen awake: ${status === 'active' ? 'on' : 'off'}`}
    >
      <span className="wake-dot" aria-hidden="true" />
      {LABELS[status]}
    </button>
  );
}

/** One line of explanation, only when the screen cannot be kept awake. */
export function WakeHint() {
  const hint = HINTS[useWakeStatus()];
  return hint ? <p className="wake-hint">{hint}</p> : null;
}
