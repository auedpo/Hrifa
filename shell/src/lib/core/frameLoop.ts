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

export const DEFAULT_MAX_FPS = 60;

export function createFrameLoop(
  scheduler?: FrameScheduler,
  options?: { maxFps?: number }
): FrameLoop {
  const subscribers = new Set<FrameCallback>();
  const maxFps = options?.maxFps ?? DEFAULT_MAX_FPS;
  // Subtract 0.5ms tolerance so native 60Hz vsync timestamps (~16.3-16.7ms) never skip frames.
  const minIntervalMs = maxFps > 0 ? 1000 / maxFps - 0.5 : 0;
  let rafId: number | null = null;
  let scheduled = false;
  let lastDispatchMs: number | null = null;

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
    if (lastDispatchMs !== null && minIntervalMs > 0 && nowMs - lastDispatchMs < minIntervalMs) {
      scheduleNext();
      return;
    }
    lastDispatchMs = nowMs;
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
    lastDispatchMs = null;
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
