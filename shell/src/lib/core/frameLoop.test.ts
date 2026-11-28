import { describe, expect, it, vi } from 'vitest';
import { createFrameLoop, type FrameScheduler } from './frameLoop';

function createFakeScheduler(): {
  scheduler: FrameScheduler;
  flush: (nowMs: number) => void;
  pendingCount: () => number;
  cancelledIds: number[];
} {
  let nextId = 1;
  const callbacks = new Map<number, (nowMs: number) => void>();
  const cancelledIds: number[] = [];

  return {
    scheduler: {
      request(cb) {
        const id = nextId;
        nextId += 1;
        callbacks.set(id, cb);
        return id;
      },
      cancel(id) {
        cancelledIds.push(id);
        callbacks.delete(id);
      },
    },
    flush(nowMs) {
      const entries = [...callbacks.entries()];
      callbacks.clear();
      for (const [, cb] of entries) {
        cb(nowMs);
      }
    },
    pendingCount: () => callbacks.size,
    cancelledIds,
  };
}

describe('frameLoop', () => {
  it('starts on 0->1 subscriber and cancels on 1->0', () => {
    const fake = createFakeScheduler();
    const loop = createFrameLoop(fake.scheduler);

    expect(loop.size).toBe(0);
    expect(fake.pendingCount()).toBe(0);

    const a = vi.fn();
    const b = vi.fn();
    const subA = loop.subscribe(a);
    const subB = loop.subscribe(b);

    expect(loop.size).toBe(2);
    expect(fake.pendingCount()).toBe(1);

    fake.flush(16.7);
    expect(a).toHaveBeenCalledWith(16.7);
    expect(b).toHaveBeenCalledWith(16.7);
    expect(fake.pendingCount()).toBe(1);

    subA.terminate();
    expect(loop.size).toBe(1);
    expect(fake.cancelledIds).toHaveLength(0);

    subB.terminate();
    subB.terminate();
    expect(loop.size).toBe(0);
    expect(fake.pendingCount()).toBe(0);
    expect(fake.cancelledIds).toHaveLength(1);
  });

  it('skips a subscriber terminated mid-tick', () => {
    const fake = createFakeScheduler();
    const loop = createFrameLoop(fake.scheduler);
    const second = vi.fn();
    const holder: { sub?: { terminate(): void } } = {};

    loop.subscribe(() => {
      holder.sub?.terminate();
    });
    holder.sub = loop.subscribe(second);

    fake.flush(33.3);
    expect(second).not.toHaveBeenCalled();
    expect(fake.pendingCount()).toBe(1);
  });
});
