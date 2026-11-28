import type { Terminable } from './lifecycle';

export type FrameCallback = (nowMs: number) => void;

export interface FrameScheduler {
  request(cb: (nowMs: number) => void): number;
  cancel(id: number): void;
}

export interface FrameLoop {
  subscribe(cb: FrameCallback): Terminable;
  readonly size: number;
}

function defaultScheduler(): FrameScheduler | undefined {
  if (
    typeof globalThis.requestAnimationFrame === 'function' &&
    typeof globalThis.cancelAnimationFrame === 'function'
  ) {
    return {
      request: (cb) => globalThis.requestAnimationFrame(cb),
      cancel: (id) => globalThis.cancelAnimationFrame(id),
    };
  }
  return undefined;
}

export function createFrameLoop(scheduler?: FrameScheduler): FrameLoop {
  const subscribers = new Set<FrameCallback>();
  let rafId: number | null = null;
  let scheduled = false;

  const activeScheduler = (): FrameScheduler | undefined => scheduler ?? defaultScheduler();

  const scheduleNext = (): void => {
    if (scheduled || subscribers.size === 0) {
      return;
    }
    const host = activeScheduler();
    if (!host) {
      return;
    }
    scheduled = true;
    rafId = host.request(tick);
  };

  const tick = (nowMs: number): void => {
    scheduled = false;
    rafId = null;
    for (const cb of [...subscribers]) {
      if (subscribers.has(cb)) {
        cb(nowMs);
      }
    }
    scheduleNext();
  };

  const cancelPending = (): void => {
    if (rafId !== null) {
      activeScheduler()?.cancel(rafId);
      rafId = null;
    }
    scheduled = false;
  };

  return {
    get size(): number {
      return subscribers.size;
    },
    subscribe(cb: FrameCallback): Terminable {
      const wasEmpty = subscribers.size === 0;
      subscribers.add(cb);
      if (wasEmpty) {
        scheduleNext();
      }
      let active = true;
      return {
        terminate() {
          if (!active) {
            return;
          }
          active = false;
          subscribers.delete(cb);
          if (subscribers.size === 0) {
            cancelPending();
          }
        },
      };
    },
  };
}

export const frameLoop = createFrameLoop();

export function subscribeFrame(cb: FrameCallback): Terminable {
  return frameLoop.subscribe(cb);
}
