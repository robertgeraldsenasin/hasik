/**
 * Small wrappers over device features, each one optional: when a browser doesn't
 * have the feature, the call quietly does nothing (ADR-0012).
 *
 * - Haptics: a short buzz for captures, extra turns and the end of a game, on
 *   touch devices only. Safari on iPhone has no Vibration API, so it stays silent.
 * - Wake lock: keeps a phone's screen on while it is the bot's turn or a long
 *   move is animating, so the game doesn't go dark mid-move.
 * - Share: the system share sheet where there is one (phones, Safari, Edge),
 *   otherwise the clipboard.
 */

const coarse = () => window.matchMedia?.('(pointer: coarse)').matches ?? false;

export type Buzz = 'tap' | 'capture' | 'extra' | 'win' | 'loss';

const PATTERNS: Readonly<Record<Buzz, number | number[]>> = {
  tap: 8,
  capture: [18, 40, 28],
  extra: [12, 60, 12],
  win: [30, 60, 30, 60, 80],
  loss: 60,
};

export function vibrate(kind: Buzz, enabled: boolean): void {
  if (!enabled || !coarse()) return;
  try {
    navigator.vibrate?.(PATTERNS[kind]);
  } catch {
    /* not supported, or blocked until the first tap */
  }
}

interface WakeLockSentinelLike {
  release(): Promise<void>;
  readonly released?: boolean;
}

/**
 * Holds a screen wake lock while `want(true)`. The browser drops the lock when the
 * tab is hidden, so it is taken again when the page becomes visible.
 */
export function createWakeLock() {
  let wanted = false;
  let lock: WakeLockSentinelLike | null = null;
  let pending = false;
  const api = (
    navigator as Navigator & {
      wakeLock?: { request(type: 'screen'): Promise<WakeLockSentinelLike> };
    }
  ).wakeLock;

  async function acquire() {
    if (!api || pending || (lock && !lock.released) || document.visibilityState !== 'visible')
      return;
    pending = true;
    try {
      lock = await api.request('screen');
      if (!wanted) void release();
    } catch {
      lock = null; // low battery, permissions policy, or not allowed in this frame
    } finally {
      pending = false;
    }
  }
  async function release() {
    const l = lock;
    lock = null;
    try {
      await l?.release();
    } catch {
      /* already released */
    }
  }
  const onVisible = () => {
    if (wanted) void acquire();
  };
  document.addEventListener('visibilitychange', onVisible);

  return {
    get supported() {
      return !!api;
    },
    want(on: boolean) {
      wanted = on;
      if (on) void acquire();
      else void release();
    },
    destroy() {
      wanted = false;
      document.removeEventListener('visibilitychange', onVisible);
      void release();
    },
  };
}

export type ShareOutcome = 'shared' | 'copied' | 'cancelled' | 'failed';

/** Share sheet if there is one, clipboard if not. */
export async function shareOrCopy(data: {
  title: string;
  text: string;
  url?: string;
}): Promise<ShareOutcome> {
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (typeof nav.share === 'function' && coarse() && (!nav.canShare || nav.canShare(data))) {
    try {
      await nav.share(data);
      return 'shared';
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled';
      // fall through to the clipboard
    }
  }
  try {
    await navigator.clipboard.writeText(data.url ? `${data.text} ${data.url}` : data.text);
    return 'copied';
  } catch {
    return 'failed';
  }
}
