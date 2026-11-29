import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWorkerTicker } from './workerTicker';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('createWorkerTicker', () => {
  it('falls back to setInterval when Web Worker is unavailable and stops cleanly', () => {
    vi.useFakeTimers();
    const ticks = vi.fn();
    const handle = createWorkerTicker(25, ticks);

    expect(handle.mode).toBe('interval');
    vi.advanceTimersByTime(100);
    expect(ticks).toHaveBeenCalledTimes(4);

    handle.stop();
    vi.advanceTimersByTime(100);
    expect(ticks).toHaveBeenCalledTimes(4);
  });

  it('uses Worker messages, revokes the Blob URL, and falls back to interval on runtime worker error', () => {
    vi.useFakeTimers();
    const posted: unknown[] = [];
    const terminated = vi.fn();
    const workerRef: {
      current: {
        onmessage: ((event: MessageEvent) => void) | null;
        onerror: ((event: Event) => void) | null;
        postMessage: (msg: unknown) => void;
        terminate: () => void;
      } | null;
    } = { current: null };

    class MockWorker {
      onmessage: ((event: MessageEvent) => void) | null = null;
      onerror: ((event: Event) => void) | null = null;
      constructor(public scriptUrl: string) {
        workerRef.current = this;
      }
      postMessage(msg: unknown) {
        posted.push(msg);
      }
      terminate() {
        terminated();
      }
    }

    const createObjectURL = vi.fn(() => 'blob:mock-worker');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('Worker', MockWorker);
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });

    const ticks = vi.fn();
    const handle = createWorkerTicker(20, ticks);

    expect(handle.mode).toBe('worker');
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).not.toHaveBeenCalled();
    expect(posted[0]).toEqual({ cmd: 'start', ms: 20 });

    // Bootstrap interval keeps ticking while a cold-start Worker is still spinning up.
    vi.advanceTimersByTime(20);
    expect(ticks).toHaveBeenCalledTimes(1);

    workerRef.current?.onmessage?.({ data: 0 } as MessageEvent);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-worker');
    // Bootstrap interval is cleared once the worker takes over (advancing timers fires 0 extra ticks).
    vi.advanceTimersByTime(40);
    expect(ticks).toHaveBeenCalledTimes(2);

    workerRef.current?.onmessage?.({ data: 0 } as MessageEvent);
    expect(ticks).toHaveBeenCalledTimes(3);

    // Runtime worker failure switches cleanly to setInterval fallback without dropping ticks.
    workerRef.current?.onerror?.(new Event('error'));
    expect(terminated).toHaveBeenCalledTimes(1);
    expect(handle.mode).toBe('interval');
    vi.advanceTimersByTime(40);
    expect(ticks).toHaveBeenCalledTimes(5);

    handle.stop();
    vi.advanceTimersByTime(40);
    expect(ticks).toHaveBeenCalledTimes(5);
  });
});
