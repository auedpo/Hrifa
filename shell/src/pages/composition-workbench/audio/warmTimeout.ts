/** Longest Play waits for any one voice to finish loading before moving on. */
export const VOICE_WARM_TIMEOUT_MS = 8000;

export interface WarmTimers {
  setTimeout(handler: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

const defaultTimers: WarmTimers = {
  setTimeout: (handler, ms) => globalThis.setTimeout(handler, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as number),
};

/**
 * Resolves when `task` settles or after `timeoutMs`, whichever comes first. A timeout logs a warning
 * naming `label` and resolves, so one hung voice load never blocks Play.
 */
export function withWarmTimeout(
  task: Promise<unknown>,
  label: string,
  timeoutMs: number = VOICE_WARM_TIMEOUT_MS,
  timers: WarmTimers = defaultTimers
): Promise<unknown> {
  return new Promise((resolve) => {
    const handle = timers.setTimeout(() => {
      // eslint-disable-next-line no-console
      console.warn(`Voice warm-up timed out after ${timeoutMs} ms: ${label}`);
      resolve(undefined);
    }, timeoutMs);
    const done = () => {
      timers.clearTimeout(handle);
      resolve(undefined);
    };
    task.then(done, done);
  });
}
