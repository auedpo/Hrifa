import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWorkerTicker, resetWorkerTickerForTests, warmWorkerTicker } from './workerTicker';

afterEach(() => {
  resetWorkerTickerForTests();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function stubMockWorker() {
  const posted: unknown[] = [];
  const terminated = vi.fn();
  let ctorCount = 0;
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
      ctorCount += 1;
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

  return {
    posted,
    terminated,
    getCtorCount: () => ctorCount,
    workerRef,
    createObjectURL,
    revokeObjectURL,
  };
}

describe('createWorkerTicker & warmWorkerTicker', () => {
  it('falls back to setInterval when Web Worker is unavailable and stops cleanly', async () => {
    vi.useFakeTimers();
    await warmWorkerTicker();

    const ticks = vi.fn();
    const handle = createWorkerTicker(25, ticks);

    expect(handle.mode).toBe('interval');
    vi.advanceTimersByTime(100);
    expect(ticks).toHaveBeenCalledTimes(4);

    handle.stop();
    vi.advanceTimersByTime(100);
    expect(ticks).toHaveBeenCalledTimes(4);
  });

  it('warms and reuses one long-lived Worker across start/stop cycles without terminating it', async () => {
    vi.useFakeTimers();
    const mock = stubMockWorker();

    let warmed = false;
    const warmPromise = warmWorkerTicker().then(() => {
      warmed = true;
    });
    expect(mock.getCtorCount()).toBe(1);
    expect(mock.createObjectURL).toHaveBeenCalledTimes(1);
    expect(mock.revokeObjectURL).not.toHaveBeenCalled();
    expect(warmed).toBe(false);

    mock.workerRef.current?.onmessage?.({ data: { type: 'ready' } } as MessageEvent);
    await warmPromise;
    expect(warmed).toBe(true);
    expect(mock.revokeObjectURL).toHaveBeenCalledWith('blob:mock-worker');

    // First Play reuses the already-warmed worker.
    const ticks1 = vi.fn();
    const handle1 = createWorkerTicker(20, ticks1);
    expect(handle1.mode).toBe('worker');
    expect(mock.getCtorCount()).toBe(1);
    expect(mock.posted[0]).toEqual({ cmd: 'start', id: 1, ms: 20 });

    mock.workerRef.current?.onmessage?.({ data: { type: 'tick', id: 1 } } as MessageEvent);
    mock.workerRef.current?.onmessage?.({ data: { type: 'tick', id: 1 } } as MessageEvent);
    expect(ticks1).toHaveBeenCalledTimes(2);

    handle1.stop();
    expect(mock.posted[1]).toEqual({ cmd: 'stop', id: 1 });
    expect(mock.terminated).not.toHaveBeenCalled();

    // Second Play reuses the same worker instead of spawning a new one.
    const ticks2 = vi.fn();
    const handle2 = createWorkerTicker(25, ticks2);
    expect(mock.getCtorCount()).toBe(1);
    expect(mock.posted[2]).toEqual({ cmd: 'start', id: 2, ms: 25 });

    mock.workerRef.current?.onmessage?.({ data: { type: 'tick', id: 2 } } as MessageEvent);
    expect(ticks1).toHaveBeenCalledTimes(2);
    expect(ticks2).toHaveBeenCalledTimes(1);

    handle2.stop();
    expect(mock.posted[3]).toEqual({ cmd: 'stop', id: 2 });
    expect(mock.terminated).not.toHaveBeenCalled();
  });

  it('bridges a slow worker boot with a main-thread interval until its first tick, with no double ticks', () => {
    vi.useFakeTimers();
    const mock = stubMockWorker();

    const ticks = vi.fn();
    const handle = createWorkerTicker(20, ticks);
    expect(handle.mode).toBe('worker');

    // Worker still booting: the bootstrap interval keeps scheduling alive.
    vi.advanceTimersByTime(60);
    expect(ticks).toHaveBeenCalledTimes(3);

    // First worker tick for this id: one tick, and the bootstrap interval stops.
    mock.workerRef.current?.onmessage?.({ data: { type: 'tick', id: 1 } } as MessageEvent);
    expect(ticks).toHaveBeenCalledTimes(4);
    vi.advanceTimersByTime(100);
    expect(ticks).toHaveBeenCalledTimes(4);

    mock.workerRef.current?.onmessage?.({ data: { type: 'tick', id: 1 } } as MessageEvent);
    expect(ticks).toHaveBeenCalledTimes(5);
    handle.stop();
  });

  it('keeps ticking from the interval when the worker never boots, and stops on stop()', () => {
    vi.useFakeTimers();
    stubMockWorker();

    const ticks = vi.fn();
    const handle = createWorkerTicker(25, ticks);
    vi.advanceTimersByTime(250);
    expect(ticks).toHaveBeenCalledTimes(10);

    handle.stop();
    vi.advanceTimersByTime(100);
    expect(ticks).toHaveBeenCalledTimes(10);
  });

  it('falls back active subscribers to setInterval on runtime worker error', () => {
    vi.useFakeTimers();
    const mock = stubMockWorker();

    const ticks = vi.fn();
    const handle = createWorkerTicker(20, ticks);
    expect(handle.mode).toBe('worker');

    mock.workerRef.current?.onmessage?.({ data: { type: 'tick', id: 1 } } as MessageEvent);
    expect(ticks).toHaveBeenCalledTimes(1);

    mock.workerRef.current?.onerror?.(new Event('error'));
    expect(mock.terminated).toHaveBeenCalledTimes(1);
    expect(handle.mode).toBe('interval');
    vi.advanceTimersByTime(40);
    expect(ticks).toHaveBeenCalledTimes(3);

    handle.stop();
    vi.advanceTimersByTime(40);
    expect(ticks).toHaveBeenCalledTimes(3);
  });
});
