export interface TickerHandle {
  stop(): void;
  readonly mode: 'worker' | 'interval';
}

const WORKER_SCRIPT = `let intervalId;
self.onmessage = (event) => {
  const msg = event.data;
  if (msg && msg.cmd === 'start') {
    if (intervalId !== undefined) clearInterval(intervalId);
    intervalId = setInterval(() => self.postMessage(0), msg.ms);
  } else if (msg && msg.cmd === 'stop') {
    if (intervalId !== undefined) {
      clearInterval(intervalId);
      intervalId = undefined;
    }
  }
};`;

/**
 * Schedules a fixed-cadence callback using a lightweight dedicated Web Worker so background-tab or
 * main-thread timer throttling does not starve audio lookahead ticks. Falls back transparently to
 * `globalThis.setInterval` in Node/Vitest or environments where Blob Workers are restricted.
 */
export function createWorkerTicker(intervalMs: number, onTick: () => void): TickerHandle {
  const ms = Math.max(4, Math.round(intervalMs));
  let stopped = false;
  let fallbackId: ReturnType<typeof globalThis.setInterval> | undefined;

  const canUseWorker =
    typeof Worker === 'function' &&
    typeof Blob === 'function' &&
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function';

  if (canUseWorker) {
    let blobUrl: string | undefined;
    try {
      const blob = new Blob([WORKER_SCRIPT], { type: 'text/javascript' });
      blobUrl = URL.createObjectURL(blob);
      const worker = new Worker(blobUrl);
      const revokeBlob = () => {
        if (blobUrl !== undefined) {
          URL.revokeObjectURL(blobUrl);
          blobUrl = undefined;
        }
      };

      let activeMode: 'worker' | 'interval' = 'worker';
      // Bridge the ~300–500 ms cold-start Web Worker thread spin-up with a temporary interval so
      // lookahead scheduling never starves on the first play after page load; cleared on first worker tick.
      let bootstrapId: ReturnType<typeof globalThis.setInterval> | undefined =
        globalThis.setInterval(() => {
          if (!stopped) {
            onTick();
          }
        }, ms);
      const clearBootstrap = () => {
        if (bootstrapId !== undefined) {
          globalThis.clearInterval(bootstrapId);
          bootstrapId = undefined;
        }
      };

      worker.onmessage = () => {
        // Revoke blob URL only after the worker has booted and posted its first tick,
        // preventing a cold-load fetch race on fresh page reload.
        revokeBlob();
        clearBootstrap();
        if (!stopped) {
          onTick();
        }
      };
      worker.onerror = () => {
        revokeBlob();
        clearBootstrap();
        try {
          worker.terminate();
        } catch {
          // Ignore worker cleanup failures.
        }
        if (!stopped && fallbackId === undefined) {
          activeMode = 'interval';
          fallbackId = globalThis.setInterval(() => {
            if (!stopped) {
              onTick();
            }
          }, ms);
        }
      };

      worker.postMessage({ cmd: 'start', ms });

      return {
        get mode() {
          return activeMode;
        },
        stop() {
          if (stopped) {
            return;
          }
          stopped = true;
          revokeBlob();
          clearBootstrap();
          try {
            worker.postMessage({ cmd: 'stop' });
          } catch {
            // Ignore postMessage failure if worker already exited.
          }
          try {
            worker.terminate();
          } catch {
            // Ignore terminate errors.
          }
          if (fallbackId !== undefined) {
            globalThis.clearInterval(fallbackId);
            fallbackId = undefined;
          }
        },
      };
    } catch {
      if (blobUrl !== undefined) {
        URL.revokeObjectURL(blobUrl);
      }
      // Fall through to setInterval fallback.
    }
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
