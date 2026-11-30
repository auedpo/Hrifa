export interface TickerHandle {
  stop(): void;
  readonly mode: 'worker' | 'interval';
}

const WORKER_SCRIPT = `const timers = new Map();
self.onmessage = (event) => {
  const msg = event.data;
  if (!msg || typeof msg.id !== 'number') return;
  if (msg.cmd === 'start') {
    const prev = timers.get(msg.id);
    if (prev !== undefined) clearInterval(prev);
    timers.set(msg.id, setInterval(() => self.postMessage({ type: 'tick', id: msg.id }), msg.ms));
  } else if (msg.cmd === 'stop') {
    const prev = timers.get(msg.id);
    if (prev !== undefined) {
      clearInterval(prev);
      timers.delete(msg.id);
    }
  }
};
self.postMessage({ type: 'ready' });`;

const WARM_TIMEOUT_MS = 1000;

interface Subscriber {
  ms: number;
  onTick: () => void;
  fallbackToInterval(): void;
}

interface SharedWorkerHost {
  worker: Worker;
  ready: Promise<void>;
  subscribers: Map<number, Subscriber>;
  dispose(): void;
}

let sharedHost: SharedWorkerHost | null = null;
let nextTickerId = 1;

function canUseBlobWorker(): boolean {
  return (
    typeof Worker === 'function' &&
    typeof Blob === 'function' &&
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function'
  );
}

function getOrCreateSharedWorker(): SharedWorkerHost | null {
  if (sharedHost) {
    return sharedHost;
  }
  if (!canUseBlobWorker()) {
    return null;
  }
  let blobUrl: string | undefined;
  try {
    const blob = new Blob([WORKER_SCRIPT], { type: 'text/javascript' });
    blobUrl = URL.createObjectURL(blob);
    const worker = new Worker(blobUrl);
    const subscribers = new Map<number, Subscriber>();
    let settled = false;
    let readyTimer: ReturnType<typeof globalThis.setTimeout> | undefined;
    let resolveReady!: () => void;

    const revokeBlob = () => {
      if (blobUrl !== undefined) {
        URL.revokeObjectURL(blobUrl);
        blobUrl = undefined;
      }
    };

    const settleReady = () => {
      if (settled) {
        return;
      }
      settled = true;
      if (readyTimer !== undefined) {
        globalThis.clearTimeout(readyTimer);
        readyTimer = undefined;
      }
      resolveReady();
    };

    const ready = new Promise<void>((resolve) => {
      resolveReady = resolve;
      readyTimer = globalThis.setTimeout(settleReady, WARM_TIMEOUT_MS);
    });

    const host: SharedWorkerHost = {
      worker,
      ready,
      subscribers,
      dispose() {
        revokeBlob();
        settleReady();
        subscribers.clear();
        try {
          worker.terminate();
        } catch {
          // Ignore worker cleanup failures.
        }
        if (sharedHost === host) {
          sharedHost = null;
        }
      },
    };

    worker.onmessage = (event: MessageEvent) => {
      revokeBlob();
      const data = event.data as { type?: string; id?: number } | number | undefined;
      if (data && typeof data === 'object' && data.type === 'ready') {
        settleReady();
        return;
      }
      settleReady();
      if (data && typeof data === 'object' && typeof data.id === 'number') {
        subscribers.get(data.id)?.onTick();
        return;
      }
      // Compatibility fallback if a test mock posts a raw message without an id.
      for (const sub of Array.from(subscribers.values())) {
        sub.onTick();
      }
    };

    worker.onerror = () => {
      const active = Array.from(subscribers.values());
      host.dispose();
      for (const sub of active) {
        sub.fallbackToInterval();
      }
    };

    sharedHost = host;
    return host;
  } catch {
    if (blobUrl !== undefined) {
      URL.revokeObjectURL(blobUrl);
    }
    return null;
  }
}

/**
 * Warms up the single long-lived ticker Web Worker ahead of playback (e.g. during
 * `ToneAudioEngine.ensureReady()`) so Play sends a `start` message to an already-running worker
 * instead of spawning a new Worker thread on every Play.
 */
export async function warmWorkerTicker(): Promise<void> {
  const host = getOrCreateSharedWorker();
  if (!host) {
    return;
  }
  await host.ready;
}

/** Disposes the shared ticker worker singleton (intended for unit tests). */
export function resetWorkerTickerForTests(): void {
  sharedHost?.dispose();
  sharedHost = null;
  nextTickerId = 1;
}

/**
 * Schedules a fixed-cadence callback on the shared long-lived ticker Web Worker so background-tab
 * or main-thread timer throttling does not starve audio lookahead ticks. Falls back transparently
 * to `globalThis.setInterval` in Node/Vitest or environments where Blob Workers fail.
 */
export function createWorkerTicker(intervalMs: number, onTick: () => void): TickerHandle {
  const ms = Math.max(4, Math.round(intervalMs));
  let stopped = false;
  let fallbackId: ReturnType<typeof globalThis.setInterval> | undefined;

  const host = getOrCreateSharedWorker();
  if (host) {
    const id = nextTickerId;
    nextTickerId += 1;
    let activeMode: 'worker' | 'interval' = 'worker';

    // Bridge a cold or slow Worker boot: tick from the main thread until this ticker's first worker
    // tick arrives. If the worker never boots, this interval simply keeps ticking.
    let bootstrapId: ReturnType<typeof globalThis.setInterval> | undefined = globalThis.setInterval(
      () => {
        if (!stopped) {
          onTick();
        }
      },
      ms
    );
    const clearBootstrap = () => {
      if (bootstrapId !== undefined) {
        globalThis.clearInterval(bootstrapId);
        bootstrapId = undefined;
      }
    };

    const startFallbackInterval = () => {
      clearBootstrap();
      if (stopped || fallbackId !== undefined) {
        return;
      }
      activeMode = 'interval';
      fallbackId = globalThis.setInterval(() => {
        if (!stopped) {
          onTick();
        }
      }, ms);
    };

    host.subscribers.set(id, {
      ms,
      onTick: () => {
        clearBootstrap();
        if (!stopped) {
          onTick();
        }
      },
      fallbackToInterval: startFallbackInterval,
    });

    try {
      host.worker.postMessage({ cmd: 'start', id, ms });
    } catch {
      host.subscribers.delete(id);
      startFallbackInterval();
    }

    return {
      get mode() {
        return activeMode;
      },
      stop() {
        if (stopped) {
          return;
        }
        stopped = true;
        clearBootstrap();
        host.subscribers.delete(id);
        if (activeMode === 'worker' && sharedHost === host) {
          try {
            host.worker.postMessage({ cmd: 'stop', id });
          } catch {
            // Ignore postMessage failure if worker already exited.
          }
        }
        if (fallbackId !== undefined) {
          globalThis.clearInterval(fallbackId);
          fallbackId = undefined;
        }
      },
    };
  }

  fallbackId = globalThis.setInterval(() => {
    if (!stopped) {
      onTick();
    }
  }, ms);

  return {
    mode: 'interval',
    stop() {
      if (stopped) {
        return;
      }
      stopped = true;
      if (fallbackId !== undefined) {
        globalThis.clearInterval(fallbackId);
        fallbackId = undefined;
      }
    },
  };
}
